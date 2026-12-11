import { useState, type FormEvent } from 'react'
import { todayBangkok } from '../../lib/date'
import { baht } from '../../lib/money'
import {
  bangkokParts,
  buildHoursShift,
  buildShiftTimestamps,
  computeOtPay,
  effectiveSalaryForDate,
  entryPaidMinutes,
  holidayDailyAllowance,
  hourlyRate,
  multiplierForType,
  OT_TYPE_LABEL,
  parseHoursInput,
  splitHolidayShift,
} from '../../lib/ot'
import type { OtEntry, OtEntryMode, OtSettings, OtType, SalaryHistoryItem } from '../../lib/types'
import { DatePickerField, Time24Field } from '../layout/DateTimeFields'
import type { OtEntryInput } from './api'

interface Props {
  settings: OtSettings
  salaryHistory: SalaryHistoryItem[]
  existingEntries: OtEntry[]
  existingWorkDayDates: string[]
  editing: OtEntry | null
  onSave: (input: OtEntryInput) => Promise<boolean>
  onSaveSplit: (inputs: OtEntryInput[]) => Promise<boolean>
  onCancel: () => void
}

const OT_TYPES: OtType[] = ['workday_ot', 'holiday_work', 'holiday_ot']
const OT_TYPE_SHORT: Record<OtType, string> = {
  workday_ot: 'OT วันทำงาน',
  holiday_work: 'วันหยุด (ปกติ)',
  holiday_ot: 'OT วันหยุด',
}
const HOUR_PRESETS = ['1', '1.5', '2', '2.5', '3', '4', '8'] as const

function hasOtherFieldOnDate(
  entries: OtEntry[],
  dateStr: string,
  field: 'allowance_amount' | 'ot_meal_amount',
  editingId?: string,
): boolean {
  return entries.some(
    (e) =>
      e.id !== editingId &&
      bangkokParts(e.start_at).date === dateStr &&
      Number(e[field] ?? 0) > 0,
  )
}

export default function OtForm({
  settings,
  salaryHistory,
  existingEntries,
  existingWorkDayDates,
  editing,
  onSave,
  onSaveSplit,
  onCancel,
}: Props) {
  const initStart = editing ? bangkokParts(editing.start_at) : null
  const initEnd = editing ? bangkokParts(editing.end_at) : null
  const initHours = editing ? String(Math.round((entryPaidMinutes(editing) / 60) * 100) / 100) : ''

  const [entryMode, setEntryMode] = useState<OtEntryMode>(editing?.entry_mode ?? 'hours')
  const [otType, setOtType] = useState<OtType>(editing?.ot_type ?? 'workday_ot')
  const [startDate, setStartDate] = useState(initStart?.date ?? todayBangkok())
  const [hoursText, setHoursText] = useState(initHours)
  const [startTime, setStartTime] = useState(initStart?.time ?? '18:00')
  const [endTime, setEndTime] = useState(initEnd?.time ?? '20:00')
  const [breakText, setBreakText] = useState(editing ? String(editing.break_minutes) : '0')
  const [note, setNote] = useState(editing?.note ?? '')
  const [useCurrentRates, setUseCurrentRates] = useState(false)
  const [allowanceOverride, setAllowanceOverride] = useState<boolean | null>(
    editing ? Number(editing.allowance_amount) > 0 : null,
  )
  const [otMealOverride, setOtMealOverride] = useState<boolean | null>(
    editing ? Number(editing.ot_meal_amount) > 0 : null,
  )
  const [invalid, setInvalid] = useState('')
  const [busy, setBusy] = useState(false)
  const [extraOpen, setExtraOpen] = useState(Boolean(editing))

  function handleTypeSelect(nextType: OtType) {
    setOtType(nextType)
    if (!editing) {
      setAllowanceOverride(null)
      setOtMealOverride(null)
    }
  }

  function handleDateChange(nextDate: string) {
    setStartDate(nextDate)
    if (!editing) {
      setAllowanceOverride(null)
      setOtMealOverride(null)
    }
  }

  const parsedHours = parseHoursInput(hoursText)
  const breakMinutes = entryMode === 'hours' ? 0 : Number(breakText)
  const validBreak = entryMode === 'hours' || (Number.isInteger(breakMinutes) && breakMinutes >= 0)

  const shift = entryMode === 'hours'
    ? (parsedHours !== null ? buildHoursShift(startDate, parsedHours, otType) : null)
    : (startDate && startTime && endTime ? buildShiftTimestamps(startDate, startTime, endTime) : null)

  const effectiveSalary = effectiveSalaryForDate(settings, salaryHistory, startDate || todayBangkok())
  const activeRate = editing && !useCurrentRates
    ? Number(editing.hourly_rate)
    : hourlyRate(effectiveSalary, settings.hours_per_day, settings.divisor_days)

  const activeMultiplier = editing && !useCurrentRates && otType === editing.ot_type
    ? Number(editing.multiplier)
    : multiplierForType(settings, otType)

  const activeRound = entryMode === 'hours'
    ? 0
    : editing && !useCurrentRates
      ? Number(editing.round_minutes)
      : Number(settings.round_minutes)

  const baseCalc = shift && validBreak
    ? computeOtPay({
        startAt: shift.startAt,
        endAt: shift.endAt,
        breakMinutes,
        hourlyRate: activeRate,
        multiplier: activeMultiplier,
        roundMinutes: activeRound,
      })
    : null

  const dailyAllowance = holidayDailyAllowance(settings)
  const otherAllowanceExists = hasOtherFieldOnDate(existingEntries, startDate, 'allowance_amount', editing?.id)
  const hasQuickWorkDay = existingWorkDayDates.includes(startDate)
  const unitAllowance =
    editing && !useCurrentRates && Number(editing.allowance_amount) > 0
      ? Number(editing.allowance_amount)
      : dailyAllowance
  const autoIncludeAllowance = dailyAllowance > 0 && !otherAllowanceExists && !hasQuickWorkDay
  const canToggleAllowance = unitAllowance > 0 || Boolean(editing && Number(editing.allowance_amount) > 0)
  const includeAllowance = canToggleAllowance ? (allowanceOverride ?? autoIncludeAllowance) : false
  const activeAllowance = includeAllowance ? unitAllowance : 0

  const otMealEligibleType = otType === 'workday_ot' || otType === 'holiday_ot'
  const otherOtMealExists = hasOtherFieldOnDate(existingEntries, startDate, 'ot_meal_amount', editing?.id)
  const unitOtMeal =
    editing && !useCurrentRates && Number(editing.ot_meal_amount) > 0
      ? Number(editing.ot_meal_amount)
      : Number(settings.meal_ot_per_day)
  const thresholdHours = Number(settings.ot_meal_threshold_hours)
  const thresholdMinutes = Math.round(Math.max(0, thresholdHours) * 60)
  const meetsOtMealThreshold = Boolean(baseCalc?.valid) && (thresholdMinutes <= 0 || (baseCalc?.paidMinutes ?? 0) >= thresholdMinutes)
  const autoIncludeOtMeal = otMealEligibleType && unitOtMeal > 0 && meetsOtMealThreshold && !otherOtMealExists
  const canToggleOtMeal = otMealEligibleType && (unitOtMeal > 0 || Boolean(editing && Number(editing.ot_meal_amount) > 0))
  const includeOtMeal = canToggleOtMeal ? (otMealOverride ?? autoIncludeOtMeal) : false
  const activeOtMeal = includeOtMeal ? unitOtMeal : 0

  const preview = shift && validBreak
    ? computeOtPay({
        startAt: shift.startAt,
        endAt: shift.endAt,
        breakMinutes,
        hourlyRate: activeRate,
        multiplier: activeMultiplier,
        roundMinutes: activeRound,
        allowanceAmount: activeAllowance,
        otMealAmount: activeOtMeal,
      })
    : null

  const split = !editing && otType === 'holiday_work' && shift && validBreak && preview?.valid
    ? splitHolidayShift({
        startAt: shift.startAt,
        endAt: shift.endAt,
        breakMinutes,
        hoursPerDay: Number(settings.hours_per_day),
      })
    : null

  const splitOtMeal =
    split &&
    !otherOtMealExists &&
    Number(settings.meal_ot_per_day) > 0 &&
    (thresholdMinutes <= 0 || split.holidayOt.minutes >= thresholdMinutes)
      ? Number(settings.meal_ot_per_day)
      : 0

  const splitPreview = split
    ? {
        work: computeOtPay({
          ...split.holidayWork,
          hourlyRate: activeRate,
          multiplier: multiplierForType(settings, 'holiday_work'),
          roundMinutes: activeRound,
          allowanceAmount: activeAllowance,
          otMealAmount: 0,
        }),
        ot: computeOtPay({
          ...split.holidayOt,
          hourlyRate: activeRate,
          multiplier: multiplierForType(settings, 'holiday_ot'),
          roundMinutes: activeRound,
          allowanceAmount: 0,
          otMealAmount: splitOtMeal,
        }),
      }
    : null

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (entryMode === 'hours') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return setInvalid('กรุณาเลือกวันที่ให้ถูกต้อง')
      if (parsedHours === null) return setInvalid('จำนวนชั่วโมงต้องมากกว่า 0 และไม่เกิน 24 ชั่วโมง (ทศนิยมไม่เกิน 2 ตำแหน่ง)')
    } else {
      if (!shift) return setInvalid('กรุณากรอกวันที่และเวลาให้ครบ')
      if (!validBreak) return setInvalid('เวลาพักต้องเป็นจำนวนเต็มนาทีตั้งแต่ 0 ขึ้นไป')
    }
    if (!shift || !preview || !preview.valid) return setInvalid('เวลาทำงานสุทธิหลังหักพักต้องมากกว่า 0 นาที')
    if (preview.paidMinutes <= 0) {
      return setInvalid(`เวลาสุทธิ (${preview.netMinutes} นาที) ไม่ถึงเกณฑ์ปัดเศษ ${activeRound} นาที`)
    }

    setInvalid('')
    setBusy(true)
    try {
      const ok = await onSave({
        entry_mode: entryMode,
        start_at: shift.startAt,
        end_at: shift.endAt,
        break_minutes: breakMinutes,
        ot_type: otType,
        multiplier: activeMultiplier,
        hourly_rate: activeRate,
        round_minutes: activeRound,
        allowance_amount: activeAllowance,
        ot_meal_amount: activeOtMeal,
        note: note.trim() || null,
      })
      if (ok && !editing) {
        setHoursText('')
        setBreakText('0')
        setNote('')
        setAllowanceOverride(null)
        setOtMealOverride(null)
      }
    } finally {
      setBusy(false)
    }
  }

  async function saveAsSplit() {
    if (!split || !splitPreview || busy) return
    if (splitPreview.ot.paidMinutes <= 0) {
      return setInvalid(
        `ชั่วโมง OT ส่วนเกิน (${splitPreview.ot.netMinutes} นาที) ไม่ถึงเกณฑ์ปัดเศษ ${activeRound} นาที`,
      )
    }
    setInvalid('')
    setBusy(true)
    const trimmedNote = note.trim()
    try {
      const ok = await onSaveSplit([
        {
          entry_mode: entryMode,
          start_at: split.holidayWork.startAt,
          end_at: split.holidayWork.endAt,
          break_minutes: split.holidayWork.breakMinutes,
          ot_type: 'holiday_work',
          multiplier: multiplierForType(settings, 'holiday_work'),
          hourly_rate: activeRate,
          round_minutes: activeRound,
          allowance_amount: activeAllowance,
          ot_meal_amount: 0,
          note: trimmedNote ? `${trimmedNote} (ในเวลา)` : 'ทำงานวันหยุดในเวลาปกติ',
        },
        {
          entry_mode: entryMode,
          start_at: split.holidayOt.startAt,
          end_at: split.holidayOt.endAt,
          break_minutes: split.holidayOt.breakMinutes,
          ot_type: 'holiday_ot',
          multiplier: multiplierForType(settings, 'holiday_ot'),
          hourly_rate: activeRate,
          round_minutes: activeRound,
          allowance_amount: 0,
          ot_meal_amount: splitOtMeal,
          note: trimmedNote ? `${trimmedNote} (OT วันหยุด)` : 'OT วันหยุดเกินเวลาปกติ',
        },
      ])
      if (ok) {
        setHoursText('')
        setBreakText('0')
        setNote('')
        setAllowanceOverride(null)
        setOtMealOverride(null)
      }
    } finally {
      setBusy(false)
    }
  }

  const warningText = [
    otherAllowanceExists ? `วันที่ ${startDate} มีรายการอื่นรวมอาหาร Normal/น้ำมันแล้ว` : '',
    !otherAllowanceExists && hasQuickWorkDay ? `วันที่ ${startDate} กดลงวันทำงานปกติไว้แล้ว (หากติ๊กเพิ่ม ระบบจะไม่นับซ้ำ)` : '',
    otherOtMealExists ? `วันที่ ${startDate} มีรายการอื่นรวมอาหาร OT แล้ว` : '',
    !otherOtMealExists && canToggleOtMeal && baseCalc?.valid && !meetsOtMealThreshold
      ? `ชั่วโมง OT ยังไม่ถึงเกณฑ์ ${thresholdHours} ชม.`
      : '',
  ].filter(Boolean).join(' · ')

  const hasExtras = canToggleAllowance || canToggleOtMeal || Boolean(editing)
  const welfareTotal = activeAllowance + activeOtMeal

  return (
    <form onSubmit={submit} className="card form ot-form">
      <div className="form-title">
        <h2>{editing ? 'แก้ไขรายการ OT' : 'บันทึก OT'}</h2>
        {editing && <span className="badge">กำลังแก้ไข</span>}
        <div className="segmented segmented-sm" role="group" aria-label="รูปแบบการกรอก">
          <button
            type="button"
            aria-pressed={entryMode === 'hours'}
            onClick={() => { setEntryMode('hours'); setInvalid('') }}
          >
            ชั่วโมง
          </button>
          <button
            type="button"
            aria-pressed={entryMode === 'time'}
            onClick={() => { setEntryMode('time'); setInvalid('') }}
          >
            เวลาเริ่ม–เลิก
          </button>
        </div>
      </div>

      <div className="ot-type-grid ot-type-grid-compact" role="group" aria-label="ประเภท OT">
        {OT_TYPES.map((t) => {
          const rate = editing && !useCurrentRates && t === editing.ot_type
            ? Number(editing.multiplier)
            : multiplierForType(settings, t)
          return (
            <button
              type="button"
              key={t}
              data-ot-type={t}
              aria-pressed={otType === t}
              aria-label={`${OT_TYPE_LABEL[t]} ${rate}x`}
              title={OT_TYPE_LABEL[t]}
              onClick={() => handleTypeSelect(t)}
              className="ot-type-btn"
            >
              <span>{OT_TYPE_SHORT[t]}</span>
              <small>{rate}x</small>
            </button>
          )
        })}
      </div>

      {entryMode === 'hours' ? (
        <>
          <div className="ot-field-row">
            <DatePickerField
              label="วันที่"
              value={startDate}
              onChange={handleDateChange}
              required
            />
            <label>จำนวนชั่วโมง
              <input
                className="input-base"
                inputMode="decimal"
                value={hoursText}
                onChange={(e) => setHoursText(e.target.value)}
                placeholder="เช่น 2.5"
                aria-describedby="ot-hour-presets"
                required
              />
            </label>
          </div>
          <div className="preset-row ot-hour-presets" id="ot-hour-presets" role="group" aria-label="เลือกชั่วโมงด่วน">
            {HOUR_PRESETS.map((h) => (
              <button
                type="button"
                key={h}
                className={`btn-chip ${hoursText === h ? 'active' : ''}`}
                aria-pressed={hoursText === h}
                onClick={() => setHoursText(h)}
              >
                {h} ชม.
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="ot-field-row">
            <DatePickerField
              label="วันที่เริ่ม"
              value={startDate}
              onChange={handleDateChange}
              required
            />
            <label>พัก (นาที)
              <input
                className="input-base"
                type="number"
                min="0"
                max="720"
                step="1"
                value={breakText}
                onChange={(e) => setBreakText(e.target.value)}
                required
              />
            </label>
          </div>
          <div className="ot-field-row">
            <Time24Field label="เวลาเริ่ม" value={startTime} onChange={setStartTime} />
            <Time24Field label="เวลาเลิก" value={endTime} onChange={setEndTime} />
          </div>

          {shift && 'crossesMidnight' in shift && shift.crossesMidnight && (
            <p className="info-hint">
              กะข้ามเที่ยงคืน: นับถึงวันที่ {shift.endDate} เวลา {endTime} น.
            </p>
          )}
        </>
      )}

      <details
        className="ot-extra"
        open={extraOpen}
        onToggle={(e) => setExtraOpen(e.currentTarget.open)}
      >
        <summary>
          <span className="ot-extra-title">{hasExtras ? 'สวัสดิการ & หมายเหตุ' : 'หมายเหตุ'}</span>
          <span className="ot-extra-pills">
            {includeAllowance && <span className="ot-extra-pill">อาหาร+น้ำมัน</span>}
            {includeOtMeal && <span className="ot-extra-pill ot-meal">อาหาร OT</span>}
            {note.trim() && <span className="ot-extra-pill muted">มีหมายเหตุ</span>}
            {warningText && <span className="ot-extra-pill warn" title={warningText}>!</span>}
          </span>
        </summary>

        <div className="ot-extra-body">
          {(canToggleAllowance || canToggleOtMeal) && (
            <div className="holiday-allowance-box">
              {canToggleAllowance && (
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={includeAllowance}
                    onChange={(e) => setAllowanceOverride(e.target.checked)}
                  />
                  <span>
                    ค่าอาหาร Normal (฿{baht(Number(settings.meal_normal_per_day))}) + ค่าน้ำมัน (฿{baht(Number(settings.fuel_per_day))}) = +฿{baht(unitAllowance)}
                  </span>
                </label>
              )}
              {canToggleOtMeal && (
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={includeOtMeal}
                    onChange={(e) => setOtMealOverride(e.target.checked)}
                  />
                  <span>
                    ค่าอาหาร OT หลังเลิกงาน = +฿{baht(unitOtMeal)}
                    {thresholdHours > 0 ? ` (≥${thresholdHours} ชม.)` : ''}
                  </span>
                </label>
              )}
              {warningText && <small className="text-muted">{warningText}</small>}
            </div>
          )}

          <label>หมายเหตุ
            <input
              className="input-base"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="เช่น ปิดงานด่วน…"
              maxLength={200}
            />
          </label>

          {editing && (
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={useCurrentRates}
                onChange={(e) => setUseCurrentRates(e.target.checked)}
              />
              <span>อัปเดตเรตต่อชั่วโมง/ตัวคูณ/การปัดเศษเป็นค่าตั้งค่าปัจจุบัน</span>
            </label>
          )}
        </div>
      </details>

      {split && splitPreview && (
        <div className="split-box">
          <div>
            <strong>ทำงานวันหยุดเกิน {Number(settings.hours_per_day)} ชม./วัน</strong>
            <p className="text-muted">
              แยกเป็น: ในเวลา {splitPreview.work.hours.toFixed(2)} ชม. (฿{baht(splitPreview.work.amount)}
              {splitPreview.work.allowanceAmount > 0 ? ` รวมอาหาร/น้ำมัน ฿${baht(splitPreview.work.allowanceAmount)}` : ''})
              {' + '}OT วันหยุด {splitPreview.ot.hours.toFixed(2)} ชม. (฿{baht(splitPreview.ot.amount)}
              {splitPreview.ot.otMealAmount > 0 ? ` รวมอาหาร OT ฿${baht(splitPreview.ot.otMealAmount)}` : ''})
              {' = '}<strong>฿{baht(splitPreview.work.amount + splitPreview.ot.amount)}</strong>
            </p>
          </div>
          <button type="button" className="btn-outline" disabled={busy} onClick={saveAsSplit}>
            แยกบันทึก 2 รายการ
          </button>
        </div>
      )}

      {invalid && <p className="error-banner" role="alert">{invalid}</p>}

      <div className="ot-form-footer">
        <div className="ot-form-footer-summary" aria-live="polite">
          <strong className={preview?.valid ? 'income' : 'text-muted'}>
            {preview?.valid ? `฿${baht(preview.amount)}` : '฿ —'}
          </strong>
          <small className="text-muted">
            {preview?.valid
              ? `${preview.hours.toFixed(2)} ชม. × ${activeMultiplier}x`
                + (welfareTotal > 0 ? ` · ค่าแรง ฿${baht(preview.baseAmount)} + สวัสดิการ ฿${baht(welfareTotal)}` : '')
                + (activeRound > 0 && preview.paidMinutes !== preview.netMinutes ? ` · ปัดจาก ${preview.netMinutes} นาที` : '')
              : entryMode === 'hours' ? 'กรอกชั่วโมงเพื่อดูยอด' : 'กรอกเวลาเพื่อดูยอด'}
          </small>
        </div>
        <div className="ot-form-footer-actions">
          {editing && (
            <button type="button" className="btn-outline" disabled={busy} onClick={onCancel}>ยกเลิก</button>
          )}
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? 'กำลังบันทึก…' : editing ? 'บันทึกการแก้ไข' : 'เพิ่มรายการ OT'}
          </button>
        </div>
      </div>
    </form>
  )
}
