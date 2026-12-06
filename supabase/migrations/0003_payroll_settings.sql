-- เฟส 2 (ต่อ): เพิ่มค่าสวัสดิการ (ค่าน้ำมัน, ค่าอาหาร, เบี้ยขยัน), ตัวหารวัน/เดือน, รายการหัก (ประกันสังคม, กยศ.) และประวัติเงินเดือน

alter table public.ot_settings
  add column divisor_days numeric(4,2) not null default 30 check (divisor_days > 0 and divisor_days <= 31),
  add column working_days_per_cycle numeric(4,1) not null default 22 check (working_days_per_cycle >= 0 and working_days_per_cycle <= 31),
  add column ot_meal_threshold_hours numeric(4,2) not null default 2 check (ot_meal_threshold_hours >= 0),
  add column meal_normal_per_day numeric(10,2) not null default 0 check (meal_normal_per_day >= 0),
  add column meal_ot_per_day numeric(10,2) not null default 0 check (meal_ot_per_day >= 0),
  add column fuel_per_day numeric(10,2) not null default 0 check (fuel_per_day >= 0),
  add column diligence_allowance numeric(10,2) not null default 0 check (diligence_allowance >= 0),
  add column social_security_max_base numeric(12,2) not null default 17500 check (social_security_max_base >= 0),
  add column social_security_rate numeric(5,4) not null default 0.05 check (social_security_rate >= 0 and social_security_rate <= 1),
  add column student_loan_fixed numeric(10,2) not null default 0 check (student_loan_fixed >= 0);

create table public.salary_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  effective_date date not null,
  monthly_salary numeric(12,2) not null check (monthly_salary > 0),
  note text,
  created_at timestamptz not null default now(),
  unique (user_id, effective_date)
);

create index on public.salary_history (user_id, effective_date desc);

alter table public.salary_history enable row level security;

create policy sh_own on public.salary_history for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

grant select, insert, update, delete on public.salary_history to authenticated;
