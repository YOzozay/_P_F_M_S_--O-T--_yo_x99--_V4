import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Check, CheckCheck, CreditCard, Pencil } from 'lucide-react'
import { todayBangkok } from '../../lib/date'
import {
  collectBatchPayCandidates,
  matchesChannelFilter,
  summarizeBatchSelection,
  type BatchPayCandidate,
  type BatchPayRecurringInput,
  type BatchPayScope,
  type PlanSummary,
} from '../../lib/installments'
import { baht, parseAmount } from '../../lib/money'
import type { BookOption } from '../../lib/types'
import { DatePickerField } from '../layout/DateTimeFields'
import type { BatchPayItemPayload } from './api'

interface ExclusionChange {
  kind: 'installment' | 'recurring'
  planId: string
  excluded: boolean
}

interface Props {
  planSummaries: PlanSummary[]
  recurringSummaries: BatchPayRecurringInput[]
  books: BookOption[]
  todayYmd: string
  initialChannelFilter: string
  channelFilterLabel: string | null
  onClose: () => void
  onConfirm: (input: {
    items: BatchPayItemPayload[]
    bookId: string
    paidOn: string
    exclusionChanges: ExclusionChange[]
  }) => Promise<void>
}

function defaultSelectionFor(candidates: BatchPayCandidate[]): Set<string> {
  return new Set(candidates.filter((c) => !c.excludedByDefault).map((c) => c.key))
}

function computeExclusionChanges(
  candidates: BatchPayCandidate[],
  selectedKeys: ReadonlySet<string>,
): ExclusionChange[] {
  const byPlan = new Map<
    string,
    { kind: 'installment' | 'recurring'; planId: string; savedExcluded: boolean; checked: number; total: number }
  >()
  for (const c of candidates) {
    const k = `${c.kind}:${c.planId}`
    let entry = byPlan.get(k)
    if (!entry) {
      entry = { kind: c.kind, planId: c.planId, savedExcluded: c.excludedByDefault, checked: 0, total: 0 }
      byPlan.set(k, entry)
    }
    entry.total++
    if (selectedKeys.has(c.key)) entry.checked++
  }

  const changes: ExclusionChange[] = []
  for (const entry of byPlan.values()) {
    // หากแผนเดียวมีหลายงวดค้างแล้วติ๊กแค่บางงวด จะยังไม่เปลี่ยนค่าเริ่มต้นของแผนนั้น
    if (entry.checked > 0 && entry.checked < entry.total) continue
    const nextExcluded = entry.checked === 0
    if (nextExcluded !== entry.savedExcluded) {
      changes.push({ kind: entry.kind, planId: entry.planId, excluded: nextExcluded })
    }
  }
  return changes
}

export default function BatchPayModal({
  planSummaries,
  recurringSummaries,
  books,
  todayYmd,
  initialChannelFilter,
  channelFilterLabel,
  onClose,
  onConfirm,
}: Props) {
  const [scope, setScope] = useState<BatchPayScope>('current_month')
  const [useChannelFilter, setUseChannelFilter] = useState(initialChannelFilter !== 'all')
  const [bookId, setBookId] = useState(books[0]?.id ?? '')
  const [paidOn, setPaidOn] = useState(todayBangkok)
  const [amountOverrides, setAmountOverrides] = useState<Record<string, number>>({})
  const [editingKey, setEditingKey] = useState<string | null>(null)
  const [editingText, setEditingText] = useState('')
  const [rememberDefaults, setRememberDefaults] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const dialogRef = useRef<HTMLDivElement>(null)

  const activeFilter = useChannelFilter ? initialChannelFilter : 'all'

  const scopedPlans = useMemo(
    () => planSummaries.filter((s) => matchesChannelFilter(s.plan.payment_channel, activeFilter)),
    [planSummaries, activeFilter],
  )
  const scopedRecurring = useMemo(
    () => recurringSummaries.filter((r) => matchesChannelFilter(r.plan.payment_channel, activeFilter)),
    [recurringSummaries, activeFilter],
  )

  const monthCandidates = useMemo(
    () => collectBatchPayCandidates(scopedPlans, scopedRecurring, todayYmd, 'current_month'),
    [scopedPlans, scopedRecurring, todayYmd],
  )
  const nextEachCandidates = useMemo(
    () => collectBatchPayCandidates(scopedPlans, scopedRecurring, todayYmd, 'next_each'),
    [scopedPlans, scopedRecurring, todayYmd],
  )
  const candidates = scope === 'current_month' ? monthCandidates : nextEachCandidates

  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => defaultSelectionFor(monthCandidates))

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
      if (editingKey) {
        setEditingKey(null)
        setErr('')
      } else {
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, editingKey, onClose])

  function applyScope(nextScope: BatchPayScope, nextUseFilter = useChannelFilter) {
    const f = nextUseFilter ? initialChannelFilter : 'all'
    const p = planSummaries.filter((s) => matchesChannelFilter(s.plan.payment_channel, f))
    const r = recurringSummaries.filter((item) => matchesChannelFilter(item.plan.payment_channel, f))
    const list = collectBatchPayCandidates(p, r, todayYmd, nextScope)
    setScope(nextScope)
    setUseChannelFilter(nextUseFilter)
    setSelectedKeys(defaultSelectionFor(list))
    setAmountOverrides({})
    setEditingKey(null)
    setRememberDefaults(false)
    setErr('')
  }

  function toggleItem(key: string) {
    setSelectedKeys((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
    if (editingKey === key) setEditingKey(null)
    if (err) setErr('')
  }

  function startEditAmount(item: BatchPayCandidate) {
    const current = amountOverrides[item.key] ?? item.amount
    setEditingKey(item.key)
    setEditingText(String(current))
    setErr('')
  }

  function commitEditAmount(item: BatchPayCandidate): boolean {
    const parsed = parseAmount(editingText)
    if (parsed === null) {
      setErr(`ยอดจ่ายของ "${item.title}" ต้องมากกว่า 0 และมีทศนิยมไม่เกิน 2 ตำแหน่ง`)
      return false
    }
    setAmountOverrides((prev) => {
      const next = { ...prev }
      if (parsed === item.amount) delete next[item.key]
      else next[item.key] = parsed
      return next
    })
    setEditingKey(null)
    setErr('')
    return true
  }

  const selection = useMemo(
    () => summarizeBatchSelection(candidates, selectedKeys, amountOverrides),
    [candidates, selectedKeys, amountOverrides],
  )
  const exclusionChanges = useMemo(
    () => computeExclusionChanges(candidates, selectedKeys),
    [candidates, selectedKeys],
  )

  const currentMonthLabel = todayYmd.slice(0, 7)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (editingKey) {
      const target = candidates.find((c) => c.key === editingKey)
      if (target && !commitEditAmount(target)) return
    }
    if (!bookId) return setErr('ไม่พบสมุดบัญชีที่แก้ไขได้สำหรับลงรายจ่าย')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn)) return setErr('กรุณาเลือกวันที่จ่าย')

    const chosen = candidates.filter((c) => selectedKeys.has(c.key))
    if (chosen.length === 0) return setErr('กรุณาเลือกอย่างน้อย 1 รายการที่ต้องการจ่าย')

    const items: BatchPayItemPayload[] = chosen.map((c) => {
      if (c.kind === 'installment') {
        return { kind: 'installment', payment_id: c.paymentId }
      }
      const override = editingKey === c.key ? parseAmount(editingText) : amountOverrides[c.key]
      return {
        kind: 'recurring',
        recurring_id: c.planId,
        cycle_month: c.cycleMonth,
        amount: typeof override === 'number' ? override : null,
      }
    })

    setErr('')
    setBusy(true)
    try {
      await onConfirm({
        items,
        bookId,
        paidOn,
        exclusionChanges: rememberDefaults ? exclusionChanges : [],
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
        className="card modal-card batch-pay-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="batch-pay-title"
      >
        <div className="channel-modal-head">
          <div className="channel-modal-head-text">
            <h2 id="batch-pay-title">จ่ายรายการทั้งหมด</h2>
            <small className="text-muted">
              ติ๊กเลือกแล้วกดยืนยันครั้งเดียว — แยกรายจ่ายลงสมุดทีละรายการ
            </small>
          </div>
          <span className="badge expense nowrap batch-total-badge">฿{baht(selection.totalAmount)}</span>
        </div>

        <form onSubmit={submit} className="form">
          {useChannelFilter && channelFilterLabel && (
            <div className="batch-filter-banner">
              <span className="batch-filter-banner-text">
                <CreditCard size={13} strokeWidth={2} aria-hidden="true" />
                แสดงเฉพาะ: <strong>{channelFilterLabel}</strong>
              </span>
              <button
                type="button"
                className="btn-link btn-sm nowrap"
                disabled={busy}
                onClick={() => applyScope(scope, false)}
              >
                ดูทุกรายการ
              </button>
            </div>
          )}

          <div className="preset-row" role="group" aria-label="ช่วงรอบบิลที่ต้องการจ่าย">
            <button
              type="button"
              className={`btn-chip ${scope === 'current_month' ? 'active' : ''}`}
              aria-pressed={scope === 'current_month'}
              disabled={busy}
              onClick={() => applyScope('current_month')}
            >
              รอบ {currentMonthLabel} &amp; ค้าง ({monthCandidates.length})
            </button>
            <button
              type="button"
              className={`btn-chip ${scope === 'next_each' ? 'active' : ''}`}
              aria-pressed={scope === 'next_each'}
              disabled={busy}
              onClick={() => applyScope('next_each')}
            >
              งวดถัดไปทุกรายการ ({nextEachCandidates.length})
            </button>
          </div>

          {candidates.length === 0 ? (
            <div className="batch-pay-empty">
              <CheckCheck size={20} strokeWidth={1.8} aria-hidden="true" />
              <strong>
                {scope === 'current_month'
                  ? `จ่ายครบทุกรายการของรอบ ${currentMonthLabel} แล้ว`
                  : 'ไม่มีรายการผ่อนหรือบิลประจำที่ค้างชำระ'}
              </strong>
              {scope === 'current_month' && nextEachCandidates.length > 0 && (
                <button
                  type="button"
                  className="btn-outline btn-sm"
                  disabled={busy}
                  onClick={() => applyScope('next_each')}
                >
                  ดูงวดถัดไปทุกรายการ ({nextEachCandidates.length})
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="batch-pay-toolbar">
                <small className="text-muted">
                  เลือกอยู่ <strong>{selection.selectedCount}</strong>/{candidates.length} รายการ
                </small>
                <div className="row">
                  <button
                    type="button"
                    className="btn-link btn-sm"
                    disabled={busy}
                    onClick={() => setSelectedKeys(defaultSelectionFor(candidates))}
                  >
                    ค่าเริ่มต้น
                  </button>
                  <button
                    type="button"
                    className="btn-link btn-sm"
                    disabled={busy}
                    onClick={() => setSelectedKeys(new Set(candidates.map((c) => c.key)))}
                  >
                    เลือกทั้งหมด
                  </button>
                  <button
                    type="button"
                    className="btn-link btn-sm"
                    disabled={busy}
                    onClick={() => setSelectedKeys(new Set())}
                  >
                    ล้าง
                  </button>
                </div>
              </div>

              <ul className="batch-pay-list" aria-label="รายการที่จะจ่ายพร้อมกัน">
                {candidates.map((item) => {
                  const checked = selectedKeys.has(item.key)
                  const isEditing = editingKey === item.key
                  const effectiveAmt = amountOverrides[item.key] ?? item.amount
                  const isEdited = item.key in amountOverrides
                  return (
                    <li
                      key={item.key}
                      className={`batch-pay-row ${checked ? 'is-selected' : 'is-excluded'}`}
                    >
                      <label className="batch-pay-check">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={busy}
                          onChange={() => toggleItem(item.key)}
                        />
                        <div className="batch-pay-main">
                          <div className="batch-pay-title-line">
                            <strong className="batch-pay-title">{item.title}</strong>
                            {item.channel && (
                              <span className="badge inst-badge-channel">
                                <CreditCard size={10} strokeWidth={2} aria-hidden="true" />
                                {item.channel}
                              </span>
                            )}
                            {item.excludedByDefault && (
                              <span className="badge inst-badge-muted">ยกเว้นอัตโนมัติ</span>
                            )}
                          </div>
                          <small className="text-muted batch-pay-sub">
                            <span className="nowrap">{item.badgeText}</span>
                            {' · '}
                            <span className="nowrap">ครบ {item.dueDate}</span>
                            {item.isOverdue && (
                              <span className="due-pill is-overdue">ค้าง {Math.abs(item.daysDelta)} วัน</span>
                            )}
                            {isEdited && <span className="batch-edited-tag">แก้ยอดแล้ว</span>}
                          </small>
                        </div>
                      </label>

                      <div className="batch-pay-amt-wrap">
                        {isEditing ? (
                          <div className="batch-amt-editor">
                            <input
                              className="input-base batch-amt-input"
                              aria-label={`ยอดจ่ายจริงของ ${item.title}`}
                              inputMode="decimal"
                              value={editingText}
                              disabled={busy}
                              autoFocus
                              onChange={(e) => setEditingText(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault()
                                  commitEditAmount(item)
                                }
                              }}
                            />
                            <button
                              type="button"
                              className="btn-primary btn-sm batch-icon-btn"
                              aria-label="ตกลงยอดจ่าย"
                              disabled={busy}
                              onClick={() => commitEditAmount(item)}
                            >
                              <Check size={13} strokeWidth={2.4} aria-hidden="true" />
                            </button>
                          </div>
                        ) : (
                          <>
                            {item.kind === 'recurring' && checked && (
                              <button
                                type="button"
                                className="btn-link btn-sm batch-icon-btn"
                                title="แก้ไขยอดบิลรอบนี้"
                                aria-label={`แก้ไขยอดบิล ${item.title}`}
                                disabled={busy}
                                onClick={() => startEditAmount(item)}
                              >
                                <Pencil size={12} strokeWidth={2} aria-hidden="true" />
                              </button>
                            )}
                            <strong className={`batch-pay-amt ${checked ? 'expense' : ''}`}>
                              ฿{baht(effectiveAmt)}
                            </strong>
                          </>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
            </>
          )}

          {exclusionChanges.length > 0 && (
            <label className="checkbox-row batch-remember-row">
              <input
                type="checkbox"
                checked={rememberDefaults}
                disabled={busy}
                onChange={(e) => setRememberDefaults(e.target.checked)}
              />
              <span>จำการเลือก/ยกเว้นนี้ไว้เป็นค่าเริ่มต้นของรอบถัดไป</span>
            </label>
          )}

          <div className="form-row-2">
            <label>สมุดบัญชีที่จะลงรายจ่าย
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
          </div>

          {err && <p className="error-banner" role="alert">{err}</p>}

          <div className="row">
            <button
              type="submit"
              className="btn-primary full batch-confirm-btn"
              disabled={busy || !bookId || selection.selectedCount === 0}
            >
              <CheckCheck size={15} strokeWidth={2.2} aria-hidden="true" />
              <span>
                {busy
                  ? 'กำลังบันทึก…'
                  : selection.selectedCount > 0
                    ? `ยืนยันจ่าย ${selection.selectedCount} รายการ (฿${baht(selection.totalAmount)})`
                    : 'เลือกรายการที่ต้องการจ่าย'}
              </span>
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
