-- เฟส 6+: รองรับแผนผ่อนแบบค่างวดปรับได้ (สินเชื่อบ้าน / MRR) และบันทึกเงินต้นคงเหลืออ้างอิง

alter table public.installment_plans
  add column if not exists is_variable boolean not null default false,
  add column if not exists principal_remaining numeric(12,2) check (principal_remaining is null or principal_remaining >= 0),
  add column if not exists mrr_rate numeric(6,3) check (mrr_rate is null or (mrr_rate >= 0 and mrr_rate <= 100)),
  add column if not exists rate_formula text check (rate_formula is null or char_length(btrim(rate_formula)) <= 120);

-- ปรับค่างวดที่ยังไม่จ่ายในช่วงงวดที่กำหนด (เช่น เมื่อ MRR เปลี่ยนหรือครบช่วงโปรโมชัน) + อัปเดตข้อมูลอ้างอิงบ้าน/MRR
create or replace function public.adjust_installment_plan(
  p_plan uuid,
  p_from_seq int default null,
  p_to_seq int default null,
  p_new_amount numeric(12,2) default null,
  p_is_variable boolean default null,
  p_principal_remaining numeric(12,2) default null,
  p_mrr_rate numeric(6,3) default null,
  p_rate_formula text default null
) returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_plan public.installment_plans%rowtype;
  v_clean_formula text := nullif(btrim(coalesce(p_rate_formula, '')), '');
  v_updated int := 0;
  v_new_total numeric(12,2);
begin
  if v_uid is null then
    raise exception 'unauthenticated';
  end if;

  select * into v_plan
    from public.installment_plans
   where id = p_plan
   for update;

  if not found or v_plan.user_id <> v_uid then
    raise exception 'plan not found';
  end if;

  if p_principal_remaining is not null and p_principal_remaining < 0 then
    raise exception 'invalid principal_remaining';
  end if;
  if p_mrr_rate is not null and (p_mrr_rate < 0 or p_mrr_rate > 100) then
    raise exception 'invalid mrr_rate';
  end if;
  if v_clean_formula is not null and char_length(v_clean_formula) > 120 then
    raise exception 'rate_formula too long';
  end if;

  perform 1
    from public.installment_payments
   where plan_id = p_plan
   order by seq
   for update;

  if p_new_amount is not null then
    if p_new_amount < 0.01 then
      raise exception 'invalid new_amount';
    end if;
    if p_from_seq is null or p_to_seq is null or p_from_seq < 1 or p_to_seq < p_from_seq or p_to_seq > v_plan.months then
      raise exception 'invalid seq range';
    end if;

    update public.installment_payments
       set amount = p_new_amount
     where plan_id = p_plan
       and seq between p_from_seq and p_to_seq
       and transaction_id is null
       and paid_on is null;

    get diagnostics v_updated = row_count;

    select coalesce(sum(amount), 0)::numeric(12,2)
      into v_new_total
      from public.installment_payments
     where plan_id = p_plan;
  else
    v_new_total := v_plan.total_amount;
  end if;

  update public.installment_plans
     set total_amount = v_new_total,
         is_variable = coalesce(p_is_variable, is_variable),
         principal_remaining = p_principal_remaining,
         mrr_rate = p_mrr_rate,
         rate_formula = v_clean_formula
   where id = p_plan;

  return v_updated;
end $$;

revoke all on function public.adjust_installment_plan(uuid, int, int, numeric, boolean, numeric, numeric, text) from public, anon;
grant execute on function public.adjust_installment_plan(uuid, int, int, numeric, boolean, numeric, numeric, text) to authenticated;
