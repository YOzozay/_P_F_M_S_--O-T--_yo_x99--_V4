import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  countUnpaidInRange,
  parseInterestRate,
  parseNonNegativeAmount,
  type PlanSummary,
} from '../../lib/installments'
import { baht, parseAmount } from '../../lib/money'

interface Props {
  summary: PlanSummary
  onClose: () => void
  onSave: (input: {
    planId: string
    fromSeq: number | null
    toSeq: number | null
    newAmount: number | null
    isVariable: boolean
    principalRemaining: number | null
    mrrRate: number | null
    rateFormula: string | null
  }) => Promise<void>
}

export default function AdjustInstallmentModal({ summary, onClose, onSave }: Props) {
  const { plan, payments, nextDue } = summary
  const hasUnpaid = nextDue !== null
  const defaultFrom = nextDue?.seq ?? 1
  const defaultTo = plan.months

  const [isVariable, setIsVariable] = useState(Boolean(plan.is_variable))
  const [changeAmount, setChangeAmount] = useState(hasUnpaid)
  const [fromText, setFromText] = useState(String(defaultFrom))
  const [toText, setToText] = useState(String(defaultTo))
  const [newAmountText, setNewAmountText] = useState(
    nextDue ? String(Number(nextDue.amount)) : '',
  )
  const [principalText, setPrincipalText] = useState(
    plan.principal_remaining != null ? String(Number(plan.principal_remaining)) : '',
  )
  const [mrrText, setMrrText] = useState(
    plan.mrr_rate != null ? String(Number(plan.mrr_rate)) : '',
  )
  const [formulaText, setFormulaText] = useState(plan.rate_formula ?? '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const dialogRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    dialogRef.current?.focus()
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  const fromSeq = Number(fromText)
  const toSeq = Number(toText)
  const validRange =
    Number.isInteger(fromSeq) &&
    Number.isInteger(toSeq) &&
    fromSeq >= 1 &&
    toSeq >= fromSeq &&
    toSeq <= plan.months

  const fromDueDate = validRange ? payments.find((p) => p.seq === fromSeq)?.due_date : undefined
  const toDueDate = validRange ? payments.find((p) => p.seq === toSeq)?.due_date : undefined
  const affectedCount = validRange ? countUnpaidInRange(payments, fromSeq, toSeq) : 0

  async function submit(e: FormEvent) {
    e.preventDefault()

    const parsedPrincipal =
      principalText.trim() !== '' ? parseNonNegativeAmount(principalText) : null
    if (principalText.trim() !== '' && parsedPrincipal === null) {
      return setErr('เงินต้นคงเหลือต้องเป็น 0 หรือมากกว่า และมีทศนิยมไม่เกิน 2 ตำแหน่ง')
    }

    const parsedMrr = mrrText.trim() !== '' ? parseInterestRate(mrrText) : null
    if (mrrText.trim() !== '' && parsedMrr === null) {
      return setErr('อัตราดอกเบี้ย MRR ต้องอยู่ระหว่าง 0 ถึง 100 (ทศนิยมไม่เกิน 3 ตำแหน่ง)')
    }

    let nextAmount: number | null = null
    if (changeAmount) {
      const parsedAmount = parseAmount(newAmountText)
      if (parsedAmount === null) {
        return setErr('ค่างวดใหม่ต้องมากกว่า 0 และมีทศนิยมไม่เกิน 2 ตำแหน่ง')
      }
      if (!validRange) {
        return setErr(`ช่วงงวดต้องอยู่ระหว่าง 1 ถึง ${plan.months} (ตั้งแต่งวด <= ถึงงวด)`)
      }
      if (affectedCount === 0) {
        return setErr('ไม่มีงวดที่รอชำระในช่วงงวดที่เลือก (งวดที่จ่ายแล้วจะไม่ถูกแก้ไข)')
      }
      nextAmount = parsedAmount
    }

    setErr('')
    setBusy(true)
    try {
      await onSave({
        planId: plan.id,
        fromSeq: changeAmount ? fromSeq : null,
        toSeq: changeAmount ? toSeq : null,
        newAmount: nextAmount,
        isVariable: isVariable || changeAmount,
        principalRemaining: parsedPrincipal,
        mrrRate: parsedMrr,
        rateFormula: formulaText.trim() || null,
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
        aria-labelledby="adjust-modal-title"
      >
        <div className="form-title">
          <div>
            <h2 id="adjust-modal-title">ปรับค่างวด / ข้อมูล MRR</h2>
            <small className="text-muted">
              {plan.title} · {plan.months} งวด
            </small>
          </div>
          {nextDue && <span className="badge">งวดถัดไป ฿{baht(Number(nextDue.amount))}</span>}
        </div>

        <form onSubmit={submit} className="form">
          <div className="holiday-allowance-box">
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={isVariable}
                disabled={busy}
                onChange={(e) => setIsVariable(e.target.checked)}
              />
              <span>ระบุเป็นแผนปรับตาม MRR / ดอกเบี้ยลอยตัว</span>
            </label>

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

          {hasUnpaid && (
            <>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={changeAmount}
                  disabled={busy}
                  onChange={(e) => setChangeAmount(e.target.checked)}
                />
                <span>ปรับค่างวดต่อเดือนของงวดที่ยังไม่จ่าย</span>
              </label>

              {changeAmount && (
                <>
                  <label>ค่างวดใหม่ต่อเดือน (บาท)
                    <input
                      className="input-base"
                      inputMode="decimal"
                      value={newAmountText}
                      disabled={busy}
                      onChange={(e) => setNewAmountText(e.target.value)}
                      placeholder="เช่น 16500"
                      required
                    />
                  </label>

                  <div className="form-row-2">
                    <label>ตั้งแต่งวดที่
                      <input
                        className="input-base"
                        type="number"
                        min="1"
                        max={plan.months}
                        step="1"
                        value={fromText}
                        disabled={busy}
                        onChange={(e) => setFromText(e.target.value)}
                        required
                      />
                    </label>
                    <label>ถึงงวดที่
                      <input
                        className="input-base"
                        type="number"
                        min="1"
                        max={plan.months}
                        step="1"
                        value={toText}
                        disabled={busy}
                        onChange={(e) => setToText(e.target.value)}
                        required
                      />
                    </label>
                  </div>

                  <p className="info-hint">
                    {validRange
                      ? `ช่วงงวด ${fromSeq} (${fromDueDate ?? ''}) ถึง ${toSeq} (${toDueDate ?? ''}) จะอัปเดตเฉพาะงวดที่รอชำระ ${affectedCount} งวด (งวดที่จ่ายไปแล้วจะคงเดิม)`
                      : `กรอกช่วงงวดระหว่าง 1 ถึง ${plan.months}`}
                  </p>
                </>
              )}
            </>
          )}

          {err && <p className="error-banner" role="alert">{err}</p>}

          <div className="row">
            <button type="submit" className="btn-primary full" disabled={busy}>
              {busy ? 'กำลังบันทึก…' : 'บันทึกการปรับแผน'}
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
