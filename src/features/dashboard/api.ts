import { todayBangkok } from '../../lib/date'
import {
  collectDuePayments,
  summarizeAllPlans,
  summarizePlan,
  type AllPlansSummary,
  type DuePaymentItem,
  type PlanSummary,
} from '../../lib/installments'
import { summarize } from '../../lib/money'
import {
  calculatePayrollSummary,
  countTotalWorkedDays,
  cycleDateRange,
  cycleOfDate,
  summarizeOt,
  type PayrollSummary,
} from '../../lib/ot'
import type {
  BookOption,
  Category,
  InstallmentPayment,
  InstallmentPlan,
  OtEntry,
  OtSettings,
  Transaction,
  WorkDay,
} from '../../lib/types'
import * as instApi from '../installments/api'
import * as ledgerApi from '../ledger/api'
import * as otApi from '../ot/api'
import * as sharingApi from '../sharing/api'

export interface DashboardSnapshot {
  today: string
  books: BookOption[]
  activeBook: BookOption | null
  editableBooks: BookOption[]
  categories: Category[]
  transactions: Transaction[]
  ledgerSummary: { income: number; expense: number; balance: number }
  otSettings: OtSettings | null
  otCycle: string
  otRange: { from: string; to: string } | null
  otEntries: OtEntry[]
  otSummary: ReturnType<typeof summarizeOt> | null
  otWorkedDays: number
  payrollSummary: PayrollSummary | null
  planSummaries: PlanSummary[]
  allInstallmentStats: AllPlansSummary
  duePayments: DuePaymentItem[]
  nextUpcomingPayment: { plan: InstallmentPlan; payment: InstallmentPayment } | null
}

export async function loadDashboard(
  userId: string,
  month: string,
  preferredBookId?: string,
): Promise<DashboardSnapshot> {
  const today = todayBangkok()
  const [books, editableBooks, otSettings, salaryHistory, instData] = await Promise.all([
    sharingApi.listBooks(userId),
    instApi.listEditableBooks(userId),
    otApi.getOtSettings(userId),
    otApi.listSalaryHistory(userId),
    instApi.listPlansWithPayments(userId),
  ])

  const activeBook =
    (preferredBookId ? books.find((b) => b.id === preferredBookId) : null) ?? books[0] ?? null

  const [categories, transactions] = activeBook
    ? await Promise.all([
        ledgerApi.listCategories(activeBook.id),
        ledgerApi.listTransactions(activeBook.id, month),
      ])
    : [[], []]

  const ledgerSummary = summarize(transactions)

  let otCycle = ''
  let otRange: { from: string; to: string } | null = null
  let otEntries: OtEntry[] = []
  let otWorkedDays = 0
  let otSummary: ReturnType<typeof summarizeOt> | null = null
  let payrollSummary: PayrollSummary | null = null

  if (otSettings) {
    otCycle = cycleOfDate(today, otSettings.cutoff_day)
    const range = cycleDateRange(otCycle, otSettings.cutoff_day)
    otRange = { from: range.from, to: range.to }
    let workDays: WorkDay[] = []
    ;[otEntries, workDays] = await Promise.all([
      otApi.listOtEntries(userId, range),
      otApi.listWorkDays(userId, { from: range.from, to: range.to }),
    ])
    otSummary = summarizeOt(otEntries)
    otWorkedDays = countTotalWorkedDays(otEntries, workDays)
    payrollSummary = calculatePayrollSummary({
      settings: otSettings,
      entries: otEntries,
      cycleEndDate: range.to,
      salaryHistory,
      workDays,
      daysMode: 'logged',
    })
  }

  const planSummaries = instData.plans.map((plan) =>
    summarizePlan(plan, instData.paymentsByPlan[plan.id] ?? [], today),
  )
  const allInstallmentStats = summarizeAllPlans(planSummaries, today, 14)
  const duePayments = collectDuePayments(planSummaries, today, 14)

  let nextUpcomingPayment: { plan: InstallmentPlan; payment: InstallmentPayment } | null = null
  for (const s of planSummaries) {
    if (!s.nextDue) continue
    if (!nextUpcomingPayment || s.nextDue.due_date < nextUpcomingPayment.payment.due_date) {
      nextUpcomingPayment = { plan: s.plan, payment: s.nextDue }
    }
  }

  return {
    today,
    books,
    activeBook,
    editableBooks,
    categories,
    transactions,
    ledgerSummary,
    otSettings,
    otCycle,
    otRange,
    otEntries,
    otSummary,
    otWorkedDays,
    payrollSummary,
    planSummaries,
    allInstallmentStats,
    duePayments,
    nextUpcomingPayment,
  }
}
