import { useState, type FormEvent } from 'react'
import { todayBangkok } from '../../lib/date'
import {
  INSTALLMENT_MAX_MONTHS,
  countInitialPaidMonthsBefore,
  normalizePaymentChannel,
  parseInterestRate,
  parseNonNegativeAmount,
  previewInstallmentSchedule,
} from '../../lib/installments'
import { baht, parseAmount } from '../../lib/money'
import { addMonthsYm, recurringDueDateForMonth } from '../../lib/recurring'
import type { PaymentChannel } from '../../lib/types'
import { DatePickerField, MonthPickerField } from '../layout/DateTimeFields'
import PaymentChannelSelect from './PaymentChannelSelect'

interface Props {
  channels: PaymentChannel[]
  onCreateChannel: (name: string) => Promise<PaymentChannel>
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
    payment_channel: string | null
    exclude_from_batch_pay: boolean
  }) => Promise<boolean>
  onCreateRecurring: (input: {
    title: string
    monthly_amount: number
    due_day: number
    start_month: string
    principal_remaining: number | null
    mrr_rate: number | null
    rate_formula: string | null
    payment_channel: string | null
    exclude_from_batch_pay: boolean
  }) => Promise<boolean>
}

type PlanMode = 'installment' | 'recurring'
type AmountMode = 'total' | 'per_month'
const FIXED_MONTH_PRESETS = ['6', '10', '12', '24', '36', '60', '84'] as const
const VARIABLE_MONTH_PRESETS = ['12', '36', '60', '120', '240', '360'] as const

export default function InstallmentPlanForm({
  channels,
  onCreateChannel,
  onCreateInstallment,
  onCreateRecurring,
}: Props) {
  const today = todayBangkok()
  const currentMonth = today.slice(0, 7)
  const nextMonth = addMonthsYm(currentMonth, 1)

  const [mode, setMode] = useState<PlanMode>('installment')
  const [title, setTitle] = useState('')
  const [paymentChannel, setPaymentChannel] = useState('')
  const [excludeFromBatch, setExcludeFromBatch] = useState(false)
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
  const [extraOpen, setExtraOpen] = useState(false)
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
          payment_channel: normalizePaymentChannel(paymentChannel),
          exclude_from_batch_pay: excludeFromBatch,
        })
        if (ok) {
          setTitle('')
          setPaymentChannel('')
          setExcludeFromBatch(false)
          setRecurringAmountText('')
          setTrackHouseMeta(false)
          setPrincipalText('')
          setMrrText('')
          setFormulaText('')
          setExtraOpen(false)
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
        payment_channel: normalizePaymentChannel(paymentChannel),
        exclude_from_batch_pay: excludeFromBatch,
      })
      if (ok) {
        setTitle('')
        setPaymentChannel('')
        setExcludeFromBatch(false)
        setTotalText('')
        setPerMonthText('')
        setMonthsText(isVariable ? '360' : '12')
        setInitialPaidText('0')
        setPrincipalText('')
        setMrrText('')
        setFormulaText('')
        setExtraOpen(false)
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
    <form onSubmit={submit} className="card form ot-form">
      <div className="form-title">
        <h2>เพิ่มรายการ</h2>
        <div className="segmented segmented-sm" role="group" aria-label="รูปแบบการนับงวด">
          <button
            type="button"
            aria-pressed={mode === 'installment'}
            onClick={() => switchMode('installment')}
          >
            มีจำนวนงวด
          </button>
          <button
            type="button"
            aria-pressed={mode === 'recurring'}
            onClick={() => switchMode('recurring')}
          >
            ไม่มีกำหนด
          </button>
        </div>
      </div>

      <label>ชื่อรายการ
        <input
          className="input-base"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={
            mode === 'recurring'
              ? 'เช่น ค่าบ้าน, เน็ตบ้าน, ค่าไฟ…'
              : isVariable
                ? 'เช่น สินเชื่อบ้าน 30 ปี…'
                : 'เช่น ค่างวดรถ, มือถือ, ประกัน…'
          }
          maxLength={120}
          required
        />
      </label>

      <PaymentChannelSelect
        label={mode === 'recurring' ? 'ประเภท / บัตรที่ใช้จ่าย (ไม่บังคับ)' : 'ประเภท / บัตรที่ใช้ผ่อน (ไม่บังคับ)'}
        value={paymentChannel}
        channels={channels}
        disabled={busy}
        showEmptyHint
        onChange={setPaymentChannel}
        onCreateChannel={onCreateChannel}
      />

      {mode === 'recurring' ? (
        <>
          <div className="ot-field-row">
            <label>ยอดต่อเดือน (฿)
              <input
                className="input-base"
                inputMode="decimal"
                value={recurringAmountText}
                onChange={(e) => setRecurringAmountText(e.target.value)}
                placeholder="เช่น 10000"
                required
              />
            </label>
            <label>ครบกำหนดวันที่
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
            </label>
          </div>

          <div>
            <MonthPickerField
              label="เริ่มนับตั้งแต่เดือน"
              value={startMonth}
              onChange={setStartMonth}
            />
            <div className="preset-row" style={{ marginTop: 6 }}>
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
            </div>
          </div>

          <details
            className="ot-extra"
            open={extraOpen}
            onToggle={(e) => setExtraOpen(e.currentTarget.open)}
          >
            <summary>
              <span className="ot-extra-title">เงินต้น &amp; MRR (ค่างวดบ้าน)</span>
              <span className="ot-extra-pills">
                {trackHouseMeta && <span className="ot-extra-pill ot-meal">MRR</span>}
                {excludeFromBatch && <span className="ot-extra-pill muted">ยกเว้นจ่ายรวม</span>}
              </span>
            </summary>
            <div className="ot-extra-body">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={trackHouseMeta}
                  onChange={(e) => setTrackHouseMeta(e.target.checked)}
                />
                <span>ระบุเงินต้นคงเหลือ / MRR</span>
              </label>
              {trackHouseMeta ? (
                <>
                  <label>เงินต้นคงเหลือปัจจุบัน (บาท)
                    <input
                      className="input-base"
                      inputMode="decimal"
                      value={principalText}
                      onChange={(e) => setPrincipalText(e.target.value)}
                      placeholder="เช่น 2850000"
                    />
                  </label>
                  <div className="ot-field-row">
                    <label>MRR (%)
                      <input
                        className="input-base"
                        inputMode="decimal"
                        value={mrrText}
                        onChange={(e) => setMrrText(e.target.value)}
                        placeholder="เช่น 6.80"
                      />
                    </label>
                    <label>สูตรดอกเบี้ย
                      <input
                        className="input-base"
                        value={formulaText}
                        onChange={(e) => setFormulaText(e.target.value)}
                        placeholder="MRR - 1.50%"
                        maxLength={120}
                      />
                    </label>
                  </div>
                </>
              ) : (
                <small className="text-muted">
                  เหมาะกับบิลรายเดือนทุกประเภท (ค่าเน็ต, ค่าน้ำ, ค่าไฟ, ค่าบ้าน) — แก้ไขยอดตอนกดจ่ายจริงได้
                </small>
              )}
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={excludeFromBatch}
                  onChange={(e) => setExcludeFromBatch(e.target.checked)}
                />
                <span>ยกเว้นจากปุ่ม &quot;จ่ายทั้งหมด&quot; (ไม่ต้องติ๊กอัตโนมัติ)</span>
              </label>
            </div>
          </details>
        </>
      ) : (
        <>
          <div className="inst-amount-row">
            <div className="inst-amount-col">
              <div className="inst-amount-head">
                <label htmlFor="inst-amount-input">
                  {amountMode === 'total' ? 'ยอดรวม (฿)' : 'ต่องวด (฿)'}
                </label>
                <div className="inst-mini-switch" role="group" aria-label="วิธีกำหนดยอดผ่อน">
                  <button
                    type="button"
                    aria-pressed={amountMode === 'total'}
                    onClick={() => setAmountMode('total')}
                  >
                    รวม
                  </button>
                  <button
                    type="button"
                    aria-pressed={amountMode === 'per_month'}
                    onClick={() => setAmountMode('per_month')}
                  >
                    งวด
                  </button>
                </div>
              </div>
              {amountMode === 'total' ? (
                <input
                  id="inst-amount-input"
                  className="input-base"
                  inputMode="decimal"
                  value={totalText}
                  onChange={(e) => setTotalText(e.target.value)}
                  placeholder="0.00"
                  required
                />
              ) : (
                <input
                  id="inst-amount-input"
                  className="input-base"
                  inputMode="decimal"
                  value={perMonthText}
                  onChange={(e) => setPerMonthText(e.target.value)}
                  placeholder="เช่น 12220"
                  required
                />
              )}
            </div>

            <label>จำนวนงวด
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
            </label>
          </div>

          <div className="preset-row ot-hour-presets" role="group" aria-label="เลือกจำนวนงวดด่วน">
            {monthPresets.map((m) => (
              <button
                type="button"
                key={m}
                className={`btn-chip ${monthsText === m ? 'active' : ''}`}
                aria-pressed={monthsText === m}
                onClick={() => setMonthsText(m)}
              >
                {m} งวด
              </button>
            ))}
          </div>

          <DatePickerField
            label="วันครบกำหนดงวดแรก"
            value={firstDue}
            onChange={setFirstDue}
            required
          />

          <details
            className="ot-extra"
            open={extraOpen}
            onToggle={(e) => setExtraOpen(e.currentTarget.open)}
          >
            <summary>
              <span className="ot-extra-title">ย้อนหลัง &amp; ปรับตาม MRR</span>
              <span className="ot-extra-pills">
                {parsedInitialPaid > 0 && <span className="ot-extra-pill">ย้อนหลัง {parsedInitialPaid}</span>}
                {isVariable && <span className="ot-extra-pill ot-meal">MRR</span>}
                {excludeFromBatch && <span className="ot-extra-pill muted">ยกเว้นจ่ายรวม</span>}
                {suggestedPaid > 0 && parsedInitialPaid === 0 && (
                  <span className="ot-extra-pill muted">ผ่านมา {suggestedPaid} งวด</span>
                )}
              </span>
            </summary>

            <div className="ot-extra-body">
              <label>ชำระไปแล้วก่อนหน้า (งวด · ย้อนหลัง)
                <input
                  className="input-base"
                  type="number"
                  min="0"
                  max={validMonths ? parsedMonths : INSTALLMENT_MAX_MONTHS}
                  step="1"
                  value={initialPaidText}
                  onChange={(e) => setInitialPaidText(e.target.value)}
                />
              </label>
              {suggestedPaid > 0 && (
                <button
                  type="button"
                  className="btn-chip"
                  onClick={() => setInitialPaidText(String(suggestedPaid))}
                >
                  คำนวณครบถึงก่อนวันนี้ ({suggestedPaid} งวด)
                </button>
              )}

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={isVariable}
                  onChange={(e) => selectInstallmentType(e.target.checked)}
                />
                <span>ค่างวดปรับตาม MRR / ดอกเบี้ยลอยตัว</span>
              </label>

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
                  <div className="ot-field-row">
                    <label>MRR (%)
                      <input
                        className="input-base"
                        inputMode="decimal"
                        value={mrrText}
                        onChange={(e) => setMrrText(e.target.value)}
                        placeholder="6.80"
                      />
                    </label>
                    <label>สูตรดอกเบี้ย
                      <input
                        className="input-base"
                        value={formulaText}
                        onChange={(e) => setFormulaText(e.target.value)}
                        placeholder="MRR - 1.50%"
                        maxLength={120}
                      />
                    </label>
                  </div>
                </div>
              )}

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={excludeFromBatch}
                  onChange={(e) => setExcludeFromBatch(e.target.checked)}
                />
                <span>ยกเว้นจากปุ่ม &quot;จ่ายทั้งหมด&quot; (ไม่ต้องติ๊กอัตโนมัติ)</span>
              </label>
            </div>
          </details>
        </>
      )}

      {invalid && <p className="error-banner" role="alert">{invalid}</p>}

      <div className="ot-form-footer">
        <div className="ot-form-footer-summary" aria-live="polite">
          {mode === 'recurring' ? (
            <>
              <strong>{parsedRecurringAmount !== null ? `฿${baht(parsedRecurringAmount)}` : '฿ —'}</strong>
              <small className="text-muted">
                {recurringFirstDuePreview ? `ต่อเดือน · เริ่ม ${recurringFirstDuePreview}` : 'กรอกยอดจ่ายต่อเดือน'}
              </small>
            </>
          ) : (
            <>
              <strong className={showRemainingPreview ? 'expense' : ''}>
                {preview
                  ? showRemainingPreview
                    ? `฿${baht(remainingPreviewAmount)}`
                    : amountMode === 'per_month'
                      ? `฿${baht(parsedTotal!)}`
                      : `฿${baht(preview.perMonth)}`
                  : '฿ —'}
              </strong>
              <small className="text-muted">
                {preview
                  ? showRemainingPreview
                    ? `คงเหลือ ${parsedMonths - parsedInitialPaid} งวด · งวดละ ฿${baht(preview.perMonth)}`
                    : amountMode === 'per_month'
                      ? `ยอดรวม ${parsedMonths} งวด`
                      : `ต่อเดือน · ${parsedMonths} งวด`
                  : 'กรอกยอดและจำนวนงวด'}
              </small>
            </>
          )}
        </div>
        <div className="ot-form-footer-actions">
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy
              ? 'กำลังบันทึก…'
              : mode === 'recurring'
                ? 'เพิ่มรายการประจำ'
                : 'สร้างแผนผ่อน'}
          </button>
        </div>
      </div>
    </form>
  )
}
