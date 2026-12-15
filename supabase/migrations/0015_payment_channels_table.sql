-- ตารางรายการบัตร / ประเภทการผ่อนที่ผู้ใช้สร้างและจัดการเองได้ + RPC เปลี่ยนชื่อ/ลบแบบ atomic

create table if not exists public.payment_channels (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  created_at timestamptz not null default now()
);

create index if not exists payment_channels_user_id_idx
  on public.payment_channels (user_id);

create unique index if not exists payment_channels_user_name_uniq
  on public.payment_channels (user_id, lower(btrim(name)));

alter table public.payment_channels enable row level security;

drop policy if exists pc_own on public.payment_channels;
create policy pc_own on public.payment_channels for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- นำค่า payment_channel เดิมที่อาจบันทึกไว้แล้วในแผนผ่อน/บิลประจำ มาเติมใน payment_channels อัตโนมัติ
insert into public.payment_channels (user_id, name)
select distinct user_id, regexp_replace(btrim(payment_channel), '\s+', ' ', 'g')
  from (
    select user_id, payment_channel from public.installment_plans where payment_channel is not null
    union
    select user_id, payment_channel from public.recurring_obligations where payment_channel is not null
  ) src
 where char_length(btrim(payment_channel)) between 1 and 60
on conflict do nothing;

-- เปลี่ยนชื่อบัตร/ประเภท พร้อมอัปเดตแผนผ่อนและบิลประจำที่ผูกอยู่แบบ atomic
create or replace function public.rename_payment_channel(
  p_id uuid,
  p_new_name text
) returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_clean text;
  v_row public.payment_channels%rowtype;
begin
  v_clean := regexp_replace(btrim(coalesce(p_new_name, '')), '\s+', ' ', 'g');
  if char_length(v_clean) < 1 or char_length(v_clean) > 60 then
    raise exception 'invalid payment channel name';
  end if;

  select * into v_row
    from public.payment_channels
   where id = p_id
   for update;

  if not found then
    raise exception 'payment channel not found';
  end if;

  if v_clean = v_row.name then
    return v_clean;
  end if;

  update public.payment_channels
     set name = v_clean
   where id = p_id;

  update public.installment_plans
     set payment_channel = v_clean
   where user_id = v_row.user_id
     and payment_channel is not null
     and lower(regexp_replace(btrim(payment_channel), '\s+', ' ', 'g')) = lower(v_row.name);

  update public.recurring_obligations
     set payment_channel = v_clean
   where user_id = v_row.user_id
     and payment_channel is not null
     and lower(regexp_replace(btrim(payment_channel), '\s+', ' ', 'g')) = lower(v_row.name);

  return v_clean;
end $$;

revoke all on function public.rename_payment_channel(uuid, text) from public, anon;
grant execute on function public.rename_payment_channel(uuid, text) to authenticated;

-- ลบบัตร/ประเภท พร้อมล้างชื่อบัตรออกจากแผนผ่อนและบิลประจำที่ผูกอยู่แบบ atomic
create or replace function public.delete_payment_channel(
  p_id uuid
) returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_row public.payment_channels%rowtype;
begin
  select * into v_row
    from public.payment_channels
   where id = p_id
   for update;

  if not found then
    raise exception 'payment channel not found';
  end if;

  delete from public.payment_channels
   where id = p_id;

  update public.installment_plans
     set payment_channel = null
   where user_id = v_row.user_id
     and payment_channel is not null
     and lower(regexp_replace(btrim(payment_channel), '\s+', ' ', 'g')) = lower(v_row.name);

  update public.recurring_obligations
     set payment_channel = null
   where user_id = v_row.user_id
     and payment_channel is not null
     and lower(regexp_replace(btrim(payment_channel), '\s+', ' ', 'g')) = lower(v_row.name);
end $$;

revoke all on function public.delete_payment_channel(uuid) from public, anon;
grant execute on function public.delete_payment_channel(uuid) to authenticated;
