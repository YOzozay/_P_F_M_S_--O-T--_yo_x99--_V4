import { useState, type FormEvent } from 'react'
import { todayBangkok } from '../../lib/date'
import { INSTALLMENT_MAX_MONTHS, previewInstallmentSchedule } from '../../lib/installments'
import { baht, parseAmount } from '../../lib/money'
import { DatePickerField } from '../layout/DateTimeFields'

interface Props {
  onCreate: (input: {
    title: string
    total_amount: number
    months: number
    first_due: string
  }) => Promise<boolean>
}

const MONTH_PRESETS = ['3', '6', '10', '12', '24', '36'] as const

export default function InstallmentPlanForm({ onCreate }: Props) {
  const [title, setTitle] = useState('')
  const [totalText, setTotalText] = useState('')
  const [monthsText, setMonthsText] = useState('12')
  const [firstDue, setFirstDue] = useState(todayBangkok)
  const [invalid, setInvalid] = useState('')
  const [busy, setBusy] = useState(false)

  const parsedTotal = parseAmount(totalText)
  const parsedMonths = Number(monthsText)
  const validMonths =
    Number.isInteger(parsedMonths) && parsedMonths >= 1 && parsedMonths <= INSTALLMENT_MAX_MONTHS
  const preview =
    parsedTotal !== null && validMonths ? previewInstallmentSchedule(parsedTotal, parsedMonths) : null

  async function submit(e: FormEvent) {
    e.preventDefault()
    const cleanTitle = title.trim()
    if (!cleanTitle) return setInvalid('กรุณากรอกชื่อรายการผ่อนชำระ')
    if (parsedTotal === null) return setInvalid('ยอดรวมต้องมากกว่า 0 และมีทศนิยมไม่เกิน 2 ตำแหน่ง')
    if (!validMonths) return setInvalid(`จำนวนงวดต้องเป็นจำนวนเต็ม 1 ถึง ${INSTALLMENT_MAX_MONTHS} เดือน`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(firstDue)) return setInvalid('กรุณาเลือกวันครบกำหนดงวดแรก')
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
    })
    setBusy(false)
    if (ok) {
      setTitle('')
      setTotalText('')
      setMonthsText('12')
    }
  }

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
          placeholder="เช่น มือถือ, ประกันรถ, แอร์…"
          maxLength={120}
          required
        />
      </label>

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

      <div className="ot-preview-box">
        <div>
          <small className="text-muted">ค่างวดต่อเดือน</small>
          <strong>{preview ? `฿${baht(preview.perMonth)}` : '—'}</strong>
        </div>
        <div>
          <small className="text-muted">
            {preview?.hasRemainderAdjustment ? 'งวดสุดท้าย (ปรับเศษสตางค์)' : 'จำนวนงวดทั้งหมด'}
          </small>
          <strong className={preview?.hasRemainderAdjustment ? 'income' : ''}>
            {preview
              ? preview.hasRemainderAdjustment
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
