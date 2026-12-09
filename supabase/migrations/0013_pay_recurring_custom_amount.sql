-- รองรับปรับยอดจ่ายจริงเฉพาะรอบสำหรับบิลประจำ / ค่างวดไม่มีกำหนด (เช่น ค่าไฟ ค่าน้ำ)
create or replace function public.pay_recurring_bill(
  p_recurring uuid,
  p_cycle_month text,
  p_book uuid,
  p_paid_on date,
  p_amount numeric(12,2) default null
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_plan public.recurring_obligations%rowtype;
  v_row public.recurring_settlements%rowtype;
  v_pay_amount numeric(12,2);
  v_tx uuid;
begin
  if p_cycle_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'invalid cycle_month';
  end if;

  select * into v_plan
    from public.recurring_obligations
   where id = p_recurring
   for update;

  if not found then
    raise exception 'recurring plan not found';
  end if;

  if p_cycle_month < v_plan.start_month then
    raise exception 'cycle_month before start_month';
  end if;

  v_pay_amount := coalesce(p_amount, v_plan.monthly_amount);
  if v_pay_amount is null or v_pay_amount < 0.01 then
    raise exception 'invalid pay amount';
  end if;

  select * into v_row
    from public.recurring_settlements
   where recurring_id = p_recurring
     and cycle_month = p_cycle_month
   for update;

  if found and (v_row.transaction_id is not null or v_row.paid_on is not null) then
    raise exception 'already paid';
  end if;

  insert into public.transactions (book_id, kind, amount, occurred_on, note)
  values (p_book, 'expense', v_pay_amount, p_paid_on, format('%s (%s)', v_plan.title, p_cycle_month))
  returning id into v_tx;

  if v_row.id is not null then
    update public.recurring_settlements
       set amount = v_pay_amount,
           transaction_id = v_tx,
           paid_on = null
     where id = v_row.id;
  else
    insert into public.recurring_settlements (recurring_id, cycle_month, amount, transaction_id)
    values (p_recurring, p_cycle_month, v_pay_amount, v_tx);
  end if;

  return v_tx;
end $$;

revoke all on function public.pay_recurring_bill(uuid, text, uuid, date, numeric) from public, anon;
grant execute on function public.pay_recurring_bill(uuid, text, uuid, date, numeric) to authenticated;
