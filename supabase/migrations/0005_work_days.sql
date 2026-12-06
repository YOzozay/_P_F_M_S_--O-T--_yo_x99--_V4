-- เฟส 2 (ต่อ): ตารางบันทึกวันทำงานปกติ (ไม่มี OT) เพื่อกดด่วนลงค่าอาหาร Normal และค่าน้ำมัน
create table public.work_days (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  work_date date not null,
  note text,
  created_at timestamptz not null default now(),
  unique (user_id, work_date)
);

create index on public.work_days (user_id, work_date desc);

alter table public.work_days enable row level security;

create policy wd_own on public.work_days for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

grant select, insert, update, delete on public.work_days to authenticated;
