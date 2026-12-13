import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import {
  buildCashflowSeriesForMonths,
  computeChartMonthWindow,
  detectFirstTrackedMonth,
  summarizeMonthlyCashflow,
  topExpenseCategories,
  type ChartRangePreset,
} from '../../lib/dashboard'
import { todayBangkok } from '../../lib/date'
import { diffYmdDays } from '../../lib/installments'
import { baht, formatBaht, formatBahtSigned, toSatang } from '../../lib/money'
import { addMonthsYm } from '../../lib/recurring'
import { ROLE_LABEL } from '../../lib/sharing'
import * as instApi from '../installments/api'
import PayInstallmentModal, { type PayModalTarget } from '../installments/PayInstallmentModal'
import { MonthPickerField } from '../layout/DateTimeFields'
import type { TabId } from '../layout/nav'
import AnnualCashflowChart from './AnnualCashflowChart'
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

function EyeIcon({ hidden }: { hidden: boolean }) {
  return hidden ? (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  ) : (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M17.94 17.94A10.9 10.9 0 0 1 12 19c-7 0-11-7-11-7a21.8 21.8 0 0 1 5.06-5.94M9.9 4.24A10.9 10.9 0 0 1 12 4c7 0 11 7 11 7a21.8 21.8 0 0 1-2.16 3.19" />
      <path d="M1 1l22 22" />
    </svg>
  )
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
  const [chartPreset, setChartPreset] = useState<ChartRangePreset>('6m')
  const [chartStartOverride, setChartStartOverride] = useState<string | null>(null)
  const [customRange, setCustomRange] = useState<{ from: string; to: string } | null>(null)
  const [extraFetchRange, setExtraFetchRange] = useState<{ fromMonth: string; toMonth: string } | undefined>(undefined)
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
      const snap = await loadDashboard(user.id, month, activeBookId, extraFetchRange)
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
  }, [user.id, month, activeBookId, booksVersion, onSelectBook, extraFetchRange])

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

  const usePersonalCashflow = data !== null && !data.isSharedBook && includePersonalCashflow
  const todayMonth = data ? data.today.slice(0, 7) : month
  const autoStartMonth = useMemo(() => {
    if (!data) return month
    return detectFirstTrackedMonth({
      earliestTxMonth: data.earliestTxMonth,
      earliestOtStartAt: data.earliestOtStartAt,
      earliestWorkDate: data.earliestWorkDate,
      cutoffDay: data.otSettings?.cutoff_day ?? 20,
      planSummaries: data.planSummaries,
      recurringSummaries: data.recurringSummaries,
      includePersonalCashflow: usePersonalCashflow,
      fallbackMonth: month,
    })
  }, [data, usePersonalCashflow, month])

  const effectiveStartMonth = chartStartOverride ?? autoStartMonth
  const effectiveCustomFrom = customRange?.from ?? effectiveStartMonth
  const effectiveCustomTo = customRange?.to ?? addMonthsYm(effectiveStartMonth, 5)

  const chartMonths = useMemo(() => {
    return computeChartMonthWindow({
      preset: chartPreset,
      selectedMonth: month,
      todayMonth,
      minStartMonth: effectiveStartMonth,
      customFrom: effectiveCustomFrom,
      customTo: effectiveCustomTo,
    })
  }, [chartPreset, month, todayMonth, effectiveStartMonth, effectiveCustomFrom, effectiveCustomTo])

  const annualSeries = useMemo(() => {
    if (!data) return []
    return buildCashflowSeriesForMonths({
      months: chartMonths,
      todayMonth,
      yearTransactions: data.yearTransactions,
      otSettings: data.otSettings,
      salaryHistory: data.salaryHistory,
      yearOtEntries: data.yearOtEntries,
      yearWorkDays: data.yearWorkDays,
      planSummaries: data.planSummaries,
      recurringSummaries: data.recurringSummaries,
      includePersonalCashflow: usePersonalCashflow,
    })
  }, [data, chartMonths, todayMonth, usePersonalCashflow])

  // หากผู้ใช้เลือกช่วงกำหนดเองที่อยู่นอกหน้าต่างข้อมูลที่โหลดไว้ ให้โหลดขยายช่วงอัตโนมัติ
  useEffect(() => {
    if (!data || chartMonths.length === 0) return
    const needFrom = chartMonths[0]
    const needTo = chartMonths[chartMonths.length - 1]
    if (needFrom >= data.loadedFromMonth && needTo <= data.loadedToMonth) return
    setExtraFetchRange((prev) => {
      if (prev && prev.fromMonth <= needFrom && prev.toMonth >= needTo) return prev
      return { fromMonth: needFrom, toMonth: needTo }
    })
  }, [data, chartMonths])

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
                setChartStartOverride(null)
                setCustomRange(null)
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

        <div className="dash-toolbar-actions">
          {loading && <small className="text-muted" role="status">กำลังอัปเดต…</small>}
          {hasAutoSource && (
            <button
              type="button"
              className={`btn-chip ${includePersonalCashflow ? 'active' : ''}`}
              aria-pressed={includePersonalCashflow}
              onClick={() => setIncludePersonalCashflow((v) => !v)}
            >
              รวมเงินเดือน+ค่างวด
            </button>
          )}
          <button
            type="button"
            className="btn-outline btn-sm dash-btn-icon"
            aria-pressed={hideNumbers}
            onClick={() => setHideNumbers((v) => !v)}
          >
            <EyeIcon hidden={hideNumbers} />
            <span>{hideNumbers ? 'แสดงตัวเลข' : 'ซ่อนตัวเลข'}</span>
          </button>
          <button
            type="button"
            className="btn-outline btn-sm"
            onClick={() => onNavigate('settings')}
          >
            สำรอง &amp; แชร์
          </button>
        </div>
      </section>

      {error && <p className="error-banner" role="alert">เกิดข้อผิดพลาด: {error}</p>}
      {notice && (
        <div className="success-banner dash-notice" role="status">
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

      <section className="dash-hero-grid" aria-label="สรุปสถานะการเงินประจำเดือน">
        <article className={`card dash-hero ${cashflow.netBalance >= 0 ? 'is-positive' : 'is-negative'}`}>
          <div className="dash-hero-head">
            <span className="summary-label">
              <i className={`dot ${cashflow.netBalance >= 0 ? 'in' : 'out'}`} aria-hidden="true" />
              คงเหลือเดือน {month}
            </span>
            {cashflow.shortfallAmount > 0 ? (
              <span className="due-pill is-overdue">
                ต้องหาเพิ่ม {mask(`฿${baht(cashflow.shortfallAmount)}`)}
              </span>
            ) : hasPositiveIncome ? (
              <span className="due-pill is-paid">ใช้ไป {cashflow.rawExpenseRatio}%</span>
            ) : null}
          </div>

          <strong className={`dash-hero-value ${cashflow.netBalance >= 0 ? 'income' : 'expense'}`}>
            {mask(formatBaht(cashflow.netBalance))}
          </strong>

          <div className="dash-compare" aria-label="เปรียบเทียบรายรับและรายจ่าย">
            <div className="dash-compare-row">
              <span className="dash-compare-label">รายรับรวม</span>
              <div className="dash-compare-track" aria-hidden="true">
                <div className="dash-compare-fill is-in" style={{ width: `${cashflow.incomeBarPct}%` }} />
              </div>
              <strong className="income dash-compare-val">{mask(formatBaht(cashflow.totalIncome))}</strong>
            </div>
            <div className="dash-compare-row">
              <span className="dash-compare-label">
                {usePersonalCashflow && cashflow.pendingInstallments > 0 ? 'รายจ่าย+ผ่อน' : 'รายจ่ายรวม'}
              </span>
              <div className="dash-compare-track" aria-hidden="true">
                <div
                  className={`dash-compare-fill ${cashflow.isExpenseHigh ? 'is-out' : 'is-neutral'}`}
                  style={{ width: `${cashflow.outflowBarPct}%` }}
                />
              </div>
              <strong className={`dash-compare-val ${cashflow.outflowBarPct > 0 ? 'expense' : ''}`}>
                {mask(`฿${baht(cashflow.totalOutflow)}`)}
              </strong>
            </div>
          </div>

          {(usePersonalCashflow || ledger.income > 0 || ledger.expense > 0) && (
            <div className="dash-hero-meta">
              {usePersonalCashflow && data.payrollSummary && (
                <span className="dash-meta-item">
                  เงินเดือน+OT <strong className="income">{mask(formatBaht(cashflow.autoSalaryNet))}</strong>
                </span>
              )}
              {ledger.income > 0 && (
                <span className="dash-meta-item">
                  รายรับสมุด <strong className="income">{mask(`฿${baht(ledger.income)}`)}</strong>
                </span>
              )}
              {ledger.expense > 0 && (
                <span className="dash-meta-item">
                  จ่ายสมุด <strong>{mask(`฿${baht(ledger.expense)}`)}</strong>
                </span>
              )}
              {usePersonalCashflow && cashflow.pendingInstallments > 0 && (
                <span className="dash-meta-item">
                  ผ่อนรอจ่าย <strong className="expense">{mask(`฿${baht(cashflow.pendingInstallments)}`)}</strong>
                </span>
              )}
            </div>
          )}
        </article>

        <div className="dash-hero-trio">
          <article className="card dash-mini-card">
            <div className="dash-mini-meta">
              <span className="summary-label"><i className="dot bal" aria-hidden="true" />OT รอบ {data.otCycle || month}</span>
              {data.otSummary && data.payrollSummary ? (
                <small className={data.payrollSummary.netIncome < 0 ? 'expense' : 'text-muted'}>
                  {data.otSummary.totalHours.toFixed(2)} ชม. (สุทธิ {mask(formatBaht(data.payrollSummary.netIncome))})
                </small>
              ) : (
                <button type="button" className="btn-link left-link" onClick={() => onNavigate('settings')}>
                  ตั้งค่าเงินเดือน / OT
                </button>
              )}
            </div>
            <strong className={`dash-mini-val ${data.otSummary ? 'income' : 'text-muted'}`}>
              {data.otSummary ? mask(`฿${baht(data.otSummary.totalAmount)}`) : 'ยังไม่ตั้งค่า'}
            </strong>
          </article>

          <article className="card dash-mini-card">
            <div className="dash-mini-meta">
              <span className="summary-label"><i className="dot out" aria-hidden="true" />ภาระผ่อนคงเหลือ</span>
              <small className="text-muted">
                ผ่อน {data.allInstallmentStats.activeCount} แผน
                {activeRecurringCount > 0 ? ` / ประจำ ${activeRecurringCount}` : ''}
                {` (ค้าง ${combinedOverdueCount})`}
              </small>
            </div>
            <strong className={`dash-mini-val ${data.combinedRemainingDebt > 0 ? 'expense' : ''}`}>
              {mask(`฿${baht(data.combinedRemainingDebt)}`)}
            </strong>
          </article>

          <article className="card dash-mini-card is-wide">
            <div className="dash-mini-meta">
              <span className="summary-label">งวดถัดไปที่ครบกำหนด</span>
              {data.nextUpcomingPayment && nextDueDelta !== null ? (
                <small className={nextDueDelta < 0 ? 'expense' : 'text-muted'}>
                  {data.nextUpcomingPayment.kind === 'installment'
                    ? data.nextUpcomingPayment.plan.title
                    : `${data.nextUpcomingPayment.item.plan.title} (${data.nextUpcomingPayment.item.cycleMonth})`}
                  {` (${dueText(nextDueDelta)} / ${data.nextUpcomingPayment.dueDate})`}
                </small>
              ) : (
                <small className="text-muted">ยังไม่มีงวดผ่อนหรือบิลประจำที่ต้องจ่าย</small>
              )}
            </div>
            <strong className={`dash-mini-val ${nextDueDelta !== null && nextDueDelta < 0 ? 'expense' : ''}`}>
              {data.nextUpcomingPayment
                ? mask(
                    `฿${baht(
                      data.nextUpcomingPayment.kind === 'installment'
                        ? Number(data.nextUpcomingPayment.payment.amount)
                        : data.nextUpcomingPayment.item.amount,
                    )}`,
                  )
                : mask('฿0.00')}
            </strong>
          </article>
        </div>
      </section>

      <section className="dash-panels">
        <article className="card dash-panel">
          <div className="form-title">
            <div>
              <h2>งวดผ่อนค้างชำระ &amp; ใกล้ครบกำหนด (14 วัน)</h2>
              <small className="text-muted">
                ค้าง {combinedOverdueCount} รายการ / ครบใน 14 วัน {combinedDueSoonCount} รายการ
              </small>
            </div>
            <button type="button" className="btn-link" onClick={() => onNavigate('installments')}>
              ดูทั้งหมด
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
                  <div className="due-main">
                    <div className="row wrap">
                      <strong>{item.title}</strong>
                      <span className="badge">{item.badge}</span>
                    </div>
                    <div className="due-sub">
                      <span className={`due-pill ${item.status === 'overdue' ? 'is-overdue' : 'is-soon'}`}>
                        {dueText(item.daysDelta)}
                      </span>
                      <small className="text-muted nowrap">ครบกำหนด {item.dueDate}</small>
                    </div>
                  </div>
                  <strong className="tx-amount expense due-amt">
                    {mask(`฿${baht(item.amount)}`)}
                  </strong>
                  <button
                    type="button"
                    className="btn-primary btn-sm due-btn"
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
                  ? `ใช้ไป ${cashflow.rawExpenseRatio}% ของรายรับในเดือน ${month}${cashflow.shortfallAmount > 0 ? ` — เกินรายรับ ${mask(`฿${baht(cashflow.shortfallAmount)}`)}` : ''}`
                  : cashflow.totalOutflow > 0 || cashflow.totalIncome < 0
                    ? `ต้องหาเพิ่ม ${mask(`฿${baht(Math.abs(cashflow.netBalance))}`)} ในเดือน ${month}`
                    : `ยังไม่มีรายรับในเดือน ${month}`}
              </small>
            </div>
            <button type="button" className="btn-link" onClick={() => onNavigate('ledger')}>
              เปิดรายรับจ่าย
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
                  <div className="dash-cat-meta">
                    <span>{c.name} ({c.pct}%)</span>
                    <div className="dash-cat-track" aria-hidden="true">
                      <div className="dash-cat-fill" style={{ width: `${c.pct}%` }} />
                    </div>
                  </div>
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
                      <small className="text-muted">ดึงจากข้อมูลเงินเดือนและ OT อัตโนมัติ</small>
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
                          ? ` +อีก ${pendingCommitmentLabels.length - 2} รายการ`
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
                      <small className="text-muted">{t.occurred_on}{t.note ? ` — ${t.note}` : ''}</small>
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

      <AnnualCashflowChart
        todayMonth={todayMonth}
        selectedMonth={month}
        series={annualSeries}
        preset={chartPreset}
        autoStartMonth={autoStartMonth}
        effectiveStartMonth={effectiveStartMonth}
        hasCustomStart={chartStartOverride !== null}
        customFrom={effectiveCustomFrom}
        customTo={effectiveCustomTo}
        hideNumbers={hideNumbers}
        includePersonalCashflow={usePersonalCashflow}
        isSharedBook={data.isSharedBook}
        onPresetChange={(next) => {
          if (next === 'custom' && !customRange && chartMonths.length > 0) {
            setCustomRange({
              from: chartMonths[0],
              to: chartMonths[chartMonths.length - 1],
            })
          }
          setChartPreset(next)
        }}
        onStartMonthChange={(next) => setChartStartOverride(next)}
        onCustomRangeChange={(from, to) => setCustomRange({ from, to })}
        onSelectMonth={(next) => {
          if (next === month) return
          setNotice(null)
          setMonth(next)
        }}
      />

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
