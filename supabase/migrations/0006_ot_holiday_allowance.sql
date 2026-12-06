-- เฟส 2 (ต่อ): รวมค่าอาหาร Normal + ค่าน้ำมัน เข้าในยอดรายการ OT วันหยุดและกันคำนวณคลาดเคลื่อน
alter table public.ot_entries
  add column allowance_amount numeric(12,2) not null default 0 check (allowance_amount >= 0);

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
    ) * hourly_rate * multiplier + allowance_amount, 2)
  ) stored;
