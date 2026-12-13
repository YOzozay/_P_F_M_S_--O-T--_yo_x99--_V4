import { useCallback, useEffect, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { toast } from 'sonner'
import { todayBangkok } from '../../lib/date'
import { downloadTextFile } from '../../lib/export'
import { baht } from '../../lib/money'
import {
  bangkokParts,
  calculatePayrollSummary,
  countTotalWorkedDays,
  cycleDateRange,
  cycleOfDate,
  cycleOfTimestamp,
  effectiveSalaryForDate,
  entryPaidMinutes,
  groupEntriesByCycle,
  hourlyRate,
  OT_TYPE_LABEL,
  otEntriesToCsv,
  summarizeOt,
} from '../../lib/ot'
import type { OtEntry, OtSettings, OtType, SalaryHistoryItem, WorkDay } from '../../lib/types'
import { DatePickerField, MonthPickerField } from '../layout/DateTimeFields'
import * as api from './api'
import OtForm from './OtForm'

interface Props {
  user: User
  onOpenSettings: () => void
}

type Scope = 'cycle' | 'all'
type DaysMode = 'logged' | 'custom'

const OT_TYPE_BADGE_CLASS: Record<OtType, string> = {
  workday_ot: 'badge ot-badge-workday',
  holiday_work: 'badge ot-badge-holiday-work',
  holiday_ot: 'badge ot-badge-holiday-ot',
}

export default function OtPage({ user, onOpenSettings }: Props) {
  const [settings, setSettings] = useState<OtSettings | null | undefined>(undefined)
  const [salaryHistory, setSalaryHistory] = useState<SalaryHistoryItem[]>([])
  const [cycle, setCycle] = useState('')
  const [scope, setScope] = useState<Scope>('cycle')
  const [daysMode, setDaysMode] = useState<DaysMode>('logged')
  const [workingDaysInput, setWorkingDaysInput] = useState('')
  const [quickDate, setQuickDate] = useState(todayBangkok)
  const [quickBusy, setQuickBusy] = useState(false)
  const [rows, setRows] = useState<OtEntry[]>([])
  const [workDays, setWorkDays] = useState<WorkDay[]>([])
  const [loading, setLoading] = useState(true)
  const [deletingWorkDayIds, setDeletingWorkDayIds] = useState<Set<string>>(() => new Set())
  const [deletingOtIds, setDeletingOtIds] = useState<Set<string>>(() => new Set())
  const [editing, setEditing] = useState<OtEntry | null>(null)
  const [error, setError] = useState('')
  const request = useRef(0)
  const formColRef = useRef<HTMLDivElement>(null)

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e))

  useEffect(() => {
    let active = true
    Promise.all([api.getOtSettings(user.id), api.listSalaryHistory(user.id)])
      .then(([data, history]) => {
        if (!active) return
        setSettings(data)
        setSalaryHistory(history)
        if (data) {
          setCycle(cycleOfDate(todayBangkok(), data.cutoff_day))
          setWorkingDaysInput(String(data.working_days_per_cycle))
        } else {
          setLoading(false)
        }
      })
      .catch((e) => {
        if (active) {
          fail(e)
          setSettings(null)
          setLoading(false)
        }
      })
    return () => { active = false }
  }, [user.id])

  const reload = useCallback(async () => {
    if (!settings || !cycle) return
    const mine = ++request.current
    setLoading(true)
    try {
      const range = scope === 'cycle' ? cycleDateRange(cycle, settings.cutoff_day) : undefined
      const [entriesData, workDaysData] = await Promise.all([
        api.listOtEntries(user.id, range),
        api.listWorkDays(user.id, range ? { from: range.from, to: range.to } : undefined),
      ])
      if (mine === request.current) {
        setRows(entriesData)
        setWorkDays(workDaysData)
        setError('')
      }
    } catch (e) {
      if (mine === request.current) {
        fail(e)
      }
    } finally {
      if (mine === request.current) setLoading(false)
    }
  }, [user.id, settings, cycle, scope])

  const latestReload = useRef(reload)
  latestReload.current = reload
  useEffect(() => { reload() }, [reload])

  async function run(action: () => Promise<unknown>) {
    try {
      await action()
      setError('')
      await latestReload.current()
      return true
    } catch (e) {
      fail(e)
      return false
    }
  }

  async function quickCheckIn(targetDate: string) {
    if (!settings || quickBusy) return
    setQuickBusy(true)
    const ok = await run(() => api.logWorkDay(user.id, targetDate))
    setQuickBusy(false)
    if (ok) {
      toast.success(`บันทึกวันทำงานปกติ (${targetDate}) แล้ว`)
      if (scope === 'cycle') {
        setCycle(cycleOfDate(targetDate, settings.cutoff_day))
      }
    }
  }

  async function handleDeleteWorkDay(id: string) {
    if (deletingWorkDayIds.has(id)) return
    setDeletingWorkDayIds((prev) => new Set(prev).add(id))
    try {
      await run(() => api.deleteWorkDay(id))
    } finally {
      setDeletingWorkDayIds((prev) => {
        const next = new Set(prev)
        next.delete(id)
        return next
      })
    }
  }

  async function handleDeleteOtEntry(entry: OtEntry) {
    if (deletingOtIds.has(entry.id)) return
    if (!window.confirm('ลบรายการ OT นี้?')) return
    setDeletingOtIds((prev) => new Set(prev).add(entry.id))
    try {
      const ok = await run(() => api.deleteOtEntry(entry.id))
      if (ok && editing?.id === entry.id) {
        setEditing(null)
      }
    } finally {
      setDeletingOtIds((prev) => {
        const next = new Set(prev)
        next.delete(entry.id)
        return next
      })
    }
  }

  if (settings === undefined) {
    return (
      <div className="card empty-state">
        <p>กำลังโหลดข้อมูล OT…</p>
      </div>
    )
  }

  if (!settings) {
    return (
      <section className="card placeholder-card">
        <span className="badge">เริ่มต้นใช้งาน OT</span>
        <h2>ยังไม่ได้ตั้งค่าเงินเดือนและอัตรา OT</h2>
        <p className="text-muted">
          กรุณากำหนดฐานเงินเดือน ชั่วโมงทำงานต่อวัน วันตัดรอบเงินเดือน สวัสดิการ และรายการหักก่อนเริ่มบันทึก OT
        </p>
        {error && <p className="error-banner" role="alert">เกิดข้อผิดพลาด: {error}</p>}
        <button type="button" className="btn-primary" onClick={onOpenSettings}>
          ไปตั้งค่า OT
        </button>
      </section>
    )
  }

  const total = summarizeOt(rows)
  const selectedRange = cycle ? cycleDateRange(cycle, settings.cutoff_day) : null
  const refDate = selectedRange?.to ?? todayBangkok()
  const activeBaseSalary = effectiveSalaryForDate(settings, salaryHistory, refDate)
  const currentRate = hourlyRate(activeBaseSalary, settings.hours_per_day, settings.divisor_days)
  const groups = groupEntriesByCycle(rows, settings.cutoff_day)

  const loggedWorkDays = countTotalWorkedDays(rows, workDays)
  const trimmedWorkingDays = workingDaysInput.trim()
  const parsedWorkingDays = Number(trimmedWorkingDays)
  const isCustomDaysValid =
    trimmedWorkingDays !== '' &&
    Number.isFinite(parsedWorkingDays) &&
    parsedWorkingDays >= 0 &&
    parsedWorkingDays <= 31
  const validCustomDays = isCustomDaysValid
    ? parsedWorkingDays
    : Number(settings.working_days_per_cycle)

  const payroll = scope === 'cycle' && selectedRange
    ? calculatePayrollSummary({
        settings,
        entries: rows,
        cycleEndDate: selectedRange.to,
        salaryHistory,
        workingDaysOverride: validCustomDays,
        workDays,
        daysMode,
      })
    : null

  const dailyNormalAllowance = Number(settings.meal_normal_per_day) + Number(settings.fuel_per_day)
  const today = todayBangkok()
  const hasWorkDay = workDays.some((w) => w.work_date === quickDate)
  const hasOt = rows.some((r) => bangkokParts(r.start_at).date === quickDate)
  const hasOtAllowance = rows.some(
    (r) => bangkokParts(r.start_at).date === quickDate && Number(r.allowance_amount ?? 0) > 0,
  )
  const allowanceDates = new Set(
    rows
      .filter((r) => Number(r.allowance_amount ?? 0) > 0)
      .map((r) => bangkokParts(r.start_at).date)
      .filter(Boolean),
  )
  const quickDateDone = hasWorkDay || hasOt
  const quickDateLabel = quickDate === today ? 'วันนี้' : `วันที่ ${quickDate}`

  return (
    <div className="ledger-page">
      <section className="page-toolbar" aria-label="ตัวกรองรอบเงินเดือน">
        <div className="page-toolbar-filters is-ot">
          <div className="toolbar-month">
            <MonthPickerField
              compact
              ariaLabel={`รอบเงินเดือน (ตัดวันที่ ${settings.cutoff_day})`}
              value={cycle}
              disabled={scope === 'all'}
              onChange={(next) => {
                setCycle(next)
                setRows([])
                setWorkDays([])
                setEditing(null)
                setLoading(true)
              }}
            />
          </div>
          {selectedRange && scope === 'cycle' && (
            <small className="text-muted toolbar-meta nowrap">
              รอบ {selectedRange.from} – {selectedRange.to} (ตัดวันที่ {settings.cutoff_day})
            </small>
          )}
        </div>

        <div className="page-toolbar-actions">
          <button
            type="button"
            className={`btn-chip toolbar-chip ${scope === 'cycle' ? 'active' : ''}`}
            aria-pressed={scope === 'cycle'}
            onClick={() => setScope('cycle')}
          >
            เฉพาะรอบนี้
          </button>
          <button
            type="button"
            className={`btn-chip toolbar-chip ${scope === 'all' ? 'active' : ''}`}
            aria-pressed={scope === 'all'}
            onClick={() => setScope('all')}
          >
            แสดงทุกรอบ
          </button>
        </div>
      </section>

      <section className="card ot-summary-strip" aria-label="สรุป OT">
        <div className="ot-strip-cell is-primary">
          <div className="strip-primary-meta">
            <span className="summary-label"><i className="dot in" aria-hidden="true" />ยอดรวมรายการ OT</span>
            <small className="text-muted">
              {total.totalAllowanceAmount + total.totalOtMealAmount > 0
                ? `ค่าแรง ฿${baht(total.totalAmount - total.totalAllowanceAmount - total.totalOtMealAmount)} · สวัสดิการ ฿${baht(total.totalAllowanceAmount + total.totalOtMealAmount)} · ${loggedWorkDays} วัน`
                : `วันทำงานที่ลงในรอบ: ${loggedWorkDays} วัน`}
            </small>
          </div>
          <strong className="ledger-summary-val income">฿{baht(total.totalAmount)}</strong>
        </div>

        <div className="ot-strip-cell">
          <span className="summary-label"><i className="dot bal" aria-hidden="true" />ชั่วโมงสุทธิรวม</span>
          <strong className="ledger-summary-val">{total.totalHours.toFixed(2)} ชม.</strong>
          <small className="text-muted">
            <span className="nowrap">{Number(settings.workday_ot_rate)}x {(total.byTypeMinutes.workday_ot / 60).toFixed(1)}</span>
            {' · '}
            <span className="nowrap">{Number(settings.holiday_work_rate)}x {(total.byTypeMinutes.holiday_work / 60).toFixed(1)}</span>
            {' · '}
            <span className="nowrap">{Number(settings.holiday_ot_rate)}x {(total.byTypeMinutes.holiday_ot / 60).toFixed(1)}</span>
          </small>
        </div>

        <div className="ot-strip-cell">
          <span className="summary-label">เรต/ชม. (ฐาน ฿{baht(activeBaseSalary)})</span>
          <strong className="ledger-summary-val">฿{baht(currentRate)}</strong>
          <button type="button" className="btn-link left-link nowrap" onClick={onOpenSettings}>
            ตั้งค่า OT →
          </button>
        </div>
      </section>

      {error && <p className="error-banner" role="alert">เกิดข้อผิดพลาด: {error}</p>}

      <section className="ledger-grid">
        <div className="ledger-form-col stack-col ot-form-col" ref={formColRef}>
          <OtForm
            key={editing?.id ?? 'new'}
            settings={settings}
            salaryHistory={salaryHistory}
            existingEntries={rows}
            existingWorkDayDates={workDays.map((w) => w.work_date)}
            editing={editing}
            onCancel={() => setEditing(null)}
            onSave={async (input) => {
              const wasEditing = Boolean(editing)
              const ok = await run(() => api.saveOtEntry(input, editing?.id))
              if (ok) {
                setEditing(null)
                toast.success(wasEditing ? 'อัปเดตรายการ OT แล้ว' : 'บันทึกรายการ OT แล้ว')
                if (scope === 'cycle') {
                  setCycle(cycleOfTimestamp(input.start_at, settings.cutoff_day))
                }
              }
              return ok
            }}
            onSaveSplit={async (inputs) => {
              const ok = await run(() => api.insertOtEntries(inputs))
              if (ok) {
                toast.success(`บันทึกรายการ OT ${inputs.length} รายการแล้ว`)
                if (inputs[0] && scope === 'cycle') {
                  setCycle(cycleOfTimestamp(inputs[0].start_at, settings.cutoff_day))
                }
              }
              return ok
            }}
          />
          <section className="card quick-workday-card" aria-label="ปุ่มกดด่วนวันทำงานปกติ">
            <div className="form-title">
              <div>
                <h2>วันทำงานปกติ (ไม่มี OT)</h2>
                <small className="text-muted">
                  ลง 1 ปุ่ม เพื่อรับค่าอาหาร ฿{baht(Number(settings.meal_normal_per_day))} + ค่าน้ำมัน ฿{baht(Number(settings.fuel_per_day))}
                </small>
              </div>
              <span className="badge ot-badge-allowance">+฿{baht(dailyNormalAllowance)}/วัน</span>
            </div>

            <div className="quick-workday-controls">
              <DatePickerField
                label="วันที่ทำงาน"
                value={quickDate}
                onChange={(d) => setQuickDate(d)}
              />
              <button
                type="button"
                className={`btn-quick-workday ${quickDateDone ? 'is-done' : ''}`}
                disabled={quickBusy || quickDateDone}
                onClick={() => quickCheckIn(quickDate)}
              >
                {quickBusy
                  ? 'กำลังบันทึก…'
                  : hasOtAllowance
                    ? `✓ ${quickDateLabel}มี OT ที่รวมอาหาร+น้ำมันแล้ว`
                    : hasOt
                      ? `✓ ${quickDateLabel}มี OT แล้ว (นับรวมวันทำงานแล้ว)`
                      : hasWorkDay
                        ? `✓ ลงวันทำงานปกติ${quickDateLabel}แล้ว`
                        : `+ ลงวันทำงานปกติ (${quickDate === today ? 'วันนี้' : quickDate})`}
              </button>
            </div>

            {hasOt && !hasWorkDay && (
              <small className="text-muted">
                {hasOtAllowance
                  ? 'รายการ OT วันนี้บวกค่าอาหาร Normal + ค่าน้ำมันเข้าไว้แล้ว — เปลี่ยนวันที่ด้านบนเพื่อลงวันอื่นได้'
                  : 'วันที่มี OT ระบบนับเป็นวันทำงานให้แล้ว (ได้ค่าอาหารปกติ + ค่าน้ำมันอัตโนมัติ) — เปลี่ยนวันที่ด้านบนเพื่อลงวันอื่นได้'}
              </small>
            )}
          </section>
        </div>

        <div className="ledger-list-col">
          {payroll && (
            <section className="card payroll-card" aria-label="สรุปรายได้สุทธิรอบนี้">
              <div className="payroll-head">
                <div>
                  <h2>สรุปรายรับ–รายหัก (รอบ {cycle})</h2>
                  <small className="text-muted">ประมาณการเงินเดือน + OT + สวัสดิการ − รายการหัก</small>
                </div>
                <div className="payroll-days-controls">
                  <div className="preset-row">
                    <button
                      type="button"
                      className={`btn-chip ${daysMode === 'logged' ? 'active' : ''}`}
                      onClick={() => setDaysMode('logged')}
                    >
                      นับที่ลงจริง ({loggedWorkDays} วัน)
                    </button>
                    <button
                      type="button"
                      className={`btn-chip ${daysMode === 'custom' ? 'active' : ''}`}
                      onClick={() => setDaysMode('custom')}
                    >
                      กำหนดเอง
                    </button>
                  </div>
                  {daysMode === 'custom' && (
                    <>
                      <label className="payroll-days-input">
                        <span>วันทำงานรอบนี้</span>
                        <input
                          className="input-base"
                          type="number"
                          min="0"
                          max="31"
                          step="0.5"
                          value={workingDaysInput}
                          aria-invalid={!isCustomDaysValid}
                          onChange={(e) => setWorkingDaysInput(e.target.value)}
                        />
                      </label>
                      {!isCustomDaysValid && (
                        <small className="expense" role="alert">
                          กรุณาระบุวันทำงาน 0–31 วัน (คำนวณด้วยค่าเริ่มต้น {Number(settings.working_days_per_cycle)} วัน)
                        </small>
                      )}
                    </>
                  )}
                </div>
              </div>

              <div className="payroll-lines">
                <div className="payroll-row">
                  <span>เงินเดือนฐาน</span>
                  <strong>฿{baht(payroll.baseSalary)}</strong>
                </div>
                <div className="payroll-row">
                  <span>ค่าแรง OT สะสม</span>
                  <strong className="income">+฿{baht(payroll.otPay)}</strong>
                </div>
                <div className="payroll-row">
                  <span>ค่าอาหารปกติ ({payroll.workingDays} วัน × ฿{baht(Number(settings.meal_normal_per_day))})</span>
                  <strong className="income">+฿{baht(payroll.mealNormal)}</strong>
                </div>
                <div className="payroll-row">
                  <span>
                    ค่าอาหาร OT ({payroll.otMealDays} วัน × ฿{baht(Number(settings.meal_ot_per_day))}
                    {Number(settings.ot_meal_threshold_hours) > 0 ? ` · ≥${Number(settings.ot_meal_threshold_hours)} ชม.` : ''})
                  </span>
                  <strong className="income">+฿{baht(payroll.mealOt)}</strong>
                </div>
                <div className="payroll-row">
                  <span>ค่าน้ำมัน ({payroll.workingDays} วัน × ฿{baht(Number(settings.fuel_per_day))})</span>
                  <strong className="income">+฿{baht(payroll.fuel)}</strong>
                </div>
                <div className="payroll-row">
                  <span>เบี้ยขยัน</span>
                  <strong className="income">+฿{baht(payroll.diligence)}</strong>
                </div>

                <div className="payroll-subtotal">
                  <span>รายได้รวม (Gross)</span>
                  <strong>฿{baht(payroll.grossIncome)}</strong>
                </div>

                <div className="payroll-row">
                  <span>หัก ประกันสังคม ({(Number(settings.social_security_rate) * 100).toFixed(1)}%, เพดาน ฿{baht(Number(settings.social_security_max_base))})</span>
                  <strong className="expense">−฿{baht(payroll.socialSecurity)}</strong>
                </div>
                <div className="payroll-row">
                  <span>หัก กยศ. คงที่</span>
                  <strong className="expense">−฿{baht(payroll.studentLoan)}</strong>
                </div>

                <div className="payroll-net">
                  <span>รายได้สุทธิประมาณการ (Net)</span>
                  <strong className={payroll.netIncome < 0 ? 'expense' : undefined}>
                    {payroll.netIncome < 0 ? '−' : ''}฿{baht(Math.abs(payroll.netIncome))}
                  </strong>
                </div>
              </div>
            </section>
          )}

          {workDays.length > 0 && (
            <section className="card workdays-card" aria-label="วันที่ลงวันทำงานปกติ">
              <div className="settings-section-head">
                <h2>วันทำงานปกติที่กดลงไว้ ({workDays.length} วัน)</h2>
                <small className="text-muted">ได้ค่าอาหาร Normal + ค่าน้ำมัน (ไม่รวมวันที่มี OT ซ้ำ)</small>
              </div>
              <div className="workdays-chips">
                {workDays.map((w) => (
                  <span key={w.id} className="workday-pill">
                    <span>{w.work_date}{allowanceDates.has(w.work_date) ? ' (รวมใน OT แล้ว)' : ''}</span>
                    <button
                      type="button"
                      aria-label={`ลบวันทำงานปกติ ${w.work_date}`}
                      disabled={deletingWorkDayIds.has(w.id)}
                      onClick={() => void handleDeleteWorkDay(w.id)}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </section>
          )}

          <div className="ledger-list-header">
            <h2>รายการ OT ({rows.length})</h2>
            <button
              type="button"
              className="btn-outline"
              disabled={rows.length === 0}
              onClick={() => {
                const csv = otEntriesToCsv(rows, settings.cutoff_day)
                downloadTextFile(`ot-${scope === 'cycle' ? cycle : 'all'}.csv`, csv, 'text/csv;charset=utf-8')
              }}
            >
              ส่งออก CSV
            </button>
          </div>

          {loading ? (
            <div className="card empty-state"><p>กำลังโหลดข้อมูล OT…</p></div>
          ) : groups.length === 0 ? (
            <div className="card empty-state">
              <strong>ยังไม่มีรายการ OT</strong>
              <small>วันไหนไม่ทำ OT กดปุ่ม &quot;ลงวันทำงานปกติ&quot; ด้านซ้าย หรือเพิ่ม OT จากฟอร์มได้เลย</small>
            </div>
          ) : (
            <div className="ot-groups">
              {groups.map((group) => (
                <div key={group.cycle} className="card-overflow">
                  <div className="cycle-group-head">
                    <div>
                      <strong>รอบ {group.cycle}</strong>
                      <small className="text-muted"> ({group.range.from} ถึง {group.range.to})</small>
                    </div>
                    <div className="cycle-group-total">
                      <span className="text-muted">{(group.totalMinutes / 60).toFixed(2)} ชม.</span>
                      <strong className="income">฿{baht(group.totalAmount)}</strong>
                    </div>
                  </div>

                  <div className="ot-table-head" aria-hidden="true">
                    <span>วัน-เวลา</span>
                    <span>ประเภท / หมายเหตุ</span>
                    <span className="right">ชม.สุทธิ</span>
                    <span className="right">ยอดเงิน</span>
                    <span className="right">จัดการ</span>
                  </div>

                  <ul className="tx-list">
                    {group.entries.map((entry) => {
                      const s = bangkokParts(entry.start_at)
                      const e = bangkokParts(entry.end_at)
                      const mins = entryPaidMinutes(entry)
                      const nextDay = e.date !== s.date
                      return (
                        <li key={entry.id} className="ot-row">
                          <div className="ot-when">
                            <b>{s.date}</b>
                            <small className="text-muted">
                              {entry.entry_mode === 'hours'
                                ? 'กรอกรายชั่วโมง'
                                : `${s.time}–${e.time}${nextDay ? ' (+1 วัน)' : ''}`}
                            </small>
                          </div>

                          <div className="tx-meta">
                            <div className="row wrap">
                              <span className={OT_TYPE_BADGE_CLASS[entry.ot_type]}>{OT_TYPE_LABEL[entry.ot_type]}</span>
                              <small className="text-muted">{Number(entry.multiplier)}x</small>
                              {Number(entry.allowance_amount) > 0 && (
                                <span className="badge ot-badge-allowance">+อาหาร/น้ำมัน ฿{baht(Number(entry.allowance_amount))}</span>
                              )}
                              {Number(entry.ot_meal_amount) > 0 && (
                                <span className="badge ot-badge-ot-meal">+อาหาร OT ฿{baht(Number(entry.ot_meal_amount))}</span>
                              )}
                            </div>
                            <small className="text-muted">
                              {entry.note ?? ''}
                              {Number(entry.allowance_amount) > 0 || Number(entry.ot_meal_amount) > 0
                                ? `${entry.note ? ' · ' : ''}ค่าแรง ฿${baht(Number(entry.amount) - Number(entry.allowance_amount) - Number(entry.ot_meal_amount))}`
                                : ''}
                              {entry.break_minutes > 0
                                ? `${entry.note || Number(entry.allowance_amount) > 0 || Number(entry.ot_meal_amount) > 0 ? ' · ' : ''}พัก ${entry.break_minutes} น.`
                                : ''}
                              {entry.round_minutes > 0 ? ` · ปัด ${entry.round_minutes} น.` : ''}
                            </small>
                          </div>

                          <span className="ot-hours">{(mins / 60).toFixed(2)} ชม.</span>

                          <strong className="tx-amount income">
                            +฿{baht(Number(entry.amount))}
                          </strong>

                          <div className="row tx-actions">
                            <button
                              type="button"
                              className="btn-link"
                              disabled={deletingOtIds.has(entry.id)}
                              onClick={() => {
                                setEditing(entry)
                                if (window.innerWidth < 1120) {
                                  formColRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                                }
                              }}
                            >
                              แก้ไข
                            </button>
                            <button
                              type="button"
                              className="btn-danger"
                              disabled={deletingOtIds.has(entry.id)}
                              onClick={() => void handleDeleteOtEntry(entry)}
                            >
                              {deletingOtIds.has(entry.id) ? 'กำลังลบ…' : 'ลบ'}
                            </button>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
