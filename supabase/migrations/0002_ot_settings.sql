-- เฟส 2: เพิ่มวันตัดรอบ, อัตราคูณแต่ละประเภท และกติกาปัดเศษเวลาใน ot_settings / ot_entries

alter table public.ot_settings
  add column cutoff_day int not null default 20 check (cutoff_day between 1 and 31),
  add column workday_ot_rate numeric(3,2) not null default 1.50 check (workday_ot_rate > 0),
  add column holiday_work_rate numeric(3,2) not null default 1.00 check (holiday_work_rate > 0),
  add column holiday_ot_rate numeric(3,2) not null default 3.00 check (holiday_ot_rate > 0),
  add column round_minutes int not null default 0 check (round_minutes in (0, 5, 10, 15, 30, 60));

alter table public.ot_entries
  add column round_minutes int not null default 0 check (round_minutes in (0, 5, 10, 15, 30, 60));

alter table public.ot_entries
  drop column amount,
  add column amount numeric(12,2) generated always as (
    round((
      case
        when round_minutes > 0 then
          floor((extract(epoch from (end_at - start_at))::numeric / 60 - break_minutes::numeric) / round_minutes)
          * round_minutes / 60
        else
          extract(epoch from (end_at - start_at))::numeric / 3600 - break_minutes::numeric / 60
      end
    ) * hourly_rate * multiplier, 2)
  ) stored;

-- ปรับ RLS ของตาราง OT ให้ใช้ (select auth.uid()) ตามคำแนะนำประสิทธิภาพ (ยังคงสิทธิ์ owner-only)
drop policy os_own on public.ot_settings;
create policy os_own on public.ot_settings for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy ot_own on public.ot_entries;
create policy ot_own on public.ot_entries for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
