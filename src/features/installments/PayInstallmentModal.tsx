import { useEffect, useRef, useState, type FormEvent } from 'react'
import { todayBangkok } from '../../lib/date'
import { baht, parseAmount } from '../../lib/money'
import type { RecurringCycleItem } from '../../lib/recurring'
import type { BookOption, InstallmentPayment, InstallmentPlan } from '../../lib/types'
import { DatePickerField } from '../layout/DateTimeFields'

export type PayModalTarget =
  | { kind: 'installment'; plan: InstallmentPlan; payment: InstallmentPayment }
  | { kind: 'recurring'; item: RecurringCycleItem }

interface Props {
  target: PayModalTarget
  books: BookOption[]
  onClose: () => void
  onConfirm: (
    target: PayModalTarget,
    bookId: string,
    paidOn: string,
    customAmount?: number | null,
  ) => Promise<void>
}

export default function PayInstallmentModal({ target, books, onClose, onConfirm }: Props) {
  const defaultAmount =
    target.kind === 'installment' ? Number(target.payment.amount) : target.item.amount

  const [bookId, setBookId] = useState(books[0]?.id ?? '')
  const [paidOn, setPaidOn] = useState(todayBangkok)
  const [customAmountText, setCustomAmountText] = useState(() => String(defaultAmount))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const dialogRef = useRef<HTMLDivElement>(null)

  const title = target.kind === 'installment' ? target.plan.title : target.item.plan.title
  const parsedCustom = target.kind === 'recurring' ? parseAmount(customAmountText) : defaultAmount
  const displayAmount = parsedCustom ?? defaultAmount
  const subtitle =
    target.kind === 'installment'
      ? `${target.plan.title} · งวดที่ ${target.payment.seq}/${target.plan.months} (ครบกำหนด ${target.payment.due_date})`
      : `${target.item.plan.title} · รอบเดือน ${target.item.cycleMonth} (ครบกำหนด ${target.item.dueDate})`
  const notePreview =
    target.kind === 'installment'
      ? `${target.plan.title} งวด ${target.payment.seq}/${target.plan.months}`
      : `${target.item.plan.title} (${target.item.cycleMonth})`

  useEffect(() => {
    dialogRef.current?.focus()
  }, [])

  useEffect(() => {
    if (!bookId && books[0]) setBookId(books[0].id)
  }, [books, bookId])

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
    if (!bookId) return setErr('ไม่พบสมุดบัญชีที่แก้ไขได้สำหรับลงรายจ่าย')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn)) return setErr('กรุณาเลือกวันที่จ่าย')
    if (target.kind === 'recurring' && parsedCustom === null) {
      return setErr('ยอดจ่ายต้องมากกว่า 0 และมีทศนิยมไม่เกิน 2 ตำแหน่ง')
    }

    setErr('')
    setBusy(true)
    try {
      await onConfirm(
        target,
        bookId,
        paidOn,
        target.kind === 'recurring' ? parsedCustom : null,
      )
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
        aria-labelledby="pay-modal-title"
      >
        <div className="form-title">
          <div>
            <h2 id="pay-modal-title">{target.kind === 'recurring' ? `จ่ายบิล/รอบประจำ: ${title}` : 'จ่ายงวดผ่อนชำระ'}</h2>
            <small className="text-muted">{subtitle}</small>
          </div>
          <span className="badge expense">฿{baht(displayAmount)}</span>
        </div>

        <form onSubmit={submit} className="form">
          {target.kind === 'recurring' && (
            <label>ยอดจ่ายรอบนี้ (บาท · แก้ตามบิลจริงได้)
              <input
                className="input-base"
                inputMode="decimal"
                value={customAmountText}
                disabled={busy}
                onChange={(e) => setCustomAmountText(e.target.value)}
                required
              />
            </label>
          )}

          <label>สมุดบัญชีที่จะบันทึกเป็นรายจ่าย
            <select
              className="select-base"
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
            disabled={busy}
            required
          />

          <p className="info-hint">
            ระบบจะสร้างรายจ่าย "{notePreview}" ยอด ฿{baht(displayAmount)} ลงในสมุดที่เลือกโดยอัตโนมัติ (หากต้องการยกเลิกทีหลัง ให้ลบรายจ่ายนั้นในหน้ารายรับจ่าย)
          </p>

          {err && <p className="error-banner" role="alert">{err}</p>}

          <div className="row">
            <button
              type="submit"
              className="btn-primary full"
              disabled={busy || !bookId}
            >
              {busy ? 'กำลังบันทึก…' : `ยืนยันจ่าย ฿${baht(displayAmount)}`}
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
