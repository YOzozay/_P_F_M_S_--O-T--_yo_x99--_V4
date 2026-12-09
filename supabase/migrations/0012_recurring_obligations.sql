-- รายการจ่ายประจำ / ค่างวดไม่มีกำหนดจบ (เช่น ค่างวดบ้านที่จำวันเริ่มสัญญาเดิมไม่ได้ ค่าเช่า ค่าเน็ต)

create table if not exists public.recurring_obligations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  monthly_amount numeric(12,2) not null check (monthly_amount >= 0.01),
  due_day int not null check (due_day between 1 and 31),
  start_month text not null check (start_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  principal_remaining numeric(12,2) check (principal_remaining is null or principal_remaining >= 0),
  mrr_rate numeric(6,3) check (mrr_rate is null or (mrr_rate >= 0 and mrr_rate <= 100)),
  rate_formula text check (rate_formula is null or char_length(btrim(rate_formula)) <= 120),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists recurring_obligations_user_id_idx
  on public.recurring_obligations (user_id);

create table if not exists public.recurring_settlements (
  id uuid primary key default gen_random_uuid(),
  recurring_id uuid not null references public.recurring_obligations on delete cascade,
  cycle_month text not null check (cycle_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  amount numeric(12,2) not null check (amount >= 0.01),
  transaction_id uuid unique references public.transactions on delete set null,
  paid_on date,
  created_at timestamptz not null default now(),
  unique (recurring_id, cycle_month),
  constraint recurring_settlements_paid_source_check
    check (not (transaction_id is not null and paid_on is not null))
);

alter table public.recurring_obligations enable row level security;
alter table public.recurring_settlements enable row level security;

create policy ro_own on public.recurring_obligations for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy rs_own on public.recurring_settlements for all to authenticated
  using (exists (select 1 from public.recurring_obligations ro where ro.id = recurring_id and ro.user_id = (select auth.uid())))
  with check (exists (select 1 from public.recurring_obligations ro where ro.id = recurring_id and ro.user_id = (select auth.uid())));

-- จ่ายรายการประจำของเดือนที่กำหนด = สร้างรายจ่ายลงสมุด + ผูกเดือนนั้นแบบ atomic
create or replace function public.pay_recurring(
  p_recurring uuid,
  p_cycle_month text,
  p_book uuid,
  p_paid_on date
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_plan public.recurring_obligations%rowtype;
  v_row public.recurring_settlements%rowtype;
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

  select * into v_row
    from public.recurring_settlements
   where recurring_id = p_recurring
     and cycle_month = p_cycle_month
   for update;

  if found and (v_row.transaction_id is not null or v_row.paid_on is not null) then
    raise exception 'already paid';
  end if;

  insert into public.transactions (book_id, kind, amount, occurred_on, note)
  values (p_book, 'expense', v_plan.monthly_amount, p_paid_on, format('%s (%s)', v_plan.title, p_cycle_month))
  returning id into v_tx;

  if v_row.id is not null then
    update public.recurring_settlements
       set amount = v_plan.monthly_amount,
           transaction_id = v_tx,
           paid_on = null
     where id = v_row.id;
  else
    insert into public.recurring_settlements (recurring_id, cycle_month, amount, transaction_id)
    values (p_recurring, p_cycle_month, v_plan.monthly_amount, v_tx);
  end if;

  return v_tx;
end $$;

revoke all on function public.pay_recurring(uuid, text, uuid, date) from public, anon;
grant execute on function public.pay_recurring(uuid, text, uuid, date) to authenticated;
