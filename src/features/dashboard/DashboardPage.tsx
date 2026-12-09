import { useCallback, useEffect, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { summarizeMonthlyCashflow, topExpenseCategories } from '../../lib/dashboard'
import { todayBangkok } from '../../lib/date'
import { diffYmdDays } from '../../lib/installments'
import { baht, formatBaht, formatBahtSigned, toSatang } from '../../lib/money'
import { ROLE_LABEL } from '../../lib/sharing'
import * as instApi from '../installments/api'
import PayInstallmentModal, { type PayModalTarget } from '../installments/PayInstallmentModal'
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

type DashboardNotice =
  | { kind: 'already_paid' }
  | { kind: 'paid'; title: string; detail: string; amount: number; bookName: string }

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
  const [includePersonalCashflow, setIncludePersonalCashflow] = useState(true)
  const [data, setData] = useState<DashboardSnapshot | null>(null)
  const [payTarget, setPayTarget] = useState<PayModalTarget | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState<DashboardNotice | null>(null)
  const request = useRef(0)
  const skipSyncKeyRef = useRef<string | null>(null)
  const loadedScopeRef = useRef('')

  const mask = (text: string) => (hideNumbers ? '฿••••' : text)

  const reload = useCallback(async () => {
    const mine = ++request.current
    const targetScope = `${month}:${activeBookId}`
    setLoading(true)
    try {
      const snap = await loadDashboard(user.id, month, activeBookId)
      if (mine !== request.current) return
      setData(snap)
      setError('')
      loadedScopeRef.current = `${month}:${snap.activeBook?.id ?? ''}`
      if (snap.activeBook && snap.activeBook.id !== activeBookId) {
        skipSyncKeyRef.current = `${month}:${booksVersion}:${snap.activeBook.id}`
        onSelectBook(snap.activeBook.id)
      }
    } catch (e) {
      if (mine === request.current) {
        if (loadedScopeRef.current !== targetScope) {
          setData(null)
        }
        setError(e instanceof Error ? e.message : String(e))
      }
    } finally {
      if (mine === request.current) setLoading(false)
    }
  }, [user.id, month, activeBookId, booksVersion, onSelectBook])

  useEffect(() => {
    const key = `${month}:${booksVersion}:${activeBookId}`
    if (skipSyncKeyRef.current === key) {
      skipSyncKeyRef.current = null
      return
    }
    skipSyncKeyRef.current = null
    void reload()
  }, [reload, month, booksVersion, activeBookId])

  async function handlePayConfirm(
    target: PayModalTarget,
    bookId: string,
    paidOn: string,
    customAmount?: number | null,
  ) {
    const bookName = data?.editableBooks.find((b) => b.id === bookId)?.name ?? 'สมุดบัญชี'
    if (target.kind === 'installment') {
      const result = await instApi.payInstallment(target.payment.id, bookId, paidOn)
      setPayTarget(null)
      setError('')
      if (result.alreadyPaid) {
        setNotice({ kind: 'already_paid' })
      } else {
        setNotice({
          kind: 'paid',
          title: target.plan.title,
          detail: `งวด ${target.payment.seq}/${target.plan.months}`,
          amount: Number(target.payment.amount),
          bookName,
        })
      }
    } else {
      const paidAmt = customAmount ?? target.item.amount
      const result = await instApi.payRecurring(
        target.item.plan.id,
        target.item.cycleMonth,
        bookId,
        paidOn,
        paidAmt,
      )
      setPayTarget(null)
      setError('')
      if (result.alreadyPaid) {
        setNotice({ kind: 'already_paid' })
      } else {
        setNotice({
          kind: 'paid',
          title: target.item.plan.title,
          detail: `รอบ ${target.item.cycleMonth}`,
          amount: paidAmt,
          bookName,
        })
      }
    }
    await reload()
  }

  if (loading && !data) {
    return (
      <div className="card empty-state" role="status">
        <p>กำลังสรุปภาพรวมการเงิน…</p>
      </div>
    )
  }

  if (!data) {
    return (
      <div className="card empty-state" role="alert">
        <p className="error-banner">เกิดข้อผิดพลาด: {error || 'ไม่สามารถโหลดข้อมูลภาพรวมได้'}</p>
        <button type="button" className="btn-primary btn-sm" onClick={() => void reload()}>
          ลองใหม่
        </button>
      </div>
    )
  }

  const books = data.books
  const ledger = data.ledgerSummary
  const pendingCommitmentsSatang =
    toSatang(data.monthInstallments.totalPendingAmount) +
    toSatang(data.monthRecurring.totalPendingAmount)
  const pendingCommitmentsAmount = pendingCommitmentsSatang / 100
  const pendingCommitmentLabels = [
    ...data.monthInstallments.pendingItems.map((x) => `${x.plan.title} #${x.payment.seq}`),
    ...data.monthRecurring.pendingItems.map((x) => `${x.plan.title} (${x.cycleMonth})`),
  ]
  const hasAutoSource = !data.isSharedBook && (Boolean(data.payrollSummary) || pendingCommitmentsSatang > 0)
  const usePersonalCashflow = !data.isSharedBook && includePersonalCashflow
  const cashflow = summarizeMonthlyCashflow({
    ledgerIncome: ledger.income,
    ledgerExpense: ledger.expense,
    autoSalaryNet: data.payrollSummary?.netIncome ?? 0,
    unpaidInstallments: pendingCommitmentsAmount,
    includeAutoSalary: usePersonalCashflow && Boolean(data.payrollSummary),
    includeInstallments: usePersonalCashflow,
  })
  const hasPositiveIncome = cashflow.totalIncome > 0
  const topCategories = topExpenseCategories(data.transactions, data.categories, 4)
  const recentTxs = data.transactions.slice(0, 5)
  const catMap = new Map(data.categories.map((c) => [c.id, c.name]))
  const nextDueDelta = data.nextUpcomingPayment
    ? diffYmdDays(data.today, data.nextUpcomingPayment.dueDate)
    : null
  const combinedDueList = [
    ...data.duePayments.map((item) => ({
      key: `inst-${item.payment.id}`,
      title: item.plan.title,
      badge: `งวด ${item.payment.seq}/${item.plan.months}`,
      dueDate: item.payment.due_date,
      daysDelta: item.daysDelta,
      status: item.status,
      amount: Number(item.payment.amount),
      onPay: () => setPayTarget({ kind: 'installment', plan: item.plan, payment: item.payment }),
    })),
    ...data.recurringDueItems.map((item) => ({
      key: `rec-${item.plan.id}-${item.cycleMonth}`,
      title: item.plan.title,
      badge: `รอบ ${item.cycleMonth}`,
      dueDate: item.dueDate,
      daysDelta: item.daysDelta,
      status: item.status,
      amount: item.amount,
      onPay: () => setPayTarget({ kind: 'recurring', item }),
    })),
  ].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.title.localeCompare(b.title))
  const combinedOverdueCount =
    data.allInstallmentStats.overdueCount +
    data.recurringDueItems.filter((x) => x.status === 'overdue').length
  const combinedDueSoonCount =
    data.allInstallmentStats.dueSoonCount +
    data.recurringDueItems.filter((x) => x.status === 'due_soon').length
  const activeRecurringCount = data.recurringSummaries.filter((s) => s.plan.is_active).length

  return (
    <div className="ledger-page" aria-busy={loading}>
      <section className="card dash-toolbar" aria-label="ตัวกรองภาพรวม">
        <div className="dash-toolbar-filters">
          <div className="dash-filter-item">
            <MonthPickerField
              label="เดือน"
              value={month}
              onChange={(next) => {
                if (next === month) return
                setNotice(null)
                setMonth(next)
              }}
            />
          </div>
          <label className="dash-filter-item">สมุดบัญชี
            <select
              className="select-base"
              value={activeBookId || data.activeBook?.id || ''}
              onChange={(e) => {
                setNotice(null)
                onSelectBook(e.target.value)
              }}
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
          {loading && <small className="text-muted" role="status">กำลังอัปเดต…</small>}
          {hasAutoSource && (
            <button
              type="button"
              className={`btn-chip ${includePersonalCashflow ? 'active' : ''}`}
              aria-pressed={includePersonalCashflow}
              onClick={() => setIncludePersonalCashflow((v) => !v)}
            >
              รวมเงินเดือน+OT และค่างวด
            </button>
          )}
          <button
            type="button"
            className="btn-outline btn-sm"
            aria-pressed={hideNumbers}
            onClick={() => setHideNumbers((v) => !v)}
          >
            {hideNumbers ? 'แสดงตัวเลข' : 'ซ่อนตัวเลข (••••)'}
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
      {notice && (
        <div
          className="success-banner"
          role="status"
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}
        >
          <span>
            {notice.kind === 'already_paid'
              ? 'รายการนี้ถูกชำระไปแล้ว ระบบอัปเดตสถานะล่าสุดให้เรียบร้อยแล้ว'
              : `ชำระ "${notice.title}" ${notice.detail} (${mask(`฿${baht(notice.amount)}`)}) ลงสมุด "${notice.bookName}" แล้ว`}
          </span>
          <button
            type="button"
            className="btn-link"
            aria-label="ปิดการแจ้งเตือน"
            onClick={() => setNotice(null)}
          >
            ปิด
          </button>
        </div>
      )}

      <section className="dash-kpis" aria-label="ตัวเลขสำคัญประจำเดือน">
        <article className="card summary-card">
          <div className="row wrap" style={{ justifyContent: 'space-between' }}>
            <span className="summary-label">
              <i className={`dot ${cashflow.netBalance >= 0 ? 'in' : 'out'}`} aria-hidden="true" />
              คงเหลือเดือน {month}
            </span>
            {cashflow.shortfallAmount > 0 && (
              <span className="due-pill is-overdue">
                ต้องหาเพิ่ม {mask(`฿${baht(cashflow.shortfallAmount)}`)}
              </span>
            )}
          </div>
          <strong className={cashflow.netBalance >= 0 ? 'income' : 'expense'}>
            {mask(formatBaht(cashflow.netBalance))}
          </strong>
          <small className="text-muted">
            {usePersonalCashflow && data.payrollSummary
              ? `รับ ${mask(formatBaht(cashflow.totalIncome))} (เงินเดือน+OT ${mask(formatBaht(cashflow.autoSalaryNet))}${ledger.income > 0 ? ` + อื่น ${mask(`฿${baht(ledger.income)}`)}` : ''}) · จ่าย ${mask(`฿${baht(ledger.expense)}`)}${cashflow.pendingInstallments > 0 ? ` · ผ่อนรอจ่าย ${mask(`฿${baht(cashflow.pendingInstallments)}`)}` : ''}`
              : `รับ ${mask(`฿${baht(cashflow.totalIncome)}`)} · จ่าย ${mask(`฿${baht(cashflow.totalOutflow)}`)}${usePersonalCashflow && cashflow.pendingInstallments > 0 ? ` (รวมผ่อน ${mask(`฿${baht(cashflow.pendingInstallments)}`)})` : ''}`}
          </small>
        </article>

        <article className="card summary-card">
          <span className="summary-label"><i className="dot bal" aria-hidden="true" />OT &amp; เงินเดือนรอบ {data.otCycle || month}</span>
          {data.otSummary && data.payrollSummary ? (
            <>
              <strong className="income">{mask(`฿${baht(data.otSummary.totalAmount)}`)}</strong>
              <small className={data.payrollSummary.netIncome < 0 ? 'expense' : 'text-muted'}>
                {data.otSummary.totalHours.toFixed(2)} ชม. · Net ประมาณการ {mask(formatBaht(data.payrollSummary.netIncome))}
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
          <strong className={data.combinedRemainingDebt > 0 ? 'expense' : ''}>
            {mask(`฿${baht(data.combinedRemainingDebt)}`)}
          </strong>
          <small className="text-muted">
            ผ่อน {data.allInstallmentStats.activeCount} แผน
            {activeRecurringCount > 0 ? ` · ประจำ ${activeRecurringCount} รายการ` : ''}
            {` · ค้าง ${combinedOverdueCount}`}
            {data.allInstallmentStats.principalOverrideCount > 0 || data.recurringDebtTotal > 0
              ? ' (รวมเงินต้นล่าสุด)'
              : ''}
          </small>
        </article>

        <article className="card summary-card">
          <span className="summary-label">งวดถัดไปที่ครบกำหนด</span>
          {data.nextUpcomingPayment && nextDueDelta !== null ? (
            <>
              <strong className={nextDueDelta < 0 ? 'expense' : ''}>
                {mask(
                  `฿${baht(
                    data.nextUpcomingPayment.kind === 'installment'
                      ? Number(data.nextUpcomingPayment.payment.amount)
                      : data.nextUpcomingPayment.item.amount,
                  )}`,
                )}
              </strong>
              <small className="text-muted">
                {data.nextUpcomingPayment.kind === 'installment'
                  ? data.nextUpcomingPayment.plan.title
                  : `${data.nextUpcomingPayment.item.plan.title} (${data.nextUpcomingPayment.item.cycleMonth})`}
                {` · ${data.nextUpcomingPayment.dueDate} (${dueText(nextDueDelta)})`}
              </small>
            </>
          ) : (
            <>
              <strong>ไม่มีงวดค้าง</strong>
              <small className="text-muted">ยังไม่มีรายการผ่อนหรือรายจ่ายประจำที่ต้องจ่าย</small>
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
                ค้าง {combinedOverdueCount} รายการ · ครบใน 14 วัน {combinedDueSoonCount} รายการ
              </small>
            </div>
            <button type="button" className="btn-link" onClick={() => onNavigate('installments')}>
              ดูทั้งหมด →
            </button>
          </div>

          {combinedDueList.length === 0 ? (
            <div className="empty-state">
              <strong>ไม่มีงวดค้างชำระหรือใกล้ครบใน 14 วัน</strong>
              <small>สามารถเพิ่มแผนผ่อนหรือบิลประจำได้ในแท็บ ผ่อน &amp; บิลประจำ</small>
            </div>
          ) : (
            <ul className="due-list">
              {combinedDueList.slice(0, 6).map((item) => (
                <li key={item.key} className="due-row">
                  <div className="due-meta">
                    <div className="row wrap">
                      <strong>{item.title}</strong>
                      <span className="badge">{item.badge}</span>
                      <span className={`due-pill ${item.status === 'overdue' ? 'is-overdue' : 'is-soon'}`}>
                        {dueText(item.daysDelta)}
                      </span>
                    </div>
                    <small className="text-muted">ครบกำหนด {item.dueDate}</small>
                  </div>
                  <strong className="tx-amount expense">
                    {mask(`฿${baht(item.amount)}`)}
                  </strong>
                  <button
                    type="button"
                    className="btn-primary btn-sm"
                    onClick={item.onPay}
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
              <h2>รายรับ–รายจ่าย ({data.activeBook?.name ?? 'สมุดส่วนตัว'})</h2>
              <small className={cashflow.shortfallAmount > 0 ? 'expense' : 'text-muted'}>
                {hasPositiveIncome
                  ? `ใช้ไป ${cashflow.rawExpenseRatio}% ของรายรับในเดือน ${month}${cashflow.shortfallAmount > 0 ? ` · เกินรายรับ (ต้องหาเพิ่ม ${mask(`฿${baht(cashflow.shortfallAmount)}`)})` : ''}`
                  : cashflow.totalOutflow > 0 || cashflow.totalIncome < 0
                    ? `ต้องหาเพิ่ม ${mask(`฿${baht(Math.abs(cashflow.netBalance))}`)} ในเดือน ${month}`
                    : `ยังไม่มีรายรับในเดือน ${month}`}
              </small>
            </div>
            <button type="button" className="btn-link" onClick={() => onNavigate('ledger')}>
              เปิดรายรับจ่าย →
            </button>
          </div>

          <div className="plan-progress-wrap">
            <div className="plan-progress-track" aria-hidden="true">
              <div
                className={`plan-progress-fill ${cashflow.isExpenseHigh ? 'is-high' : ''}`}
                style={{ width: `${cashflow.barWidth}%` }}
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

          {recentTxs.length === 0 && !(usePersonalCashflow && (data.payrollSummary || cashflow.pendingInstallments > 0)) ? (
            <div className="empty-state">
              <strong>ยังไม่มีรายการในเดือน {month}</strong>
              <small>บันทึกรายรับหรือรายจ่ายในแท็บ รายรับจ่าย ได้เลย</small>
            </div>
          ) : (
            <>
              <ul className="dash-tx-list">
                {usePersonalCashflow && data.payrollSummary && (
                  <li className="dash-tx-row">
                    <div className="due-meta">
                      <b>เงินเดือน + OT สุทธิ (รอบ {data.otCycle})</b>
                      <small className="text-muted">ดึงอัตโนมัติ · ไม่ต้องกรอกรายรับเอง</small>
                    </div>
                    <strong className={data.payrollSummary.netIncome >= 0 ? 'income' : 'expense'}>
                      {mask(formatBahtSigned(data.payrollSummary.netIncome))}
                    </strong>
                  </li>
                )}
                {usePersonalCashflow && cashflow.pendingInstallments > 0 && (
                  <li className="dash-tx-row">
                    <div className="due-meta">
                      <b>ค่างวด &amp; รายจ่ายประจำรอจ่าย ({pendingCommitmentLabels.length} รายการ)</b>
                      <small className="text-muted">
                        {pendingCommitmentLabels.slice(0, 2).join(', ')}
                        {pendingCommitmentLabels.length > 2
                          ? ` +${pendingCommitmentLabels.length - 2} รายการ`
                          : ''}
                      </small>
                    </div>
                    <strong className="expense">
                      {mask(`−฿${baht(cashflow.pendingInstallments)}`)}
                    </strong>
                  </li>
                )}
                {recentTxs.map((t) => (
                  <li key={t.id} className="dash-tx-row">
                    <div className="due-meta">
                      <b>{t.category_id ? (catMap.get(t.category_id) ?? 'ไม่ระบุหมวด') : 'ไม่ระบุหมวด'}</b>
                      <small className="text-muted">{t.occurred_on}{t.note ? ` · ${t.note}` : ''}</small>
                    </div>
                    <strong className={t.kind === 'income' ? 'income' : 'expense'}>
                      {mask(`${t.kind === 'income' ? '+' : '−'}฿${baht(Number(t.amount))}`)}
                    </strong>
                  </li>
                ))}
              </ul>
              {recentTxs.length === 0 && (
                <small className="text-muted">ยังไม่มีรายรับ/รายจ่ายอื่นที่บันทึกเพิ่มในสมุด</small>
              )}
            </>
          )}
        </article>
      </section>

      {payTarget && (
        <PayInstallmentModal
          target={payTarget}
          books={data.editableBooks}
          onClose={() => setPayTarget(null)}
          onConfirm={handlePayConfirm}
        />
      )}
    </div>
  )
}
