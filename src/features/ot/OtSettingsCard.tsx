import { useEffect, useState, type FormEvent } from 'react'
import { todayBangkok } from '../../lib/date'
import { baht, parseAmount } from '../../lib/money'
import {
  cycleDateRange,
  cycleOfDate,
  DEFAULT_OT_DEFAULTS,
  hourlyRate,
  ROUND_MINUTE_OPTIONS,
} from '../../lib/ot'
import type { OtSettings } from '../../lib/types'
import * as api from './api'

interface Props {
  userId: string
  externalSalary?: number | null
  onSaved?: (settings: OtSettings) => void
  onGoToOt?: () => void
}

function parseRange(raw: string, min: number, max: number, decimals = 2): number | null {
  const s = raw.replace(/,/g, '').trim()
  if (s === '') return null
  const n = Number(s)
  if (!Number.isFinite(n) || n < min || n > max) return null
  const factor = 10 ** decimals
  return Math.round(n * factor) / factor
}

export default function OtSettingsCard({ userId, externalSalary, onSaved, onGoToOt }: Props) {
  const [salary, setSalary] = useState('')
  const [divisorDays, setDivisorDays] = useState(String(DEFAULT_OT_DEFAULTS.divisor_days))
  const [hoursPerDay, setHoursPerDay] = useState(String(DEFAULT_OT_DEFAULTS.hours_per_day))
  const [cutoffDay, setCutoffDay] = useState(String(DEFAULT_OT_DEFAULTS.cutoff_day))
  const [workdayRate, setWorkdayRate] = useState(String(DEFAULT_OT_DEFAULTS.workday_ot_rate))
  const [holidayWorkRate, setHolidayWorkRate] = useState(String(DEFAULT_OT_DEFAULTS.holiday_work_rate))
  const [holidayOtRate, setHolidayOtRate] = useState(String(DEFAULT_OT_DEFAULTS.holiday_ot_rate))
  const [roundMinutes, setRoundMinutes] = useState<number>(DEFAULT_OT_DEFAULTS.round_minutes)

  const [workingDays, setWorkingDays] = useState(String(DEFAULT_OT_DEFAULTS.working_days_per_cycle))
  const [otMealThreshold, setOtMealThreshold] = useState(String(DEFAULT_OT_DEFAULTS.ot_meal_threshold_hours))
  const [mealNormal, setMealNormal] = useState(String(DEFAULT_OT_DEFAULTS.meal_normal_per_day))
  const [mealOt, setMealOt] = useState(String(DEFAULT_OT_DEFAULTS.meal_ot_per_day))
  const [fuelPerDay, setFuelPerDay] = useState(String(DEFAULT_OT_DEFAULTS.fuel_per_day))
  const [diligence, setDiligence] = useState(String(DEFAULT_OT_DEFAULTS.diligence_allowance))

  const [ssMaxBase, setSsMaxBase] = useState(String(DEFAULT_OT_DEFAULTS.social_security_max_base))
  const [ssRate, setSsRate] = useState(String(DEFAULT_OT_DEFAULTS.social_security_rate))
  const [studentLoan, setStudentLoan] = useState(String(DEFAULT_OT_DEFAULTS.student_loan_fixed))

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [savedMsg, setSavedMsg] = useState('')

  useEffect(() => {
    let active = true
    api.getOtSettings(userId)
      .then((data) => {
        if (!active) return
        if (data) {
          setSalary(String(data.monthly_salary))
          setDivisorDays(String(data.divisor_days))
          setHoursPerDay(String(data.hours_per_day))
          setCutoffDay(String(data.cutoff_day))
          setWorkdayRate(String(data.workday_ot_rate))
          setHolidayWorkRate(String(data.holiday_work_rate))
          setHolidayOtRate(String(data.holiday_ot_rate))
          setRoundMinutes(Number(data.round_minutes))
          setWorkingDays(String(data.working_days_per_cycle))
          setOtMealThreshold(String(data.ot_meal_threshold_hours))
          setMealNormal(String(data.meal_normal_per_day))
          setMealOt(String(data.meal_ot_per_day))
          setFuelPerDay(String(data.fuel_per_day))
          setDiligence(String(data.diligence_allowance))
          setSsMaxBase(String(data.social_security_max_base))
          setSsRate(String(data.social_security_rate))
          setStudentLoan(String(data.student_loan_fixed))
        }
        setLoading(false)
      })
      .catch((e) => {
        if (!active) return
        setError(e instanceof Error ? e.message : String(e))
        setLoading(false)
      })
    return () => { active = false }
  }, [userId])

  useEffect(() => {
    if (externalSalary && externalSalary > 0) {
      setSalary(String(externalSalary))
    }
  }, [externalSalary])

  const parsedSalary = parseAmount(salary) ?? 0
  const parsedDivisor = parseRange(divisorDays, 0.01, 31) ?? 0
  const parsedHours = parseRange(hoursPerDay, 0.01, 24) ?? 0
  const previewRate = hourlyRate(parsedSalary, parsedHours, parsedDivisor)
  const previewCutoff = Math.min(31, Math.max(1, Math.trunc(Number(cutoffDay) || DEFAULT_OT_DEFAULTS.cutoff_day)))
  const currentCycle = cycleOfDate(todayBangkok(), previewCutoff)
  const currentRange = cycleDateRange(currentCycle, previewCutoff)

  const previewSsMax = parseRange(ssMaxBase, 0, 1000000) ?? 0
  const previewSsRate = parseRange(ssRate, 0, 1, 4) ?? 0
  const previewSso = parsedSalary > 0
    ? Math.round((previewSsMax > 0 ? Math.min(parsedSalary, previewSsMax) : parsedSalary) * previewSsRate * 100) / 100
    : 0
  const previewLoan = parseRange(studentLoan, 0, 1000000) ?? 0

  async function submit(e: FormEvent) {
    e.preventDefault()
    setSavedMsg('')

    const monthly_salary = parseAmount(salary)
    if (monthly_salary === null) {
      return setError('เงินเดือนต้องมากกว่า 0 และมีทศนิยมไม่เกิน 2 ตำแหน่ง')
    }
    const divisor_days = parseRange(divisorDays, 1, 31)
    if (divisor_days === null) {
      return setError('วันทำงาน/เดือน (ตัวหาร) ต้องอยู่ระหว่าง 1 ถึง 31')
    }
    const hours_per_day = parseRange(hoursPerDay, 0.5, 24)
    if (hours_per_day === null) {
      return setError('ชั่วโมงทำงานต่อวันต้องอยู่ระหว่าง 0.5 ถึง 24 ชั่วโมง')
    }
    const cutoff = Number(cutoffDay)
    if (!Number.isInteger(cutoff) || cutoff < 1 || cutoff > 31) {
      return setError('วันตัดรอบต้องเป็นจำนวนเต็ม 1 ถึง 31')
    }
    const workday_ot_rate = parseRange(workdayRate, 0.01, 9.99)
    const holiday_work_rate = parseRange(holidayWorkRate, 0.01, 9.99)
    const holiday_ot_rate = parseRange(holidayOtRate, 0.01, 9.99)
    if (workday_ot_rate === null || holiday_work_rate === null || holiday_ot_rate === null) {
      return setError('ตัวคูณ OT ต้องมากกว่า 0 และไม่เกิน 9.99')
    }

    const working_days_per_cycle = parseRange(workingDays, 0, 31, 1)
    const ot_meal_threshold_hours = parseRange(otMealThreshold, 0, 24)
    const meal_normal_per_day = parseRange(mealNormal, 0, 100000)
    const meal_ot_per_day = parseRange(mealOt, 0, 100000)
    const fuel_per_day = parseRange(fuelPerDay, 0, 100000)
    const diligence_allowance = parseRange(diligence, 0, 1000000)
    if (
      working_days_per_cycle === null ||
      ot_meal_threshold_hours === null ||
      meal_normal_per_day === null ||
      meal_ot_per_day === null ||
      fuel_per_day === null ||
      diligence_allowance === null
    ) {
      return setError('ค่าสวัสดิการ วันทำงาน และเบี้ยขยันต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป')
    }

    const social_security_max_base = parseRange(ssMaxBase, 0, 1000000)
    const social_security_rate = parseRange(ssRate, 0, 1, 4)
    const student_loan_fixed = parseRange(studentLoan, 0, 1000000)
    if (social_security_max_base === null || social_security_rate === null || student_loan_fixed === null) {
      return setError('รายการหักประกันสังคมและ กยศ. ไม่ถูกต้อง (อัตราประกันสังคมต้องอยู่ระหว่าง 0 ถึง 1 เช่น 0.05)')
    }

    setError('')
    setSaving(true)
    try {
      const saved = await api.saveOtSettings(userId, {
        monthly_salary,
        hours_per_day,
        divisor_days,
        cutoff_day: cutoff,
        workday_ot_rate,
        holiday_work_rate,
        holiday_ot_rate,
        round_minutes: roundMinutes,
        working_days_per_cycle,
        ot_meal_threshold_hours,
        meal_normal_per_day,
        meal_ot_per_day,
        fuel_per_day,
        diligence_allowance,
        social_security_max_base,
        social_security_rate,
        student_loan_fixed,
      })
      setSavedMsg('บันทึกการตั้งค่าทั้งหมดเรียบร้อยแล้ว')
      onSaved?.(saved)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <section className="card">
        <p className="text-muted">กำลังโหลดการตั้งค่า…</p>
      </section>
    )
  }

  return (
    <form onSubmit={submit} className="card settings-form">
      <div className="form-title">
        <div>
          <h2>ตั้งค่าเงินเดือน OT สวัสดิการ และรายการหัก</h2>
          <small className="text-muted">
            ไม่กระทบยอดรายการ OT เก่าที่บันทึกไว้แล้ว
          </small>
        </div>
        <div className="row wrap">
          {onGoToOt && (
            <button type="button" className="btn-outline" onClick={onGoToOt}>
              ไปหน้าบันทึก OT
            </button>
          )}
          <button className="btn-primary" disabled={saving}>
            {saving ? 'กำลังบันทึก…' : 'บันทึกการตั้งค่า'}
          </button>
        </div>
      </div>

      {error && <p className="error-banner" role="alert">{error}</p>}
      {savedMsg && <p className="success-banner" role="status">{savedMsg}</p>}

      <div className="settings-section">
        <div className="settings-section-head">
          <h3 className="settings-section-title">1. เงินเดือนและฐาน OT</h3>
          <div className="preset-row">
            <span className="text-muted">ตัดรอบ:</span>
            <button type="button" className={`btn-chip ${cutoffDay === '20' ? 'active' : ''}`} onClick={() => setCutoffDay('20')}>20 (21–20)</button>
            <button type="button" className={`btn-chip ${cutoffDay === '25' ? 'active' : ''}`} onClick={() => setCutoffDay('25')}>25 (26–25)</button>
            <button type="button" className={`btn-chip ${cutoffDay === '31' ? 'active' : ''}`} onClick={() => setCutoffDay('31')}>31 (สิ้นเดือน)</button>
          </div>
        </div>

        <div className="settings-grid-4">
          <label>เงินเดือนฐาน (฿)
            <span className="amount-input-wrap">
              <span className="amount-prefix" aria-hidden="true">฿</span>
              <input
                className="input-base"
                inputMode="decimal"
                value={salary}
                onChange={(e) => setSalary(e.target.value)}
                placeholder="18304"
                required
              />
            </span>
          </label>

          <label>วัน/เดือน (ตัวหาร)
            <input
              className="input-base"
              type="number"
              step="0.5"
              min="1"
              max="31"
              value={divisorDays}
              onChange={(e) => setDivisorDays(e.target.value)}
              required
            />
          </label>

          <label>ชม./วัน
            <input
              className="input-base"
              type="number"
              step="0.5"
              min="0.5"
              max="24"
              value={hoursPerDay}
              onChange={(e) => setHoursPerDay(e.target.value)}
              required
            />
          </label>

          <label>ตัดรอบวันที่
            <input
              className="input-base"
              type="number"
              min="1"
              max="31"
              value={cutoffDay}
              onChange={(e) => setCutoffDay(e.target.value)}
              required
            />
          </label>
        </div>

        <div className="settings-grid-3">
          <label>OT วันทำงาน (เท่า)
            <input
              className="input-base"
              type="number"
              step="0.01"
              min="0.01"
              max="9.99"
              value={workdayRate}
              onChange={(e) => setWorkdayRate(e.target.value)}
              required
            />
          </label>

          <label>ทำงานวันหยุด (เท่า)
            <input
              className="input-base"
              type="number"
              step="0.01"
              min="0.01"
              max="9.99"
              value={holidayWorkRate}
              onChange={(e) => setHolidayWorkRate(e.target.value)}
              required
            />
          </label>

          <label>OT วันหยุด (เท่า)
            <input
              className="input-base"
              type="number"
              step="0.01"
              min="0.01"
              max="9.99"
              value={holidayOtRate}
              onChange={(e) => setHolidayOtRate(e.target.value)}
              required
            />
          </label>
        </div>

        <details className="advanced-toggle">
          <summary>
            ตัวเลือกเพิ่มเติม: ปัดเศษเวลา OT ({roundMinutes === 0 ? 'ไม่ปัดเศษ' : `ปัดลงทุก ${roundMinutes} นาที`})
          </summary>
          <div className="advanced-body">
            <label>กติกาปัดเศษเวลา OT (ใช้เฉพาะโหมดระบุเวลาเริ่ม–เลิก)
              <select
                className="select-base"
                value={roundMinutes}
                onChange={(e) => setRoundMinutes(Number(e.target.value))}
              >
                {ROUND_MINUTE_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {m === 0 ? 'ไม่ปัดเศษ (คิดตามนาทีจริง — แนะนำ)' : `ปัดลงทุก ${m} นาที`}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </details>
      </div>

      <div className="settings-section">
        <h3 className="settings-section-title">2. สวัสดิการ (ค่าน้ำมัน ค่าอาหาร เบี้ยขยัน)</h3>
        <div className="settings-grid-3">
          <label>วันทำงาน/รอบ (ค่าเริ่มต้น)
            <input
              className="input-base"
              type="number"
              step="0.5"
              min="0"
              max="31"
              value={workingDays}
              onChange={(e) => setWorkingDays(e.target.value)}
              required
            />
          </label>

          <label>ค่าน้ำมัน/วัน (฿)
            <input
              className="input-base"
              type="number"
              step="0.01"
              min="0"
              value={fuelPerDay}
              onChange={(e) => setFuelPerDay(e.target.value)}
              required
            />
          </label>

          <label>เบี้ยขยัน/เดือน (฿)
            <input
              className="input-base"
              type="number"
              step="0.01"
              min="0"
              value={diligence}
              onChange={(e) => setDiligence(e.target.value)}
              required
            />
          </label>

          <label>ค่าอาหาร Normal/วัน (฿)
            <input
              className="input-base"
              type="number"
              step="0.01"
              min="0"
              value={mealNormal}
              onChange={(e) => setMealNormal(e.target.value)}
              required
            />
          </label>

          <label>ค่าอาหาร OT/วัน (฿)
            <input
              className="input-base"
              type="number"
              step="0.01"
              min="0"
              value={mealOt}
              onChange={(e) => setMealOt(e.target.value)}
              required
            />
          </label>

          <label>OT ได้ค่าอาหาร (ชม.ขั้นต่ำ)
            <input
              className="input-base"
              type="number"
              step="0.5"
              min="0"
              max="24"
              value={otMealThreshold}
              onChange={(e) => setOtMealThreshold(e.target.value)}
              required
            />
          </label>
        </div>
      </div>

      <div className="settings-section">
        <h3 className="settings-section-title">3. รายการหักประจำเดือน</h3>
        <div className="settings-grid-3">
          <label>ฐานประกันสังคมสูงสุด (฿)
            <input
              className="input-base"
              type="number"
              step="1"
              min="0"
              value={ssMaxBase}
              onChange={(e) => setSsMaxBase(e.target.value)}
              required
            />
          </label>

          <label>อัตราประกันสังคม (0.05 = 5%)
            <input
              className="input-base"
              type="number"
              step="0.001"
              min="0"
              max="1"
              value={ssRate}
              onChange={(e) => setSsRate(e.target.value)}
              required
            />
          </label>

          <label>กยศ. หักคงที่/เดือน (฿)
            <input
              className="input-base"
              type="number"
              step="0.01"
              min="0"
              value={studentLoan}
              onChange={(e) => setStudentLoan(e.target.value)}
              required
            />
          </label>
        </div>
      </div>

      <div className="ot-preview-box">
        <div>
          <small className="text-muted">ค่าจ้าง/ชม. ({parsedSalary > 0 && parsedDivisor > 0 && parsedHours > 0 ? `${baht(parsedSalary)} ÷ ${parsedDivisor} ÷ ${parsedHours}` : '—'})</small>
          <strong>{previewRate > 0 ? `${baht(previewRate)} บาท/ชม.` : '—'}</strong>
        </div>
        <div>
          <small className="text-muted">รอบ {currentCycle} ({currentRange.from} – {currentRange.to})</small>
          <strong>หักคงที่ ฿{baht(previewSso + previewLoan)}/เดือน</strong>
          <small className="text-muted">ประกันสังคม ฿{baht(previewSso)} + กยศ. ฿{baht(previewLoan)}</small>
        </div>
      </div>
    </form>
  )
}
