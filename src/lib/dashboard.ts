import { isInstallmentPaid, type PlanSummary } from './installments.ts'
import { toSatang } from './money.ts'
import { isRecurringSettled, recurringDueDateForMonth, type RecurringSummary } from './recurring.ts'
import type { Category, InstallmentPayment, InstallmentPlan, RecurringObligation, Transaction } from './types.ts'

export interface CategoryBreakdownItem {
  categoryId: string
  name: string
  amount: number
  pct: number
}

/** จัดอันดับหมวดรายจ่ายสูงสุดประจำเดือนด้วยเลขสตางค์ */
export function topExpenseCategories(
  rows: Pick<Transaction, 'kind' | 'category_id' | 'amount'>[],
  categories: Pick<Category, 'id' | 'name'>[],
  limit = 4,
): CategoryBreakdownItem[] {
  const catNames = new Map(categories.map((c) => [c.id, c.name]))
  const totals = new Map<string, number>()
  let allExpenseSatang = 0

  for (const r of rows) {
    if (r.kind !== 'expense') continue
    const satang = toSatang(r.amount)
    allExpenseSatang += satang
    const key = r.category_id ?? 'none'
    totals.set(key, (totals.get(key) ?? 0) + satang)
  }

  if (allExpenseSatang <= 0) return []

  return Array.from(totals.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([key, satang]) => ({
      categoryId: key,
      name: key === 'none' ? 'ไม่ระบุหมวด' : (catNames.get(key) ?? 'ไม่ระบุ'),
      amount: satang / 100,
      pct: Math.round((satang / allExpenseSatang) * 100),
    }))
}

export interface MonthPendingInstallment {
  plan: InstallmentPlan
  payment: InstallmentPayment
  isOverduePrior: boolean
}

export interface MonthInstallmentsSummary {
  dueInMonthAmount: number
  dueInMonthCount: number
  overduePriorAmount: number
  overduePriorCount: number
  totalPendingAmount: number
  pendingItems: MonthPendingInstallment[]
}

/**
 * สรุปภาระงวดผ่อนชำระที่ยังไม่จ่ายสำหรับเดือนที่เลือก (คำนวณเป็นสตางค์)
 * - เดือนปัจจุบัน: รวมงวดที่ครบกำหนดในเดือนนี้ + งวดค้างจากเดือนก่อนหน้า
 * - เดือนอื่น: รวมเฉพาะงวดที่ครบกำหนดในเดือนนั้น
 */
export function summarizeMonthInstallments(
  summaries: Pick<PlanSummary, 'plan' | 'payments'>[],
  month: string,
  todayYmd: string,
): MonthInstallmentsSummary {
  const currentMonth = todayYmd.slice(0, 7)
  const includeOverduePrior = month === currentMonth
  let dueInMonthSatang = 0
  let dueInMonthCount = 0
  let overduePriorSatang = 0
  let overduePriorCount = 0
  const pendingItems: MonthPendingInstallment[] = []

  for (const { plan, payments } of summaries) {
    for (const payment of payments) {
      if (isInstallmentPaid(payment)) continue
      const dueMonth = payment.due_date.slice(0, 7)
      const isDueInMonth = dueMonth === month
      const isOverduePrior = includeOverduePrior && dueMonth < month
      if (!isDueInMonth && !isOverduePrior) continue

      const satang = toSatang(payment.amount)
      if (isDueInMonth) {
        dueInMonthCount++
        dueInMonthSatang += satang
      } else {
        overduePriorCount++
        overduePriorSatang += satang
      }
      pendingItems.push({ plan, payment, isOverduePrior })
    }
  }

  pendingItems.sort(
    (a, b) =>
      a.payment.due_date.localeCompare(b.payment.due_date) ||
      a.payment.seq - b.payment.seq ||
      a.plan.title.localeCompare(b.plan.title),
  )

  return {
    dueInMonthAmount: dueInMonthSatang / 100,
    dueInMonthCount,
    overduePriorAmount: overduePriorSatang / 100,
    overduePriorCount,
    totalPendingAmount: (dueInMonthSatang + overduePriorSatang) / 100,
    pendingItems,
  }
}

export interface MonthPendingRecurring {
  plan: RecurringObligation
  cycleMonth: string
  dueDate: string
  amount: number
  isOverduePrior: boolean
}

export interface MonthRecurringSummary {
  dueInMonthAmount: number
  dueInMonthCount: number
  overduePriorAmount: number
  overduePriorCount: number
  totalPendingAmount: number
  pendingItems: MonthPendingRecurring[]
}

/**
 * สรุปรายการจ่ายประจำ (ไม่มีกำหนดจบ) ที่ยังไม่จ่ายสำหรับเดือนที่เลือก
 * - เดือนปัจจุบัน: รวมเดือนนี้ + เดือนค้างก่อนหน้า (ตั้งแต่ start_month)
 * - เดือนอื่น: รวมเฉพาะรายการที่เปิดใช้งานและเดือนที่เลือก >= start_month (ถ้ายังไม่จ่าย)
 */
export function summarizeMonthRecurring(
  summaries: Pick<RecurringSummary, 'plan' | 'settledMap' | 'unpaidDueItems'>[],
  month: string,
  todayYmd: string,
): MonthRecurringSummary {
  const currentMonth = todayYmd.slice(0, 7)
  const includeOverduePrior = month === currentMonth
  let dueInMonthSatang = 0
  let dueInMonthCount = 0
  let overduePriorSatang = 0
  let overduePriorCount = 0
  const pendingItems: MonthPendingRecurring[] = []

  for (const { plan, settledMap } of summaries) {
    if (!plan.is_active) continue
    const amount = Number(plan.monthly_amount)
    const satang = toSatang(amount)

    if (includeOverduePrior) {
      let cursor = plan.start_month
      for (let guard = 0; guard < 1200 && cursor <= month; guard++) {
        if (!isRecurringSettled(settledMap.get(cursor))) {
          const isDueInMonth = cursor === month
          if (isDueInMonth) {
            dueInMonthCount++
            dueInMonthSatang += satang
          } else {
            overduePriorCount++
            overduePriorSatang += satang
          }
          pendingItems.push({
            plan,
            cycleMonth: cursor,
            dueDate: recurringDueDateForMonth(cursor, plan.due_day),
            amount,
            isOverduePrior: !isDueInMonth,
          })
        }
        const [y, m] = cursor.split('-').map(Number)
        const nextTotal = y * 12 + m
        cursor = `${Math.floor(nextTotal / 12)}-${String((nextTotal % 12) + 1).padStart(2, '0')}`
      }
    } else if (month >= plan.start_month && !isRecurringSettled(settledMap.get(month))) {
      dueInMonthCount++
      dueInMonthSatang += satang
      pendingItems.push({
        plan,
        cycleMonth: month,
        dueDate: recurringDueDateForMonth(month, plan.due_day),
        amount,
        isOverduePrior: false,
      })
    }
  }

  pendingItems.sort(
    (a, b) => a.dueDate.localeCompare(b.dueDate) || a.plan.title.localeCompare(b.plan.title),
  )

  return {
    dueInMonthAmount: dueInMonthSatang / 100,
    dueInMonthCount,
    overduePriorAmount: overduePriorSatang / 100,
    overduePriorCount,
    totalPendingAmount: (dueInMonthSatang + overduePriorSatang) / 100,
    pendingItems,
  }
}

export interface MonthlyCashflowSummary {
  autoSalaryNet: number
  manualIncome: number
  totalIncome: number
  manualExpense: number
  pendingInstallments: number
  totalOutflow: number
  netBalance: number
  shortfallAmount: number
  rawExpenseRatio: number
  barWidth: number
  incomeBarPct: number
  outflowBarPct: number
  isExpenseHigh: boolean
}

/** รวมกระแสเงินสดประจำเดือน (เงินเดือน+OT สุทธิ + รายรับอื่น − รายจ่าย − ค่างวดรอจ่าย) เป็นสตางค์ */
export function summarizeMonthlyCashflow(input: {
  ledgerIncome: number
  ledgerExpense: number
  autoSalaryNet: number
  unpaidInstallments: number
  includeAutoSalary: boolean
  includeInstallments: boolean
}): MonthlyCashflowSummary {
  const autoSalarySatang = input.includeAutoSalary ? toSatang(input.autoSalaryNet) : 0
  const manualIncomeSatang = toSatang(input.ledgerIncome)
  const totalIncomeSatang = autoSalarySatang + manualIncomeSatang
  const manualExpenseSatang = toSatang(input.ledgerExpense)
  const installmentsSatang = input.includeInstallments ? toSatang(input.unpaidInstallments) : 0
  const totalOutflowSatang = manualExpenseSatang + installmentsSatang
  const netBalanceSatang = totalIncomeSatang - totalOutflowSatang
  const shortfallAmount = netBalanceSatang < 0 ? Math.abs(netBalanceSatang) / 100 : 0

  const hasPositiveIncome = totalIncomeSatang > 0
  const rawExpenseRatio = hasPositiveIncome
    ? Math.round((totalOutflowSatang / totalIncomeSatang) * 100)
    : 0
  const barWidth = hasPositiveIncome
    ? Math.min(100, Math.max(0, rawExpenseRatio))
    : totalOutflowSatang > 0
      ? 100
      : 0
  const maxFlowSatang = Math.max(Math.max(0, totalIncomeSatang), Math.max(0, totalOutflowSatang))
  const incomeBarPct = maxFlowSatang > 0 ? Math.round((Math.max(0, totalIncomeSatang) / maxFlowSatang) * 100) : 0
  const outflowBarPct = maxFlowSatang > 0 ? Math.round((Math.max(0, totalOutflowSatang) / maxFlowSatang) * 100) : 0
  const isExpenseHigh = netBalanceSatang < 0 || (hasPositiveIncome ? rawExpenseRatio >= 90 : totalOutflowSatang > 0)

  return {
    autoSalaryNet: autoSalarySatang / 100,
    manualIncome: manualIncomeSatang / 100,
    totalIncome: totalIncomeSatang / 100,
    manualExpense: manualExpenseSatang / 100,
    pendingInstallments: installmentsSatang / 100,
    totalOutflow: totalOutflowSatang / 100,
    netBalance: netBalanceSatang / 100,
    shortfallAmount,
    rawExpenseRatio,
    barWidth,
    incomeBarPct,
    outflowBarPct,
    isExpenseHigh,
  }
}
