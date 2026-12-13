import {
  summarizeMonthInstallments,
  summarizeMonthRecurring,
  type MonthInstallmentsSummary,
  type MonthRecurringSummary,
} from '../../lib/dashboard'
import { todayBangkok } from '../../lib/date'
import {
  collectDuePayments,
  summarizeAllPlans,
  summarizePlan,
  type AllPlansSummary,
  type DuePaymentItem,
  type PlanSummary,
} from '../../lib/installments'
import { summarize, toSatang } from '../../lib/money'
import { type PayrollSummary, type summarizeOt } from '../../lib/ot'
import {
  collectRecurringDueItems,
  summarizeRecurringPlan,
  type RecurringCycleItem,
  type RecurringSummary,
} from '../../lib/recurring'
import type {
  BookOption,
  Category,
  InstallmentPayment,
  InstallmentPlan,
  OtEntry,
  OtSettings,
  SalaryHistoryItem,
  Transaction,
  WorkDay,
} from '../../lib/types'
import * as instApi from '../installments/api'
import * as ledgerApi from '../ledger/api'
import * as otApi from '../ot/api'
import * as sharingApi from '../sharing/api'

export interface DashboardSnapshot {
  today: string
  year: number
  books: BookOption[]
  activeBook: BookOption | null
  isSharedBook: boolean
  editableBooks: BookOption[]
  categories: Category[]
  transactions: Transaction[]
  yearTransactions: Transaction[]
  ledgerSummary: { income: number; expense: number; balance: number }
  otSettings: OtSettings | null
  salaryHistory: SalaryHistoryItem[]
  yearOtEntries: OtEntry[]
  yearWorkDays: WorkDay[]
  otCycle: string
  otRange: { from: string; to: string } | null
  otEntries: OtEntry[]
  otSummary: ReturnType<typeof summarizeOt> | null
  otWorkedDays: number
  payrollSummary: PayrollSummary | null
  planSummaries: PlanSummary[]
  allInstallmentStats: AllPlansSummary
  monthInstallments: MonthInstallmentsSummary
  duePayments: DuePaymentItem[]
  recurringSummaries: RecurringSummary[]
  monthRecurring: MonthRecurringSummary
  recurringDueItems: RecurringCycleItem[]
  recurringDebtTotal: number
  combinedRemainingDebt: number
  nextUpcomingPayment:
    | { kind: 'installment'; plan: InstallmentPlan; payment: InstallmentPayment; dueDate: string }
    | { kind: 'recurring'; item: RecurringCycleItem; dueDate: string }
    | null
}

export async function loadDashboard(
  userId: string,
  month: string,
  preferredBookId?: string,
): Promise<DashboardSnapshot> {
  const today = todayBangkok()
  const year = Number(month.slice(0, 4)) || Number(today.slice(0, 4))
  const [books, editableBooks, annualPayroll, instData, recData] = await Promise.all([
    sharingApi.listBooks(userId),
    instApi.listEditableBooks(userId),
    otApi.loadAnnualPayrollData(userId, year, month),
    instApi.listPlansWithPayments(userId),
    instApi.listRecurringWithSettlements(userId),
  ])

  const activeBook =
    (preferredBookId ? books.find((b) => b.id === preferredBookId) : null) ?? books[0] ?? null

  const yearFrom = `${year}-01-01`
  const yearTo = `${year + 1}-01-01`
  const [categories, yearTransactions, members] = activeBook
    ? await Promise.all([
        ledgerApi.listCategories(activeBook.id),
        ledgerApi.listTransactionsInRange(activeBook.id, yearFrom, yearTo),
        sharingApi.listBookMembers(activeBook.id),
      ])
    : [[], [], []]

  const transactions = yearTransactions.filter((t) => t.occurred_on.startsWith(month))
  const isSharedBook = Boolean(activeBook) && (members.length > 1 || activeBook.role !== 'owner')
  const ledgerSummary = summarize(transactions)

  const planSummaries = instData.plans.map((plan) =>
    summarizePlan(plan, instData.paymentsByPlan[plan.id] ?? [], today),
  )
  const allInstallmentStats = summarizeAllPlans(planSummaries, today, 14)
  const monthInstallments = summarizeMonthInstallments(planSummaries, month, today)
  const duePayments = collectDuePayments(planSummaries, today, 14)

  const recurringSummaries = recData.plans.map((plan) =>
    summarizeRecurringPlan(plan, recData.settlementsByPlan[plan.id] ?? [], today, 14),
  )
  const monthRecurring = summarizeMonthRecurring(recurringSummaries, month, today)
  const recurringDueItems = collectRecurringDueItems(recurringSummaries, today, 14)
  const recurringDebtSatang = recurringSummaries.reduce(
    (sum, s) => sum + toSatang(s.effectiveDebt),
    0,
  )
  const recurringDebtTotal = recurringDebtSatang / 100
  const combinedRemainingDebt =
    (toSatang(allInstallmentStats.totalRemainingAmount) + recurringDebtSatang) / 100

  let nextUpcomingPayment: DashboardSnapshot['nextUpcomingPayment'] = null
  for (const s of planSummaries) {
    if (!s.nextDue) continue
    if (!nextUpcomingPayment || s.nextDue.due_date < nextUpcomingPayment.dueDate) {
      nextUpcomingPayment = {
        kind: 'installment',
        plan: s.plan,
        payment: s.nextDue,
        dueDate: s.nextDue.due_date,
      }
    }
  }
  for (const s of recurringSummaries) {
    if (!s.nextDue) continue
    if (!nextUpcomingPayment || s.nextDue.dueDate < nextUpcomingPayment.dueDate) {
      nextUpcomingPayment = {
        kind: 'recurring',
        item: s.nextDue,
        dueDate: s.nextDue.dueDate,
      }
    }
  }

  return {
    today,
    year,
    books,
    activeBook,
    isSharedBook,
    editableBooks,
    categories,
    transactions,
    yearTransactions,
    ledgerSummary,
    otSettings: annualPayroll.settings,
    salaryHistory: annualPayroll.salaryHistory,
    yearOtEntries: annualPayroll.yearEntries,
    yearWorkDays: annualPayroll.yearWorkDays,
    otCycle: annualPayroll.cycle,
    otRange: annualPayroll.range,
    otEntries: annualPayroll.entries,
    otSummary: annualPayroll.otSummary,
    otWorkedDays: annualPayroll.workedDays,
    payrollSummary: annualPayroll.payroll,
    planSummaries,
    allInstallmentStats,
    monthInstallments,
    duePayments,
    recurringSummaries,
    monthRecurring,
    recurringDueItems,
    recurringDebtTotal,
    combinedRemainingDebt,
    nextUpcomingPayment,
  }
}
