-- เฟส 2 (ต่อ): รองรับโหมดกรอกชั่วโมงตรง (hours) และโหมดระบุเวลาเริ่ม-เลิก (time)
alter table public.ot_entries
  add column entry_mode text not null default 'time' check (entry_mode in ('hours', 'time'));
