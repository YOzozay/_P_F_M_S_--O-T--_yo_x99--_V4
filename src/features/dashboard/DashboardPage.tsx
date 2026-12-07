import { useCallback, useEffect, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { topExpenseCategories } from '../../lib/dashboard'
import { todayBangkok } from '../../lib/date'
import { diffYmdDays } from '../../lib/installments'
import { baht } from '../../lib/money'
import { ROLE_LABEL } from '../../lib/sharing'
import type { InstallmentPayment, InstallmentPlan } from '../../lib/types'
import * as instApi from '../installments/api'
import PayInstallmentModal from '../installments/PayInstallmentModal'
import { MonthPickerField } from '../layout/DateTimeFields'
import type { TabId } from '../layout/nav'
import { loadDashboard, type DashboardSnapshot } from './api'

interface Props {
  user: User
  activeBookId: string
  booksVersion: number
  onSelectBook: (bookId: string) => void
  onNavigate: (tab: TabId) => void
}

function dueText(daysDelta: number): string {
  if (daysDelta < 0) return `ค้าง ${Math.abs(daysDelta)} วัน`
  if (daysDelta === 0) return 'ครบกำหนดวันนี้'
  return `อีก ${daysDelta} วัน`
}

export default function DashboardPage({
  user,
  activeBookId,
  booksVersion,
  onSelectBook,
  onNavigate,
}: Props) {
  const [month, setMonth] = useState(() => todayBangkok().slice(0, 7))
  const [hideNumbers, setHideNumbers] = useState(false)
  const [data, setData] = useState<DashboardSnapshot | null>(null)
  const [payTarget, setPayTarget] = useState<{ plan: InstallmentPlan; payment: InstallmentPayment } | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const request = useRef(0)

  const mask = (text: string) => (hideNumbers ? '฿••••' : text)

  const reload = useCallback(async () => {
    const mine = ++request.current
    setLoading(true)
    try {
      const snap = await loadDashboard(user.id, month, activeBookId)
      if (mine !== request.current) return
      setData(snap)
      setError('')
      if (!activeBookId && snap.activeBook) {
        onSelectBook(snap.activeBook.id)
      }
    } catch (e) {
      if (mine === request.current) {
        setError(e instanceof Error ? e.message : String(e))
      }
    } finally {
      if (mine === request.current) setLoading(false)
    }
  }, [user.id, month, activeBookId, booksVersion, onSelectBook])

  useEffect(() => {
    void reload()
  }, [reload])

  async function handlePayConfirm(paymentId: string, bookId: string, paidOn: string) {
    const result = await instApi.payInstallment(paymentId, bookId, paidOn)
    const targetPlan = payTarget?.plan
    const targetPayment = payTarget?.payment
    setPayTarget(null)
    setError('')
    if (result.alreadyPaid) {
      setNotice('งวดนี้ถูกชำระไปแล้ว ระบบอัปเดตสถานะล่าสุดให้เรียบร้อยแล้ว')
    } else if (targetPlan && targetPayment) {
      const bookName = data?.editableBooks.find((b) => b.id === bookId)?.name ?? 'สมุดบัญชี'
      setNotice(
        `ชำระ "${targetPlan.title}" งวด ${targetPayment.seq}/${targetPlan.months} (฿${baht(Number(targetPayment.amount))}) ลงสมุด "${bookName}" แล้ว`,
      )
    }
    await reload()
  }

  if (loading && !data) {
    return (
      <div className="card empty-state">
        <p>กำลังสรุปภาพรวมการเงิน…</p>
      </div>
    )
  }

  const books = data?.books ?? []
  const ledger = data?.ledgerSummary ?? { income: 0, expense: 0, balance: 0 }
  const expenseRatio =
    ledger.income > 0 ? Math.min(100, Math.round((ledger.expense / ledger.income) * 100)) : ledger.expense > 0 ? 100 : 0
  const topCategories = data ? topExpenseCategories(data.transactions, data.categories, 4) : []
  const recentTxs = data ? data.transactions.slice(0, 5) : []
  const catMap = new Map((data?.categories ?? []).map((c) => [c.id, c.name]))

  return (
    <div className="ledger-page">
      <section className="card dash-toolbar" aria-label="ตัวกรองภาพรวม">
        <div className="dash-toolbar-filters">
          <div className="dash-filter-item">
            <MonthPickerField label="เดือน" value={month} onChange={setMonth} />
          </div>
          <label className="dash-filter-item">สมุดบัญชี
            <select
              className="select-base"
              value={data?.activeBook?.id ?? activeBookId}
              onChange={(e) => onSelectBook(e.target.value)}
              disabled={books.length === 0}
            >
              {books.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}{b.role !== 'owner' ? ` (${ROLE_LABEL[b.role]})` : ''}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="row wrap">
          <button
            type="button"
            className="btn-outline btn-sm"
            aria-pressed={hideNumbers}
            onClick={() => setHideNumbers((v) => !v)}
          >
            {hideNumbers ? 'แสดงตัวเลข' : 'ซ่อนตัวเลข (****)'}
          </button>
          <button
            type="button"
            className="btn-outline btn-sm"
            onClick={() => onNavigate('settings')}
          >
            สำรองข้อมูล &amp; แชร์
          </button>
        </div>
      </section>

      {error && <p className="error-banner" role="alert">เกิดข้อผิดพลาด: {error}</p>}
      {notice && <p className="success-banner" role="status">{notice}</p>}

      <section className="dash-kpis" aria-label="ตัวเลขสำคัญประจำเดือน">
        <article className="card summary-card">
          <span className="summary-label"><i className="dot in" aria-hidden="true" />คงเหลือเดือน {month}</span>
          <strong className={ledger.balance >= 0 ? 'income' : 'expense'}>
            {mask(`${ledger.balance < 0 ? '−' : ''}฿${baht(Math.abs(ledger.balance))}`)}
          </strong>
          <small className="text-muted">
            รับ {mask(`฿${baht(ledger.income)}`)} · จ่าย {mask(`฿${baht(ledger.expense)}`)}
          </small>
        </article>

        <article className="card summary-card">
          <span className="summary-label"><i className="dot bal" aria-hidden="true" />OT รอบปัจจุบัน {data?.otCycle ? `(${data.otCycle})` : ''}</span>
          {data?.otSummary && data.payrollSummary ? (
            <>
              <strong className="income">{mask(`฿${baht(data.otSummary.totalAmount)}`)}</strong>
              <small className="text-muted">
                {data.otSummary.totalHours.toFixed(1)} ชม. · Net ประมาณการ {mask(`฿${baht(data.payrollSummary.netIncome)}`)}
              </small>
            </>
          ) : (
            <>
              <strong>ยังไม่ตั้งค่า</strong>
              <button type="button" className="btn-link left-link" onClick={() => onNavigate('settings')}>
                ตั้งค่าเงินเดือน / OT →
              </button>
            </>
          )}
        </article>

        <article className="card summary-card">
          <span className="summary-label"><i className="dot out" aria-hidden="true" />ภาระผ่อนคงเหลือ</span>
          <strong className={data && data.allInstallmentStats.totalRemainingAmount > 0 ? 'expense' : ''}>
            {mask(`฿${baht(data?.allInstallmentStats.totalRemainingAmount ?? 0)}`)}
          </strong>
          <small className="text-muted">
            กำลังผ่อน {data?.allInstallmentStats.activeCount ?? 0} แผน · ค้าง {data?.allInstallmentStats.overdueCount ?? 0} งวด
          </small>
        </article>

        <article className="card summary-card">
          <span className="summary-label">งวดถัดไปที่ครบกำหนด</span>
          {data?.nextUpcomingPayment ? (
            <>
              <strong>{mask(`฿${baht(Number(data.nextUpcomingPayment.payment.amount))}`)}</strong>
              <small className="text-muted">
                {data.nextUpcomingPayment.plan.title} · {data.nextUpcomingPayment.payment.due_date}
                {' '}({dueText(diffYmdDays(data.today, data.nextUpcomingPayment.payment.due_date))})
              </small>
            </>
          ) : (
            <>
              <strong>ไม่มีงวดค้าง</strong>
              <small className="text-muted">ยังไม่มีรายการผ่อนที่ต้องจ่าย</small>
            </>
          )}
        </article>
      </section>

      <section className="dash-panels">
        <article className="card dash-panel">
          <div className="form-title">
            <div>
              <h2>งวดผ่อนค้างชำระ &amp; ใกล้ครบกำหนด (14 วัน)</h2>
              <small className="text-muted">
                ค้าง {data?.allInstallmentStats.overdueCount ?? 0} งวด · ครบใน 14 วัน {data?.allInstallmentStats.dueSoonCount ?? 0} งวด
              </small>
            </div>
            <button type="button" className="btn-link" onClick={() => onNavigate('installments')}>
              ดูทั้งหมด →
            </button>
          </div>

          {!data || data.duePayments.length === 0 ? (
            <div className="empty-state">
              <strong>ไม่มีงวดค้างชำระหรือใกล้ครบใน 14 วัน</strong>
              <small>สามารถเพิ่มแผนผ่อนใหม่ได้ในแท็บ ผ่อนชำระ</small>
            </div>
          ) : (
            <ul className="due-list">
              {data.duePayments.slice(0, 6).map((item) => (
                <li key={item.payment.id} className="due-row">
                  <div className="due-meta">
                    <div className="row wrap">
                      <strong>{item.plan.title}</strong>
                      <span className="badge">งวด {item.payment.seq}/{item.plan.months}</span>
                      <span className={`due-pill ${item.status === 'overdue' ? 'is-overdue' : 'is-soon'}`}>
                        {dueText(item.daysDelta)}
                      </span>
                    </div>
                    <small className="text-muted">ครบกำหนด {item.payment.due_date}</small>
                  </div>
                  <strong className="tx-amount expense">
                    {mask(`฿${baht(Number(item.payment.amount))}`)}
                  </strong>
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
          )}
        </article>

        <article className="card dash-panel">
          <div className="form-title">
            <div>
              <h2>รายรับ–รายจ่าย ({data?.activeBook?.name ?? 'สมุดส่วนตัว'})</h2>
              <small className="text-muted">
                ใช้ไป {expenseRatio}% ของรายรับในเดือน {month}
              </small>
            </div>
            <button type="button" className="btn-link" onClick={() => onNavigate('ledger')}>
              เปิดรายรับจ่าย →
            </button>
          </div>

          <div className="plan-progress-wrap">
            <div className="plan-progress-track" aria-hidden="true">
              <div
                className={`plan-progress-fill ${expenseRatio >= 90 ? 'is-high' : ''}`}
                style={{ width: `${expenseRatio}%` }}
              />
            </div>
          </div>

          {topCategories.length > 0 && (
            <div className="dash-cat-list">
              {topCategories.map((c) => (
                <div key={c.categoryId} className="dash-cat-row">
                  <span>{c.name} ({c.pct}%)</span>
                  <strong>{mask(`฿${baht(c.amount)}`)}</strong>
                </div>
              ))}
            </div>
          )}

          {recentTxs.length === 0 ? (
            <div className="empty-state">
              <strong>ยังไม่มีรายการในเดือน {month}</strong>
              <small>บันทึกรายรับหรือรายจ่ายในแท็บ รายรับจ่าย ได้เลย</small>
            </div>
          ) : (
            <ul className="dash-tx-list">
              {recentTxs.map((t) => (
                <li key={t.id} className="dash-tx-row">
                  <div className="due-meta">
                    <b>{t.category_id ? (catMap.get(t.category_id) ?? 'ไม่ระบุ') : 'ไม่ระบุ'}</b>
                    <small className="text-muted">{t.occurred_on}{t.note ? ` · ${t.note}` : ''}</small>
                  </div>
                  <strong className={t.kind === 'income' ? 'income' : 'expense'}>
                    {mask(`${t.kind === 'income' ? '+' : '−'}฿${baht(Number(t.amount))}`)}
                  </strong>
                </li>
              ))}
            </ul>
          )}
        </article>
      </section>

      {payTarget && data && (
        <PayInstallmentModal
          plan={payTarget.plan}
          payment={payTarget.payment}
          books={data.editableBooks}
          onClose={() => setPayTarget(null)}
          onConfirm={handlePayConfirm}
        />
      )}
    </div>
  )
}
