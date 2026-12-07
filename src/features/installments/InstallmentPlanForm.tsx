import { useState, type FormEvent } from 'react'
import { todayBangkok } from '../../lib/date'
import {
  INSTALLMENT_MAX_MONTHS,
  countInitialPaidMonthsBefore,
  previewInstallmentSchedule,
} from '../../lib/installments'
import { baht, parseAmount } from '../../lib/money'
import { DatePickerField } from '../layout/DateTimeFields'

interface Props {
  onCreate: (input: {
    title: string
    total_amount: number
    months: number
    first_due: string
    initial_paid_months: number
  }) => Promise<boolean>
}

type AmountMode = 'total' | 'per_month'
const MONTH_PRESETS = ['3', '6', '10', '12', '24', '36', '48', '60', '72', '84'] as const

export default function InstallmentPlanForm({ onCreate }: Props) {
  const [title, setTitle] = useState('')
  const [amountMode, setAmountMode] = useState<AmountMode>('total')
  const [totalText, setTotalText] = useState('')
  const [perMonthText, setPerMonthText] = useState('')
  const [monthsText, setMonthsText] = useState('12')
  const [firstDue, setFirstDue] = useState(todayBangkok)
  const [initialPaidText, setInitialPaidText] = useState('0')
  const [invalid, setInvalid] = useState('')
  const [busy, setBusy] = useState(false)

  const today = todayBangkok()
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

  async function submit(e: FormEvent) {
    e.preventDefault()
    const cleanTitle = title.trim()
    if (!cleanTitle) return setInvalid('กรุณากรอกชื่อรายการผ่อนชำระ')
    if (parsedTotal === null) {
      return setInvalid(
        amountMode === 'total'
          ? 'ยอดรวมต้องมากกว่า 0 และมีทศนิยมไม่เกิน 2 ตำแหน่ง'
          : 'ค่างวดต่อเดือนต้องมากกว่า 0 และมีทศนิยมไม่เกิน 2 ตำแหน่ง',
      )
    }
    if (!validMonths) return setInvalid(`จำนวนงวดต้องเป็นจำนวนเต็ม 1 ถึง ${INSTALLMENT_MAX_MONTHS} เดือน`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(firstDue)) return setInvalid('กรุณาเลือกวันครบกำหนดงวดแรก')
    if (!validInitialPaid) {
      return setInvalid(`จำนวนงวดที่ชำระแล้วย้อนหลังต้องอยู่ระหว่าง 0 ถึง ${parsedMonths} งวด`)
    }
    if (!preview) {
      return setInvalid('ยอดรวมน้อยกว่าขั้นต่ำ 0.01 บาทต่องวด')
    }

    setInvalid('')
    setBusy(true)
    const ok = await onCreate({
      title: cleanTitle,
      total_amount: parsedTotal,
      months: parsedMonths,
      first_due: firstDue,
      initial_paid_months: parsedInitialPaid,
    })
    setBusy(false)
    if (ok) {
      setTitle('')
      setTotalText('')
      setPerMonthText('')
      setMonthsText('12')
      setInitialPaidText('0')
    }
  }

  const paidBeforeAmount =
    preview && validInitialPaid && parsedInitialPaid > 0
      ? parsedInitialPaid === parsedMonths
        ? parsedTotal!
        : Math.round(preview.perMonth * parsedInitialPaid * 100) / 100
      : 0
  const remainingPreviewAmount =
    parsedTotal !== null ? Math.round((parsedTotal - paidBeforeAmount) * 100) / 100 : 0

  return (
    <form onSubmit={submit} className="card form">
      <div className="form-title">
        <h2>เพิ่มแผนผ่อนชำระ</h2>
      </div>

      <label>ชื่อรายการ
        <input
          className="input-base"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="เช่น ค่างวดรถ, มือถือ, ประกันรถ…"
          maxLength={120}
          required
        />
      </label>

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
          {MONTH_PRESETS.map((m) => (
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
            {parsedInitialPaid > 0 && preview
              ? `คงเหลือ (${parsedMonths - parsedInitialPaid} งวด)`
              : preview?.hasRemainderAdjustment
                ? 'งวดสุดท้าย (ปรับเศษสตางค์)'
                : 'จำนวนงวดทั้งหมด'}
          </small>
          <strong className={parsedInitialPaid > 0 ? 'expense' : preview?.hasRemainderAdjustment ? 'income' : ''}>
            {preview
              ? parsedInitialPaid > 0
                ? `฿${baht(remainingPreviewAmount)}`
                : preview.hasRemainderAdjustment
                  ? `฿${baht(preview.lastMonth)}`
                  : `${parsedMonths} งวด`
              : '—'}
          </strong>
        </div>
      </div>

      {invalid && <p className="error-banner" role="alert">{invalid}</p>}

      <button className="btn-primary full" disabled={busy}>
        {busy ? 'กำลังสร้างแผน…' : 'สร้างแผนผ่อนชำระ'}
      </button>
    </form>
  )
}
