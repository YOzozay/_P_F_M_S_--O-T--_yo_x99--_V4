import { useEffect, useState, type FormEvent } from 'react'
import { todayBangkok } from '../../lib/date'
import { baht } from '../../lib/money'
import type { BookOption, InstallmentPayment, InstallmentPlan } from '../../lib/types'
import { DatePickerField } from '../layout/DateTimeFields'

interface Props {
  plan: InstallmentPlan
  payment: InstallmentPayment
  books: BookOption[]
  onClose: () => void
  onConfirm: (paymentId: string, bookId: string, paidOn: string) => Promise<void>
}

export default function PayInstallmentModal({ plan, payment, books, onClose, onConfirm }: Props) {
  const [bookId, setBookId] = useState(books[0]?.id ?? '')
  const [paidOn, setPaidOn] = useState(todayBangkok)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    if (!bookId && books[0]) setBookId(books[0].id)
  }, [books, bookId])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!bookId) return setErr('ไม่พบสมุดบัญชีที่แก้ไขได้สำหรับลงรายจ่าย')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn)) return setErr('กรุณาเลือกวันที่จ่าย')

    setErr('')
    setBusy(true)
    try {
      await onConfirm(payment.id, bookId, paidOn)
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
        className="card modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pay-modal-title"
      >
        <div className="form-title">
          <div>
            <h2 id="pay-modal-title">จ่ายงวดผ่อนชำระ</h2>
            <small className="text-muted">
              {plan.title} · งวดที่ {payment.seq}/{plan.months} (ครบกำหนด {payment.due_date})
            </small>
          </div>
          <span className="badge expense">฿{baht(Number(payment.amount))}</span>
        </div>

        <form onSubmit={submit} className="form">
          <label>สมุดบัญชีที่จะบันทึกเป็นรายจ่าย
            <select
              className="input-base"
              value={bookId}
              onChange={(e) => setBookId(e.target.value)}
              disabled={busy || books.length === 0}
              required
            >
              {books.length === 0 ? (
                <option value="">ไม่มีสมุดบัญชี</option>
              ) : (
                books.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}{b.role === 'editor' ? ' (แก้ไขได้)' : ''}
                  </option>
                ))
              )}
            </select>
          </label>

          <DatePickerField
            label="วันที่จ่ายจริง"
            value={paidOn}
            onChange={setPaidOn}
            required
          />

          <p className="info-hint">
            ระบบจะสร้างรายจ่าย "{plan.title} งวด {payment.seq}/{plan.months}" ลงในสมุดที่เลือกโดยอัตโนมัติ (หากต้องการยกเลิกทีหลัง ให้ลบรายจ่ายนั้นในหน้ารายรับจ่าย)
          </p>

          {err && <p className="error-banner" role="alert">{err}</p>}

          <div className="row">
            <button
              type="submit"
              className="btn-primary full"
              disabled={busy || !bookId}
            >
              {busy ? 'กำลังบันทึก…' : `ยืนยันจ่าย ฿${baht(Number(payment.amount))}`}
            </button>
            <button
              type="button"
              className="btn-outline"
              disabled={busy}
              onClick={onClose}
            >
              ยกเลิก
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
