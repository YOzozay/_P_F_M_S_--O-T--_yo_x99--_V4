import { useCallback, useEffect, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { todayBangkok } from '../../lib/date'
import {
  collectDuePayments,
  isInstallmentPaid,
  summarizeAllPlans,
  summarizePlan,
  type DuePaymentItem,
} from '../../lib/installments'
import { baht } from '../../lib/money'
import type { BookOption, InstallmentPayment, InstallmentPlan } from '../../lib/types'
import * as api from './api'
import InstallmentPlanForm from './InstallmentPlanForm'
import PayInstallmentModal from './PayInstallmentModal'

type PlanFilter = 'active' | 'completed' | 'all'

function dueBadgeText(item: DuePaymentItem): string {
  if (item.daysDelta < 0) return `ค้าง ${Math.abs(item.daysDelta)} วัน`
  if (item.daysDelta === 0) return 'ครบกำหนดวันนี้'
  return `อีก ${item.daysDelta} วัน`
}

export default function InstallmentsPage({ user }: { user: User }) {
  const [plans, setPlans] = useState<InstallmentPlan[]>([])
  const [paymentsByPlan, setPaymentsByPlan] = useState<Record<string, InstallmentPayment[]>>({})
  const [books, setBooks] = useState<BookOption[]>([])
  const [filter, setFilter] = useState<PlanFilter>('active')
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameText, setRenameText] = useState('')
  const [payTarget, setPayTarget] = useState<{ plan: InstallmentPlan; payment: InstallmentPayment } | null>(null)
  const [busyPaymentId, setBusyPaymentId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const request = useRef(0)
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e))

  const reload = useCallback(async () => {
    const mine = ++request.current
    setLoading(true)
    try {
      const [{ plans: pRows, paymentsByPlan: map }, editableBooks] = await Promise.all([
        api.listPlansWithPayments(user.id),
        api.listEditableBooks(user.id),
      ])
      if (mine === request.current) {
        setPlans(pRows)
        setPaymentsByPlan(map)
        setBooks(editableBooks)
        setError('')
      }
    } catch (e) {
      if (mine === request.current) {
        setPlans([])
        setPaymentsByPlan({})
        fail(e)
      }
    } finally {
      if (mine === request.current) setLoading(false)
    }
  }, [user.id])

  const latestReload = useRef(reload)
  latestReload.current = reload
  useEffect(() => { void reload() }, [reload])

  async function handleCreate(input: {
    title: string
    total_amount: number
    months: number
    first_due: string
    initial_paid_months: number
  }) {
    try {
      const created = await api.createPlan(user.id, input)
      setError('')
      setNotice(
        input.initial_paid_months > 0
          ? `สร้างแผน "${created.title}" จำนวน ${created.months} งวด (บันทึกจ่ายย้อนหลังแล้ว ${input.initial_paid_months} งวด) เรียบร้อยแล้ว`
          : `สร้างแผน "${created.title}" จำนวน ${created.months} งวดเรียบร้อยแล้ว`,
      )
      await latestReload.current()
      return true
    } catch (e) {
      fail(e)
      return false
    }
  }

  async function handleDelete(plan: InstallmentPlan, paidCount: number) {
    const confirmMsg =
      paidCount > 0
        ? `ลบแผน "${plan.title}"?\n(งวดที่จ่ายไปแล้ว ${paidCount} รายการจะยังคงอยู่ในหน้ารายรับจ่าย)`
        : `ลบแผน "${plan.title}"?`
    if (!window.confirm(confirmMsg)) return

    try {
      await api.deletePlan(plan.id)
      setError('')
      setNotice(`ลบแผน "${plan.title}" แล้ว`)
      await latestReload.current()
    } catch (e) {
      fail(e)
    }
  }

  async function handleRename(planId: string) {
    const clean = renameText.trim()
    if (!clean) return setError('ชื่อแผนผ่อนชำระต้องไม่ว่าง')
    try {
      await api.renamePlan(planId, clean)
      setRenamingId(null)
      setError('')
      await latestReload.current()
    } catch (e) {
      fail(e)
    }
  }

  async function handlePayConfirm(paymentId: string, bookId: string, paidOn: string) {
    const result = await api.payInstallment(paymentId, bookId, paidOn)
    const targetPlan = payTarget?.plan
    const targetPayment = payTarget?.payment
    setPayTarget(null)
    setError('')
    if (result.alreadyPaid) {
      setNotice('งวดนี้ถูกชำระไปแล้ว ระบบอัปเดตสถานะล่าสุดให้เรียบร้อยแล้ว')
    } else if (targetPlan && targetPayment) {
      const bookName = books.find((b) => b.id === bookId)?.name ?? 'สมุดบัญชี'
      setNotice(
        `ชำระ "${targetPlan.title}" งวด ${targetPayment.seq}/${targetPlan.months} (฿${baht(Number(targetPayment.amount))}) ลงสมุด "${bookName}" แล้ว`,
      )
    }
    await latestReload.current()
  }

  async function handleMarkRetro(planTitle: string, p: InstallmentPayment) {
    setBusyPaymentId(p.id)
    try {
      await api.markPaymentPaidRetroactive(p.id, p.due_date)
      setError('')
      setNotice(`มาร์ค "${planTitle}" งวด ${p.seq} เป็นจ่ายแล้วแบบย้อนหลัง (ไม่ลงสมุดรายจ่าย)`)
      await latestReload.current()
    } catch (e) {
      fail(e)
    } finally {
      setBusyPaymentId(null)
    }
  }

  async function handleUnmarkRetro(planTitle: string, p: InstallmentPayment) {
    setBusyPaymentId(p.id)
    try {
      await api.unmarkPaymentPaidRetroactive(p.id)
      setError('')
      setNotice(`ยกเลิกสถานะจ่ายย้อนหลังของ "${planTitle}" งวด ${p.seq} แล้ว`)
      await latestReload.current()
    } catch (e) {
      fail(e)
    } finally {
      setBusyPaymentId(null)
    }
  }

  const today = todayBangkok()
  const summaries = plans.map((plan) =>
    summarizePlan(plan, paymentsByPlan[plan.id] ?? [], today),
  )
  const allStats = summarizeAllPlans(summaries, today, 7)
  const dueItems = collectDuePayments(summaries, today, 7)

  const filteredSummaries = summaries.filter((s) => {
    if (filter === 'active') return !s.isCompleted
    if (filter === 'completed') return s.isCompleted
    return true
  })

  return (
    <div className="ledger-page">
      <section className="installments-top" aria-label="สรุปยอดผ่อนชำระ">
        <div className="card summary-card">
          <span className="summary-label"><i className="dot out" aria-hidden="true" />ยอดผ่อนคงเหลือรวม</span>
          <strong className="expense">฿{baht(allStats.totalRemainingAmount)}</strong>
          <small className="text-muted">จาก {allStats.activeCount} แผนที่กำลังผ่อน</small>
        </div>

        <div className="card summary-card">
          <span className="summary-label">
            <i className={`dot ${allStats.overdueCount > 0 ? 'out' : 'bal'}`} aria-hidden="true" />
            ค้างชำระ / ใกล้ครบกำหนด (7 วัน)
          </span>
          <strong className={allStats.overdueCount > 0 ? 'expense' : ''}>
            ฿{baht(allStats.overdueAmount + allStats.dueSoonAmount)}
          </strong>
          <small className="text-muted">
            ค้าง {allStats.overdueCount} งวด · ใกล้ครบ {allStats.dueSoonCount} งวด
          </small>
        </div>

        <div className="card summary-card">
          <span className="summary-label"><i className="dot in" aria-hidden="true" />แผนผ่อนทั้งหมด</span>
          <strong>{plans.length} แผน</strong>
          <small className="text-muted">
            กำลังผ่อน {allStats.activeCount} · ครบแล้ว {allStats.completedCount}
          </small>
        </div>
      </section>

      {error && <p className="error-banner" role="alert">เกิดข้อผิดพลาด: {error}</p>}
      {notice && <p className="success-banner" role="status">{notice}</p>}

      <section className="ledger-grid">
        <div className="ledger-form-col">
          <InstallmentPlanForm onCreate={handleCreate} />
        </div>

        <div className="ledger-list-col stack-col">
          {dueItems.length > 0 && (
            <section className="card due-card" aria-label="งวดที่ครบกำหนดและค้างชำระ">
              <div className="settings-section-head">
                <h2>
                  ต้องชำระเร็ว ๆ นี้ ({dueItems.length} งวด)
                </h2>
                <small className="text-muted">รวมงวดที่เกินกำหนดและครบภายใน 7 วัน</small>
              </div>
              <ul className="due-list">
                {dueItems.map((item) => (
                  <li key={item.payment.id} className="due-row">
                    <div className="due-meta">
                      <div className="row wrap">
                        <strong>{item.plan.title}</strong>
                        <span className="badge">งวด {item.payment.seq}/{item.plan.months}</span>
                        <span className={`due-pill ${item.status === 'overdue' ? 'is-overdue' : 'is-soon'}`}>
                          {dueBadgeText(item)}
                        </span>
                      </div>
                      <small className="text-muted">ครบกำหนด {item.payment.due_date}</small>
                    </div>
                    <strong className="tx-amount expense">฿{baht(Number(item.payment.amount))}</strong>
                    <button
                      type="button"
                      className="btn-primary btn-sm"
                      onClick={() => setPayTarget({ plan: item.plan, payment: item.payment })}
                    >
                      จ่ายงวดนี้
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="ledger-list-header">
            <h2>แผนผ่อนชำระ ({filteredSummaries.length})</h2>
            <div className="preset-row">
              <button
                type="button"
                className={`btn-chip ${filter === 'active' ? 'active' : ''}`}
                onClick={() => setFilter('active')}
              >
                กำลังผ่อน ({allStats.activeCount})
              </button>
              <button
                type="button"
                className={`btn-chip ${filter === 'completed' ? 'active' : ''}`}
                onClick={() => setFilter('completed')}
              >
                ครบแล้ว ({allStats.completedCount})
              </button>
              <button
                type="button"
                className={`btn-chip ${filter === 'all' ? 'active' : ''}`}
                onClick={() => setFilter('all')}
              >
                ทั้งหมด ({plans.length})
              </button>
            </div>
          </div>

          {loading ? (
            <div className="card empty-state"><p>กำลังโหลดข้อมูลแผนผ่อนชำระ…</p></div>
          ) : filteredSummaries.length === 0 ? (
            <div className="card empty-state">
              <strong>
                {plans.length === 0
                  ? 'ยังไม่มีแผนผ่อนชำระ'
                  : filter === 'completed'
                    ? 'ยังไม่มีแผนที่ผ่อนครบแล้ว'
                    : 'ไม่มีแผนที่กำลังผ่อนอยู่ในขณะนี้'}
              </strong>
              <small>
                {plans.length === 0
                  ? 'เพิ่มแผนใหม่จากฟอร์มด้านซ้าย ระบบจะสร้างตารางงวดรายเดือนให้อัตโนมัติ'
                  : 'ลองเปลี่ยนตัวกรองด้านบนเพื่อดูรายการอื่น'}
              </small>
            </div>
          ) : (
            <div className="stack-col">
              {filteredSummaries.map((s) => {
                const isOpen = Boolean(expanded[s.plan.id])
                const isRenaming = renamingId === s.plan.id
                return (
                  <article key={s.plan.id} className="card plan-card">
                    <div className="plan-head">
                      <div className="plan-title-wrap">
                        {isRenaming ? (
                          <div className="row wrap">
                            <input
                              className="input-base"
                              value={renameText}
                              onChange={(e) => setRenameText(e.target.value)}
                              maxLength={120}
                            />
                            <button
                              type="button"
                              className="btn-primary btn-sm"
                              onClick={() => void handleRename(s.plan.id)}
                            >
                              บันทึก
                            </button>
                            <button
                              type="button"
                              className="btn-outline btn-sm"
                              onClick={() => setRenamingId(null)}
                            >
                              ยกเลิก
                            </button>
                          </div>
                        ) : (
                          <div className="row wrap">
                            <h3>{s.plan.title}</h3>
                            <span className={`due-pill ${s.isCompleted ? 'is-paid' : s.overdueCount > 0 ? 'is-overdue' : 'is-soon'}`}>
                              {s.isCompleted
                                ? 'ผ่อนครบแล้ว'
                                : s.overdueCount > 0
                                  ? `ค้าง ${s.overdueCount} งวด`
                                  : 'กำลังผ่อน'}
                            </span>
                          </div>
                        )}
                        <small className="text-muted">
                          ยอดรวม ฿{baht(Number(s.plan.total_amount))} · {s.plan.months} งวด · เริ่ม {s.plan.first_due}
                        </small>
                      </div>

                      {!isRenaming && (
                        <div className="row">
                          <button
                            type="button"
                            className="btn-link"
                            onClick={() => {
                              setRenamingId(s.plan.id)
                              setRenameText(s.plan.title)
                            }}
                          >
                            เปลี่ยนชื่อ
                          </button>
                          <button
                            type="button"
                            className="btn-danger"
                            onClick={() => void handleDelete(s.plan, s.paidCount)}
                          >
                            ลบ
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="plan-progress-wrap">
                      <div className="plan-progress-track" aria-hidden="true">
                        <div className="plan-progress-fill" style={{ width: `${s.progressPct}%` }} />
                      </div>
                      <small className="text-muted">
                        จ่ายแล้ว {s.paidCount}/{s.plan.months} งวด ({s.progressPct}%)
                        {s.retroactiveCount > 0 ? ` · ย้อนหลัง ${s.retroactiveCount} งวด` : ''}
                      </small>
                    </div>

                    <div className="plan-metrics">
                      <div>
                        <small className="text-muted">คงเหลือ</small>
                        <strong className={s.remainingAmount > 0 ? 'expense' : 'income'}>
                          ฿{baht(s.remainingAmount)}
                        </strong>
                        <small className="text-muted">เหลือ {s.remainingCount} งวด</small>
                      </div>
                      <div>
                        <small className="text-muted">จ่ายแล้ว</small>
                        <strong className="income">฿{baht(s.paidAmount)}</strong>
                        <small className="text-muted">{s.paidCount} งวด</small>
                      </div>
                      <div>
                        <small className="text-muted">ครบกำหนดถัดไป</small>
                        <strong>{s.nextDue ? s.nextDue.due_date : 'ครบทุกงวด'}</strong>
                        <small className="text-muted">
                          {s.nextDue ? `งวดที่ ${s.nextDue.seq} · ฿${baht(Number(s.nextDue.amount))}` : 'ปิดยอดเรียบร้อย'}
                        </small>
                      </div>
                    </div>

                    <div className="plan-footer-actions">
                      <button
                        type="button"
                        className="btn-outline btn-sm"
                        aria-expanded={isOpen}
                        onClick={() => setExpanded((prev) => ({ ...prev, [s.plan.id]: !prev[s.plan.id] }))}
                      >
                        {isOpen ? 'ซ่อนตารางงวด' : `ดูตารางงวด (${s.payments.length} งวด)`}
                      </button>

                      {s.nextDue && (
                        <button
                          type="button"
                          className="btn-primary btn-sm"
                          onClick={() => setPayTarget({ plan: s.plan, payment: s.nextDue! })}
                        >
                          จ่ายงวดถัดไป (งวด {s.nextDue.seq} · ฿{baht(Number(s.nextDue.amount))})
                        </button>
                      )}
                    </div>

                    {isOpen && (
                      <ul className="payment-list" aria-label={`ตารางงวด ${s.plan.title}`}>
                        {s.payments.map((p) => {
                          const isPaid = isInstallmentPaid(p)
                          const isRetroPaid = p.transaction_id === null && (p.paid_on ?? null) !== null
                          const isOverdue = !isPaid && p.due_date < today
                          const isBusy = busyPaymentId === p.id
                          return (
                            <li key={p.id} className={`payment-row ${isPaid ? 'is-paid' : ''}`}>
                              <span className="payment-seq">งวด {p.seq}/{s.plan.months}</span>
                              <span className="payment-date">
                                {p.due_date}
                                {isOverdue && <span className="due-pill is-overdue">ค้าง</span>}
                              </span>
                              <strong className="payment-amt">฿{baht(Number(p.amount))}</strong>
                              <div className="payment-action">
                                {p.transaction_id !== null ? (
                                  <span className="due-pill is-paid">✓ จ่ายแล้ว</span>
                                ) : isRetroPaid ? (
                                  <>
                                    <span className="due-pill is-paid">✓ ย้อนหลัง</span>
                                    <button
                                      type="button"
                                      className="btn-link btn-sm"
                                      disabled={isBusy}
                                      onClick={() => void handleUnmarkRetro(s.plan.title, p)}
                                    >
                                      ยกเลิกย้อนหลัง
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      className="btn-outline btn-sm"
                                      disabled={isBusy}
                                      onClick={() => setPayTarget({ plan: s.plan, payment: p })}
                                    >
                                      จ่ายงวดนี้
                                    </button>
                                    <button
                                      type="button"
                                      className="btn-link btn-sm"
                                      disabled={isBusy}
                                      onClick={() => void handleMarkRetro(s.plan.title, p)}
                                    >
                                      มาร์คจ่ายแล้ว
                                    </button>
                                  </>
                                )}
                              </div>
                            </li>
                          )
                        })}
                      </ul>
                    )}
                  </article>
                )
              })}
            </div>
          )}
        </div>
      </section>

      {payTarget && (
        <PayInstallmentModal
          plan={payTarget.plan}
          payment={payTarget.payment}
          books={books}
          onClose={() => setPayTarget(null)}
          onConfirm={handlePayConfirm}
        />
      )}
    </div>
  )
}
