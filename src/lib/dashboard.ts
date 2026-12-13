import { isInstallmentPaid, type PlanSummary } from './installments.ts'
import { toSatang } from './money.ts'
import { calculatePayrollSummary, cycleDateRange, summarizeOt } from './ot.ts'
import { isRecurringSettled, recurringDueDateForMonth, type RecurringSummary } from './recurring.ts'
import type {
  Category,
  InstallmentPayment,
  InstallmentPlan,
  OtEntry,
  OtSettings,
  RecurringObligation,
  SalaryHistoryItem,
  Transaction,
  WorkDay,
} from './types.ts'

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

export const THAI_MONTHS_SHORT = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
] as const

export interface AnnualCashflowPoint {
  month: string
  monthIndex: number
  shortLabel: string
  income: number
  outflow: number
  shortfall: number
  netBalance: number
  otAmount: number
  autoSalaryNet: number
  manualIncome: number
  manualExpense: number
  commitmentOutflow: number
}

/**
 * สร้างชุดข้อมูลรายเดือนครบ 12 เดือน (ม.ค.–ธ.ค.) สำหรับกราฟรายรับ / รายจ่าย / หาเพิ่ม
 * - กันนับซ้ำงวดผ่อน/บิลประจำที่จ่ายลงสมุดไปแล้ว (ตรวจจาก transaction_id === null)
 * - รวมงวดที่จ่ายย้อนหลัง/จ่ายนอกสมุด และงวดตามกำหนดของแต่ละเดือน เพื่อให้เห็นภาระจริงทั้งปี
 */
export function buildAnnualCashflowSeries(input: {
  year: number
  yearTransactions: Pick<Transaction, 'kind' | 'amount' | 'occurred_on'>[]
  otSettings: OtSettings | null
  salaryHistory: SalaryHistoryItem[]
  yearOtEntries: OtEntry[]
  yearWorkDays: Pick<WorkDay, 'work_date'>[]
  planSummaries: Pick<PlanSummary, 'plan' | 'payments'>[]
  recurringSummaries: Pick<RecurringSummary, 'plan' | 'settledMap'>[]
  includePersonalCashflow: boolean
}): AnnualCashflowPoint[] {
  const {
    year,
    yearTransactions,
    otSettings,
    salaryHistory,
    yearOtEntries,
    yearWorkDays,
    planSummaries,
    recurringSummaries,
    includePersonalCashflow,
  } = input

  const manualIncomeByMonth = new Array<number>(12).fill(0)
  const manualExpenseByMonth = new Array<number>(12).fill(0)
  const yearPrefix = `${year}-`

  for (const t of yearTransactions) {
    if (!t.occurred_on.startsWith(yearPrefix)) continue
    const idx = Number(t.occurred_on.slice(5, 7)) - 1
    if (idx < 0 || idx > 11) continue
    const satang = toSatang(t.amount)
    if (t.kind === 'income') manualIncomeByMonth[idx] += satang
    else manualExpenseByMonth[idx] += satang
  }

  const commitmentByMonth = new Array<number>(12).fill(0)
  if (includePersonalCashflow) {
    for (const { payments } of planSummaries) {
      for (const p of payments) {
        if (p.transaction_id !== null) continue
        if (!p.due_date.startsWith(yearPrefix)) continue
        const idx = Number(p.due_date.slice(5, 7)) - 1
        if (idx < 0 || idx > 11) continue
        commitmentByMonth[idx] += toSatang(p.amount)
      }
    }

    for (const { plan, settledMap } of recurringSummaries) {
      for (let idx = 0; idx < 12; idx++) {
        const ym = `${year}-${String(idx + 1).padStart(2, '0')}`
        const settled = settledMap.get(ym)
        if (isRecurringSettled(settled)) {
          if (settled && settled.transaction_id === null) {
            commitmentByMonth[idx] += toSatang(settled.amount)
          }
        } else if (plan.is_active && ym >= plan.start_month) {
          commitmentByMonth[idx] += toSatang(plan.monthly_amount)
        }
      }
    }
  }

  const parsedEntries =
    includePersonalCashflow && otSettings
      ? yearOtEntries.map((entry) => ({ entry, ms: Date.parse(entry.start_at) }))
      : []

  const points: AnnualCashflowPoint[] = []
  for (let idx = 0; idx < 12; idx++) {
    const month = `${year}-${String(idx + 1).padStart(2, '0')}`
    let autoSalarySatang = 0
    let otAmount = 0

    if (includePersonalCashflow && otSettings) {
      const range = cycleDateRange(month, otSettings.cutoff_day)
      const fromMs = Date.parse(range.fromAt)
      const toMs = Date.parse(range.toAt)
      const cycleEntries: OtEntry[] = []
      for (const item of parsedEntries) {
        if (item.ms >= fromMs && item.ms < toMs) cycleEntries.push(item.entry)
      }
      const cycleWorkDays = yearWorkDays.filter(
        (w) => w.work_date >= range.from && w.work_date <= range.to,
      )
      const payroll = calculatePayrollSummary({
        settings: otSettings,
        entries: cycleEntries,
        cycleEndDate: range.to,
        salaryHistory,
        workDays: cycleWorkDays,
        daysMode: 'logged',
      })
      autoSalarySatang = toSatang(payroll.netIncome)
      otAmount = summarizeOt(cycleEntries).totalAmount
    }

    const manualIncomeSatang = manualIncomeByMonth[idx]
    const manualExpenseSatang = manualExpenseByMonth[idx]
    const commitmentSatang = commitmentByMonth[idx]

    const totalIncomeSatang = autoSalarySatang + manualIncomeSatang
    const totalOutflowSatang = manualExpenseSatang + commitmentSatang
    const netBalanceSatang = totalIncomeSatang - totalOutflowSatang
    const shortfallSatang = netBalanceSatang < 0 ? Math.abs(netBalanceSatang) : 0

    points.push({
      month,
      monthIndex: idx,
      shortLabel: THAI_MONTHS_SHORT[idx],
      income: Math.max(0, totalIncomeSatang) / 100,
      outflow: totalOutflowSatang / 100,
      shortfall: shortfallSatang / 100,
      netBalance: netBalanceSatang / 100,
      otAmount,
      autoSalaryNet: autoSalarySatang / 100,
      manualIncome: manualIncomeSatang / 100,
      manualExpense: manualExpenseSatang / 100,
      commitmentOutflow: commitmentSatang / 100,
    })
  }

  return points
}
