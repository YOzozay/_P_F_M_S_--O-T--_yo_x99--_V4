-- เพิ่มคอลัมน์ประเภท / ช่องทางการผ่อน (เช่น บัตร 1, บัตร 2, หักบัญชี) ให้แผนผ่อนและบิลประจำ

alter table public.installment_plans
  add column if not exists payment_channel text;

alter table public.installment_plans
  drop constraint if exists installment_plans_payment_channel_check;

alter table public.installment_plans
  add constraint installment_plans_payment_channel_check
  check (payment_channel is null or char_length(btrim(payment_channel)) between 1 and 60);

create index if not exists installment_plans_user_channel_idx
  on public.installment_plans (user_id, payment_channel)
  where payment_channel is not null;

alter table public.recurring_obligations
  add column if not exists payment_channel text;

alter table public.recurring_obligations
  drop constraint if exists recurring_obligations_payment_channel_check;

alter table public.recurring_obligations
  add constraint recurring_obligations_payment_channel_check
  check (payment_channel is null or char_length(btrim(payment_channel)) between 1 and 60);

create index if not exists recurring_obligations_user_channel_idx
  on public.recurring_obligations (user_id, payment_channel)
  where payment_channel is not null;
