import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  PAYMENT_CHANNEL_MAX_LEN,
  normalizePaymentChannel,
  parseInterestRate,
  parseNonNegativeAmount,
} from '../../lib/installments'
import { parseAmount } from '../../lib/money'
import type { RecurringObligation } from '../../lib/types'
import { MonthPickerField } from '../layout/DateTimeFields'

interface Props {
  plan: RecurringObligation
  channelSuggestions: string[]
  onClose: () => void
  onSave: (
    id: string,
    patch: {
      title: string
      monthly_amount: number
      due_day: number
      start_month: string
      principal_remaining: number | null
      mrr_rate: number | null
      rate_formula: string | null
      payment_channel: string | null
      is_active: boolean
    },
  ) => Promise<void>
}

export default function EditRecurringModal({ plan, channelSuggestions, onClose, onSave }: Props) {
  const [title, setTitle] = useState(plan.title)
  const [paymentChannel, setPaymentChannel] = useState(plan.payment_channel ?? '')
  const [amountText, setAmountText] = useState(String(Number(plan.monthly_amount)))
  const [dueDayText, setDueDayText] = useState(String(plan.due_day))
  const [startMonth, setStartMonth] = useState(plan.start_month)
  const [principalText, setPrincipalText] = useState(
    plan.principal_remaining != null ? String(Number(plan.principal_remaining)) : '',
  )
  const [mrrText, setMrrText] = useState(
    plan.mrr_rate != null ? String(Number(plan.mrr_rate)) : '',
  )
  const [formulaText, setFormulaText] = useState(plan.rate_formula ?? '')
  const [isActive, setIsActive] = useState(plan.is_active)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const dialogRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    dialogRef.current?.focus()
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || busy) return
      const el = e.target instanceof Element ? e.target : null
      const active = document.activeElement instanceof Element ? document.activeElement : null
      if (el?.closest('.mantine-Popover-dropdown') || active?.closest('.mantine-Popover-dropdown')) {
        return
      }
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  async function submit(e: FormEvent) {
    e.preventDefault()
    const cleanTitle = title.trim()
    if (!cleanTitle) return setErr('กรุณากรอกชื่อรายการ')

    const parsedAmount = parseAmount(amountText)
    if (parsedAmount === null) {
      return setErr('ยอดจ่ายต่อเดือนต้องมากกว่า 0 และมีทศนิยมไม่เกิน 2 ตำแหน่ง')
    }

    const parsedDay = Number(dueDayText)
    if (!Number.isInteger(parsedDay) || parsedDay < 1 || parsedDay > 31) {
      return setErr('วันที่ครบกำหนดต้องเป็นจำนวนเต็ม 1 ถึง 31')
    }

    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(startMonth)) {
      return setErr('กรุณาเลือกเดือนที่เริ่มนับ')
    }

    const parsedPrincipal =
      principalText.trim() !== '' ? parseNonNegativeAmount(principalText) : null
    if (principalText.trim() !== '' && parsedPrincipal === null) {
      return setErr('เงินต้นคงเหลือต้องเป็น 0 หรือมากกว่า และมีทศนิยมไม่เกิน 2 ตำแหน่ง')
    }

    const parsedMrr = mrrText.trim() !== '' ? parseInterestRate(mrrText) : null
    if (mrrText.trim() !== '' && parsedMrr === null) {
      return setErr('อัตราดอกเบี้ย MRR ต้องอยู่ระหว่าง 0 ถึง 100 (ทศนิยมไม่เกิน 3 ตำแหน่ง)')
    }

    setErr('')
    setBusy(true)
    try {
      await onSave(plan.id, {
        title: cleanTitle,
        monthly_amount: parsedAmount,
        due_day: parsedDay,
        start_month: startMonth,
        principal_remaining: parsedPrincipal,
        mrr_rate: parsedMrr,
        rate_formula: formulaText.trim() || null,
        payment_channel: normalizePaymentChannel(paymentChannel),
        is_active: isActive,
      })
    } catch (error) {
      setErr(error instanceof Error ? error.message : String(error))
      setBusy(false)
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose()
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="card modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-recurring-title"
      >
        <div className="form-title">
          <div>
            <h2 id="edit-recurring-title">แก้ไขรายการจ่ายประจำ / MRR</h2>
            <small className="text-muted">อัปเดตยอดต่อเดือน, MRR หรือพัก/ปิดรายการได้ทุกเมื่อ</small>
          </div>
          <span className="badge">ไม่มีกำหนดจบ</span>
        </div>

        <form onSubmit={submit} className="form">
          <label>ชื่อรายการ
            <input
              className="input-base"
              value={title}
              disabled={busy}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={120}
              required
            />
          </label>

          <div className="inst-channel-field">
            <label>ประเภท / บัตรที่ใช้จ่าย (ไม่บังคับ)
              <input
                className="input-base"
                value={paymentChannel}
                disabled={busy}
                onChange={(e) => setPaymentChannel(e.target.value)}
                placeholder="เช่น บัตร 1, บัตร 2, หักบัญชี…"
                maxLength={PAYMENT_CHANNEL_MAX_LEN}
              />
            </label>
            <div className="preset-row">
              {channelSuggestions.slice(0, 6).map((ch) => {
                const active = normalizePaymentChannel(paymentChannel) === ch
                return (
                  <button
                    key={ch}
                    type="button"
                    className={`btn-chip ${active ? 'active' : ''}`}
                    disabled={busy}
                    aria-pressed={active}
                    onClick={() => setPaymentChannel(active ? '' : ch)}
                  >
                    {ch}
                  </button>
                )
              })}
            </div>
          </div>

          <label>ยอดจ่ายต่อเดือนปัจจุบัน (บาท)
            <input
              className="input-base"
              inputMode="decimal"
              value={amountText}
              disabled={busy}
              onChange={(e) => setAmountText(e.target.value)}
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
                disabled={busy}
                onChange={(e) => setDueDayText(e.target.value)}
                required
              />
            </label>
            <MonthPickerField
              label="เริ่มนับตั้งแต่เดือน"
              value={startMonth}
              onChange={setStartMonth}
              disabled={busy}
            />
          </div>

          <div className="holiday-allowance-box">
            <label>เงินต้นคงเหลือล่าสุด (บาท · เว้นว่างหากไม่ระบุ)
              <input
                className="input-base"
                inputMode="decimal"
                value={principalText}
                disabled={busy}
                onChange={(e) => setPrincipalText(e.target.value)}
                placeholder="เช่น 2840000"
              />
            </label>

            <div className="form-row-2">
              <label>MRR ปัจจุบัน (%)
                <input
                  className="input-base"
                  inputMode="decimal"
                  value={mrrText}
                  disabled={busy}
                  onChange={(e) => setMrrText(e.target.value)}
                  placeholder="เช่น 7.05"
                />
              </label>
              <label>สูตรดอกเบี้ย
                <input
                  className="input-base"
                  value={formulaText}
                  disabled={busy}
                  onChange={(e) => setFormulaText(e.target.value)}
                  placeholder="เช่น MRR - 1.50%"
                  maxLength={120}
                />
              </label>
            </div>
          </div>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={isActive}
              disabled={busy}
              onChange={(e) => setIsActive(e.target.checked)}
            />
            <span>เปิดใช้งานอยู่ (แสดงแจ้งเตือนและคำนวณในงบรายเดือน)</span>
          </label>

          <p className="info-hint">
            การปรับยอดต่อเดือนจะมีผลเฉพาะเดือนที่ยังไม่จ่าย เดือนในอดีตที่ชำระแล้วจะคงยอดเดิมไว้เสมอ
          </p>

          {err && <p className="error-banner" role="alert">{err}</p>}

          <div className="row">
            <button type="submit" className="btn-primary full" disabled={busy}>
              {busy ? 'กำลังบันทึก…' : 'บันทึกการเปลี่ยนแปลง'}
            </button>
            <button type="button" className="btn-outline" disabled={busy} onClick={onClose}>
              ยกเลิก
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
