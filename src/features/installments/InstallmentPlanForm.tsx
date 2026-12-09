import { useState, type FormEvent } from 'react'
import { todayBangkok } from '../../lib/date'
import {
  INSTALLMENT_MAX_MONTHS,
  countInitialPaidMonthsBefore,
  parseInterestRate,
  parseNonNegativeAmount,
  previewInstallmentSchedule,
} from '../../lib/installments'
import { baht, parseAmount } from '../../lib/money'
import { addMonthsYm, recurringDueDateForMonth } from '../../lib/recurring'
import { DatePickerField, MonthPickerField } from '../layout/DateTimeFields'

interface Props {
  onCreateInstallment: (input: {
    title: string
    total_amount: number
    months: number
    first_due: string
    initial_paid_months: number
    is_variable: boolean
    principal_remaining: number | null
    mrr_rate: number | null
    rate_formula: string | null
  }) => Promise<boolean>
  onCreateRecurring: (input: {
    title: string
    monthly_amount: number
    due_day: number
    start_month: string
    principal_remaining: number | null
    mrr_rate: number | null
    rate_formula: string | null
  }) => Promise<boolean>
}

type PlanMode = 'installment' | 'recurring'
type AmountMode = 'total' | 'per_month'
const FIXED_MONTH_PRESETS = ['3', '6', '10', '12', '24', '36', '48', '60', '72', '84'] as const
const VARIABLE_MONTH_PRESETS = ['12', '24', '36', '60', '120', '180', '240', '300', '360', '420'] as const

export default function InstallmentPlanForm({ onCreateInstallment, onCreateRecurring }: Props) {
  const today = todayBangkok()
  const currentMonth = today.slice(0, 7)
  const nextMonth = addMonthsYm(currentMonth, 1)

  const [mode, setMode] = useState<PlanMode>('installment')
  const [title, setTitle] = useState('')
  const [isVariable, setIsVariable] = useState(false)
  const [amountMode, setAmountMode] = useState<AmountMode>('total')
  const [totalText, setTotalText] = useState('')
  const [perMonthText, setPerMonthText] = useState('')
  const [monthsText, setMonthsText] = useState('12')
  const [firstDue, setFirstDue] = useState(today)
  const [initialPaidText, setInitialPaidText] = useState('0')

  const [recurringAmountText, setRecurringAmountText] = useState('')
  const [dueDayText, setDueDayText] = useState(() => String(Number(today.slice(8, 10))))
  const [startMonth, setStartMonth] = useState(currentMonth)
  const [trackHouseMeta, setTrackHouseMeta] = useState(false)

  const [principalText, setPrincipalText] = useState('')
  const [mrrText, setMrrText] = useState('')
  const [formulaText, setFormulaText] = useState('')
  const [invalid, setInvalid] = useState('')
  const [busy, setBusy] = useState(false)

  const parsedMonths = Number(monthsText)
  const validMonths =
    Number.isInteger(parsedMonths) && parsedMonths >= 1 && parsedMonths <= INSTALLMENT_MAX_MONTHS

  const parsedPerMonth = parseAmount(perMonthText)
  const parsedTotal =
    amountMode === 'total'
      ? parseAmount(totalText)
      : parsedPerMonth !== null && validMonths
        ? Math.round(parsedPerMonth * parsedMonths * 100) / 100
        : null

  const parsedInitialPaid = initialPaidText.trim() === '' ? 0 : Number(initialPaidText)
  const validInitialPaid =
    Number.isInteger(parsedInitialPaid) &&
    parsedInitialPaid >= 0 &&
    (!validMonths || parsedInitialPaid <= parsedMonths)

  const preview =
    parsedTotal !== null && validMonths ? previewInstallmentSchedule(parsedTotal, parsedMonths) : null

  const suggestedPaid =
    validMonths && /^\d{4}-\d{2}-\d{2}$/.test(firstDue)
      ? countInitialPaidMonthsBefore(firstDue, parsedMonths, today)
      : 0

  const parsedDueDay = Number(dueDayText)
  const validDueDay = Number.isInteger(parsedDueDay) && parsedDueDay >= 1 && parsedDueDay <= 31
  const parsedRecurringAmount = parseAmount(recurringAmountText)
  const recurringFirstDuePreview =
    validDueDay && /^\d{4}-(0[1-9]|1[0-2])$/.test(startMonth)
      ? recurringDueDateForMonth(startMonth, parsedDueDay)
      : null

  function selectInstallmentType(variable: boolean) {
    setIsVariable(variable)
    if (variable) {
      setAmountMode('per_month')
      if (monthsText === '12') setMonthsText('360')
    } else if (monthsText === '360') {
      setMonthsText('12')
    }
  }

  function switchMode(nextMode: PlanMode) {
    setMode(nextMode)
    setInvalid('')
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const cleanTitle = title.trim()
    if (!cleanTitle) return setInvalid('กรุณากรอกชื่อรายการ')

    const wantHouseMeta = mode === 'recurring' ? trackHouseMeta : isVariable
    const parsedPrincipal =
      wantHouseMeta && principalText.trim() !== '' ? parseNonNegativeAmount(principalText) : null
    if (wantHouseMeta && principalText.trim() !== '' && parsedPrincipal === null) {
      return setInvalid('เงินต้นคงเหลือต้องเป็น 0 หรือมากกว่า และมีทศนิยมไม่เกิน 2 ตำแหน่ง')
    }

    const parsedMrr = wantHouseMeta && mrrText.trim() !== '' ? parseInterestRate(mrrText) : null
    if (wantHouseMeta && mrrText.trim() !== '' && parsedMrr === null) {
      return setInvalid('อัตราดอกเบี้ย MRR ต้องอยู่ระหว่าง 0 ถึง 100 (ทศนิยมไม่เกิน 3 ตำแหน่ง)')
    }

    const cleanFormula = wantHouseMeta ? formulaText.trim() || null : null

    if (mode === 'recurring') {
      if (parsedRecurringAmount === null) {
        return setInvalid('ยอดจ่ายต่อเดือนต้องมากกว่า 0 และมีทศนิยมไม่เกิน 2 ตำแหน่ง')
      }
      if (!validDueDay) {
        return setInvalid('วันที่ครบกำหนดของทุกเดือนต้องเป็น 1 ถึง 31')
      }
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(startMonth)) {
        return setInvalid('กรุณาเลือกเดือนที่เริ่มนับ')
      }

      setInvalid('')
      setBusy(true)
      try {
        const ok = await onCreateRecurring({
          title: cleanTitle,
          monthly_amount: parsedRecurringAmount,
          due_day: parsedDueDay,
          start_month: startMonth,
          principal_remaining: parsedPrincipal,
          mrr_rate: parsedMrr,
          rate_formula: cleanFormula,
        })
        if (ok) {
          setTitle('')
          setRecurringAmountText('')
          setTrackHouseMeta(false)
          setPrincipalText('')
          setMrrText('')
          setFormulaText('')
        }
      } finally {
        setBusy(false)
      }
      return
    }

    if (!validMonths) return setInvalid(`จำนวนงวดต้องเป็นจำนวนเต็ม 1 ถึง ${INSTALLMENT_MAX_MONTHS} เดือน`)
    if (parsedTotal === null) {
      return setInvalid(
        amountMode === 'total'
          ? 'ยอดรวมต้องมากกว่า 0 และมีทศนิยมไม่เกิน 2 ตำแหน่ง'
          : 'ค่างวดต่อเดือนต้องมากกว่า 0 และมีทศนิยมไม่เกิน 2 ตำแหน่ง',
      )
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(firstDue)) return setInvalid('กรุณาเลือกวันครบกำหนดงวดแรก')
    if (!validInitialPaid) {
      return setInvalid(`จำนวนงวดที่ชำระแล้วย้อนหลังต้องอยู่ระหว่าง 0 ถึง ${parsedMonths} งวด`)
    }
    if (!preview) {
      return setInvalid('ยอดรวมน้อยกว่าขั้นต่ำ 0.01 บาทต่องวด')
    }

    setInvalid('')
    setBusy(true)
    try {
      const ok = await onCreateInstallment({
        title: cleanTitle,
        total_amount: parsedTotal,
        months: parsedMonths,
        first_due: firstDue,
        initial_paid_months: parsedInitialPaid,
        is_variable: isVariable,
        principal_remaining: parsedPrincipal,
        mrr_rate: parsedMrr,
        rate_formula: cleanFormula,
      })
      if (ok) {
        setTitle('')
        setTotalText('')
        setPerMonthText('')
        setMonthsText(isVariable ? '360' : '12')
        setInitialPaidText('0')
        setPrincipalText('')
        setMrrText('')
        setFormulaText('')
      }
    } finally {
      setBusy(false)
    }
  }

  const monthPresets = isVariable ? VARIABLE_MONTH_PRESETS : FIXED_MONTH_PRESETS
  const showRemainingPreview = Boolean(preview && validInitialPaid && parsedInitialPaid > 0)
  const paidBeforeAmount =
    showRemainingPreview
      ? parsedInitialPaid === parsedMonths
        ? parsedTotal!
        : Math.round(preview!.perMonth * parsedInitialPaid * 100) / 100
      : 0
  const remainingPreviewAmount =
    parsedTotal !== null ? Math.round((parsedTotal - paidBeforeAmount) * 100) / 100 : 0

  return (
    <form onSubmit={submit} className="card form">
      <div className="form-title">
        <h2>เพิ่มแผนผ่อน / จ่ายประจำ</h2>
      </div>

      <div className="segmented" role="group" aria-label="รูปแบบการนับงวด">
        <button
          type="button"
          aria-pressed={mode === 'installment'}
          onClick={() => switchMode('installment')}
        >
          มีกำหนดจำนวนงวด
        </button>
        <button
          type="button"
          aria-pressed={mode === 'recurring'}
          onClick={() => switchMode('recurring')}
        >
          ไม่มีกำหนด (บ้าน / ประจำ)
        </button>
      </div>

      <label>ชื่อรายการ
        <input
          className="input-base"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={
            mode === 'recurring'
              ? 'เช่น ค่างวดบ้าน, สินเชื่อบ้าน ธอส., ค่าส่วนกลาง…'
              : isVariable
                ? 'เช่น สินเชื่อบ้าน 30 ปี…'
                : 'เช่น ค่างวดรถ, มือถือ, ประกันรถ…'
          }
          maxLength={120}
          required
        />
      </label>

      {mode === 'recurring' ? (
        <>
          <label>ยอดจ่ายต่อเดือนปัจจุบัน (บาท)
            <input
              className="input-base"
              inputMode="decimal"
              value={recurringAmountText}
              onChange={(e) => setRecurringAmountText(e.target.value)}
              placeholder="เช่น 15500"
              required
            />
          </label>

          <div className="form-row-2">
            <label>ครบกำหนดทุกวันที่ (1–31)
              <input
                className="input-base"
                type="number"
                min="1"
                max="31"
                step="1"
                value={dueDayText}
                onChange={(e) => setDueDayText(e.target.value)}
                required
              />
              <small className="text-muted">หากเดือนไหนมีวันน้อยกว่า จะยึดวันสิ้นเดือนให้อัตโนมัติ</small>
            </label>

            <div>
              <MonthPickerField
                label="เริ่มนับตั้งแต่เดือน"
                value={startMonth}
                onChange={setStartMonth}
              />
              <span className="preset-row" style={{ marginTop: 6 }}>
                <button
                  type="button"
                  className={`btn-chip ${startMonth === currentMonth ? 'active' : ''}`}
                  onClick={() => setStartMonth(currentMonth)}
                >
                  เดือนนี้ ({currentMonth})
                </button>
                <button
                  type="button"
                  className={`btn-chip ${startMonth === nextMonth ? 'active' : ''}`}
                  onClick={() => setStartMonth(nextMonth)}
                >
                  เดือนหน้า ({nextMonth})
                </button>
              </span>
            </div>
          </div>

          <div className="holiday-allowance-box">
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={trackHouseMeta}
                onChange={(e) => setTrackHouseMeta(e.target.checked)}
              />
              <span>ระบุเงินต้นคงเหลือ / MRR (สำหรับค่างวดบ้าน)</span>
            </label>
            {trackHouseMeta ? (
              <>
                <label>เงินต้นคงเหลือปัจจุบัน (บาท · ไม่บังคับ)
                  <input
                    className="input-base"
                    inputMode="decimal"
                    value={principalText}
                    onChange={(e) => setPrincipalText(e.target.value)}
                    placeholder="เช่น 2850000"
                  />
                </label>
                <div className="form-row-2">
                  <label>MRR ปัจจุบัน (% · ไม่บังคับ)
                    <input
                      className="input-base"
                      inputMode="decimal"
                      value={mrrText}
                      onChange={(e) => setMrrText(e.target.value)}
                      placeholder="เช่น 6.80"
                    />
                  </label>
                  <label>สูตรดอกเบี้ย (ไม่บังคับ)
                    <input
                      className="input-base"
                      value={formulaText}
                      onChange={(e) => setFormulaText(e.target.value)}
                      placeholder="เช่น MRR - 1.50%"
                      maxLength={120}
                    />
                  </label>
                </div>
              </>
            ) : (
              <small className="text-muted">
                เหมาะกับบิลรายเดือนทุกประเภท (ค่าเน็ต, ค่าน้ำ, ค่าไฟ, ค่าเช่า, ค่าส่วนกลาง) — แก้ไขยอดตอนกดจ่ายจริงได้
              </small>
            )}
          </div>

          <div className="ot-preview-box">
            <div>
              <small className="text-muted">ยอดรายเดือน</small>
              <strong>{parsedRecurringAmount !== null ? `฿${baht(parsedRecurringAmount)}` : '—'}</strong>
            </div>
            <div>
              <small className="text-muted">รอบแรกที่เริ่มนับ</small>
              <strong>{recurringFirstDuePreview ?? '—'}</strong>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="segmented" role="group" aria-label="ประเภทแผนผ่อนชำระ">
            <button
              type="button"
              aria-pressed={!isVariable}
              onClick={() => selectInstallmentType(false)}
            >
              ค่างวดคงที่ (รถ / สินค้า)
            </button>
            <button
              type="button"
              aria-pressed={isVariable}
              onClick={() => selectInstallmentType(true)}
            >
              ปรับตาม MRR (ระบุงวด)
            </button>
          </div>

          {isVariable && (
            <div className="holiday-allowance-box">
              <label>เงินต้นคงเหลือปัจจุบัน (บาท · ไม่บังคับ)
                <input
                  className="input-base"
                  inputMode="decimal"
                  value={principalText}
                  onChange={(e) => setPrincipalText(e.target.value)}
                  placeholder="เช่น 2850000"
                />
              </label>
              <div className="form-row-2">
                <label>MRR ปัจจุบัน (% · ไม่บังคับ)
                  <input
                    className="input-base"
                    inputMode="decimal"
                    value={mrrText}
                    onChange={(e) => setMrrText(e.target.value)}
                    placeholder="เช่น 6.80"
                  />
                </label>
                <label>สูตรดอกเบี้ย (ไม่บังคับ)
                  <input
                    className="input-base"
                    value={formulaText}
                    onChange={(e) => setFormulaText(e.target.value)}
                    placeholder="เช่น MRR - 1.50%"
                    maxLength={120}
                  />
                </label>
              </div>
              <small className="text-muted">
                กรอกตามค่างวดที่จ่ายจริงตอนนี้ก่อนได้ เมื่อธนาคารปรับ MRR หรือครบช่วงโปรฯ ค่อยกดปรับค่างวดงวดที่เหลือภายหลัง
              </small>
            </div>
          )}

          <div className="segmented" role="group" aria-label="วิธีกำหนดยอดผ่อน">
            <button
              type="button"
              aria-pressed={amountMode === 'total'}
              onClick={() => setAmountMode('total')}
            >
              ยอดรวมทั้งหมด
            </button>
            <button
              type="button"
              aria-pressed={amountMode === 'per_month'}
              onClick={() => setAmountMode('per_month')}
            >
              ค่างวดต่อเดือน
            </button>
          </div>

          {amountMode === 'total' ? (
            <label>ยอดรวมทั้งหมด (บาท · รวมดอกเบี้ยแล้ว)
              <input
                className="input-base"
                inputMode="decimal"
                value={totalText}
                onChange={(e) => setTotalText(e.target.value)}
                placeholder="0.00"
                required
              />
            </label>
          ) : (
            <label>ค่างวดต่อเดือน (บาท)
              <input
                className="input-base"
                inputMode="decimal"
                value={perMonthText}
                onChange={(e) => setPerMonthText(e.target.value)}
                placeholder="เช่น 12220"
                required
              />
            </label>
          )}

          <label>จำนวนงวด (เดือน)
            <input
              className="input-base"
              type="number"
              min="1"
              max={INSTALLMENT_MAX_MONTHS}
              step="1"
              value={monthsText}
              onChange={(e) => setMonthsText(e.target.value)}
              required
            />
            <span className="preset-row">
              {monthPresets.map((m) => (
                <button
                  type="button"
                  key={m}
                  className={`btn-chip ${monthsText === m ? 'active' : ''}`}
                  onClick={() => setMonthsText(m)}
                >
                  {m} งวด
                </button>
              ))}
            </span>
          </label>

          <DatePickerField
            label="วันครบกำหนดงวดแรก"
            value={firstDue}
            onChange={setFirstDue}
            required
          />

          <label>ชำระไปแล้วก่อนหน้า (งวด · บันทึกย้อนหลัง)
            <input
              className="input-base"
              type="number"
              min="0"
              max={validMonths ? parsedMonths : INSTALLMENT_MAX_MONTHS}
              step="1"
              value={initialPaidText}
              onChange={(e) => setInitialPaidText(e.target.value)}
            />
            {suggestedPaid > 0 && (
              <span className="preset-row">
                <button
                  type="button"
                  className="btn-chip"
                  onClick={() => setInitialPaidText(String(suggestedPaid))}
                >
                  คำนวณครบถึงก่อนวันนี้ ({suggestedPaid} งวด)
                </button>
              </span>
            )}
            <small className="text-muted">
              ใส่ 0 สำหรับแผนใหม่; งวดย้อนหลังจะถูกมาร์คจ่ายแล้วโดยไม่สร้างรายจ่ายย้อนหลังในสมุดบัญชี
            </small>
          </label>

          <div className="ot-preview-box">
            <div>
              <small className="text-muted">
                {amountMode === 'per_month' ? 'ยอดรวมทั้งหมด' : 'ค่างวดต่อเดือน'}
              </small>
              <strong>
                {preview
                  ? amountMode === 'per_month'
                    ? `฿${baht(parsedTotal!)}`
                    : `฿${baht(preview.perMonth)}`
                  : '—'}
              </strong>
            </div>
            <div>
              <small className="text-muted">
                {showRemainingPreview
                  ? `คงเหลือ (${parsedMonths - parsedInitialPaid} งวด)`
                  : preview?.hasRemainderAdjustment
                    ? 'งวดสุดท้าย (ปรับเศษสตางค์)'
                    : 'จำนวนงวดทั้งหมด'}
              </small>
              <strong className={showRemainingPreview ? 'expense' : preview?.hasRemainderAdjustment ? 'income' : ''}>
                {preview
                  ? showRemainingPreview
                    ? `฿${baht(remainingPreviewAmount)}`
                    : preview.hasRemainderAdjustment
                      ? `฿${baht(preview.lastMonth)}`
                      : `${parsedMonths} งวด`
                  : '—'}
              </strong>
            </div>
          </div>
        </>
      )}

      {invalid && <p className="error-banner" role="alert">{invalid}</p>}

      <button className="btn-primary full" disabled={busy}>
        {busy
          ? 'กำลังบันทึก…'
          : mode === 'recurring'
            ? 'เพิ่มรายการไม่มีกำหนด'
            : 'สร้างแผนผ่อนชำระ'}
      </button>
    </form>
  )
}
