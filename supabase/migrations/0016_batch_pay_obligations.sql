-- เพิ่มตัวเลือก "ยกเว้นจากปุ่มจ่ายทั้งหมด" และ RPC จ่ายหลายรายการพร้อมกันแบบ atomic

alter table public.installment_plans
  add column if not exists exclude_from_batch_pay boolean not null default false;

alter table public.recurring_obligations
  add column if not exists exclude_from_batch_pay boolean not null default false;

-- จ่ายหลายรายการ (งวดผ่อนและ/หรือบิลประจำ) ใน transaction เดียว
-- ใช้ pay_installment / pay_recurring_bill เดิมเพื่อให้ตรวจสิทธิ์ RLS และสร้างรายจ่ายรูปแบบเดียวกัน
create or replace function public.pay_batch_obligations(
  p_items jsonb,
  p_book uuid,
  p_paid_on date
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_item jsonb;
  v_kind text;
  v_tx uuid;
  v_tx_amount numeric(12,2);
  v_custom_amount numeric(12,2);
  v_paid_count int := 0;
  v_skipped_count int := 0;
  v_total_amount numeric(12,2) := 0;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'p_items must be a json array';
  end if;

  if jsonb_array_length(p_items) = 0 then
    raise exception 'no items selected';
  end if;

  if jsonb_array_length(p_items) > 100 then
    raise exception 'too many items in one batch';
  end if;

  if p_book is null or p_paid_on is null then
    raise exception 'book and paid_on are required';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_kind := v_item->>'kind';
    v_tx := null;

    if v_kind = 'installment' then
      begin
        v_tx := public.pay_installment(
          (v_item->>'payment_id')::uuid,
          p_book,
          p_paid_on
        );
      exception when raise_exception then
        if sqlerrm = 'already paid' then
          v_skipped_count := v_skipped_count + 1;
          continue;
        end if;
        raise;
      end;
    elsif v_kind = 'recurring' then
      if (v_item ? 'amount') and jsonb_typeof(v_item->'amount') <> 'null' then
        v_custom_amount := (v_item->>'amount')::numeric(12,2);
      else
        v_custom_amount := null;
      end if;

      begin
        v_tx := public.pay_recurring_bill(
          (v_item->>'recurring_id')::uuid,
          v_item->>'cycle_month',
          p_book,
          p_paid_on,
          v_custom_amount
        );
      exception when raise_exception then
        if sqlerrm = 'already paid' then
          v_skipped_count := v_skipped_count + 1;
          continue;
        end if;
        raise;
      end;
    else
      raise exception 'invalid batch item kind: %', coalesce(v_kind, 'null');
    end if;

    if v_tx is not null then
      select amount into v_tx_amount
        from public.transactions
       where id = v_tx;
      v_paid_count := v_paid_count + 1;
      v_total_amount := v_total_amount + coalesce(v_tx_amount, 0);
    end if;
  end loop;

  return jsonb_build_object(
    'paid_count', v_paid_count,
    'skipped_count', v_skipped_count,
    'total_amount', v_total_amount
  );
end $$;

revoke all on function public.pay_batch_obligations(jsonb, uuid, date) from public, anon;
grant execute on function public.pay_batch_obligations(jsonb, uuid, date) to authenticated;
