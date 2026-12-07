-- เฟส 6+: รองรับแผนผ่อนชำระแบบบันทึกย้อนหลัง (ระบุงวดที่จ่ายไปแล้วโดยไม่สร้างรายจ่ายปลอมในสมุดบัญชี)

alter table public.installment_plans
  add column initial_paid_months int not null default 0
  check (initial_paid_months >= 0 and initial_paid_months <= months);

alter table public.installment_payments
  add column paid_on date,
  add constraint installment_payments_paid_source_check
  check (not (transaction_id is not null and paid_on is not null));

-- Trigger สร้างตารางงวด: หาก initial_paid_months > 0 ให้มาร์ค paid_on ตามวันครบกำหนดเดิมของงวด 1..N
create or replace function public.generate_payments() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  per numeric(12,2) := trunc(new.total_amount / new.months, 2);
  prepaid int := least(new.months, greatest(0, coalesce(new.initial_paid_months, 0)));
begin
  insert into public.installment_payments (plan_id, seq, due_date, amount, paid_on)
  select
    new.id,
    n,
    (new.first_due + make_interval(months => n - 1))::date,
    case when n = new.months then new.total_amount - per * (new.months - 1) else per end,
    case when n <= prepaid then (new.first_due + make_interval(months => n - 1))::date else null end
  from generate_series(1, new.months) n;
  return new;
end $$;

-- ป้องกันการจ่ายซ้ำกับงวดที่ถูกมาร์คจ่ายย้อนหลังไว้แล้ว
create or replace function public.pay_installment(payment uuid, book uuid, paid_on date) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare p record; tx uuid;
begin
  select ip.amount, ip.seq, ip.transaction_id, ip.paid_on as retroactive_paid_on, pl.title, pl.months into p
    from public.installment_payments ip
    join public.installment_plans pl on pl.id = ip.plan_id
   where ip.id = payment for update of ip;
  if not found then raise exception 'payment not found'; end if;
  if p.transaction_id is not null or p.retroactive_paid_on is not null then
    raise exception 'already paid';
  end if;
  insert into public.transactions (book_id, kind, amount, occurred_on, note)
  values (book, 'expense', p.amount, paid_on, format('%s งวด %s/%s', p.title, p.seq, p.months))
  returning id into tx;
  update public.installment_payments set transaction_id = tx where id = payment;
  return tx;
end $$;

-- ปรับ RLS ให้ใช้ (select auth.uid()) และจำกัดคอลัมน์ที่แก้ได้หลังสร้างแผน
alter policy ip_own on public.installment_plans
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

alter policy pay_own on public.installment_payments
  using (exists (select 1 from public.installment_plans pl where pl.id = plan_id and pl.user_id = (select auth.uid())))
  with check (exists (select 1 from public.installment_plans pl where pl.id = plan_id and pl.user_id = (select auth.uid())));

revoke update on public.installment_plans, public.installment_payments from authenticated;
grant update (title) on public.installment_plans to authenticated;
grant update (transaction_id, paid_on) on public.installment_payments to authenticated;

create index if not exists installment_plans_user_id_idx on public.installment_plans (user_id);
