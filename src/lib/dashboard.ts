import { isInstallmentPaid, type PlanSummary } from './installments.ts'
import { toSatang } from './money.ts'
import { calculatePayrollSummary, cycleDateRange, cycleOfDate, cycleOfTimestamp, summarizeOt } from './ot.ts'
import { addMonthsYm, isRecurringSettled, recurringDueDateForMonth, type RecurringSummary } from './recurring.ts'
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

export type ChartRangePreset = 'actual' | '6m' | '12m' | 'custom'

export interface AnnualCashflowPoint {
  month: string
  monthIndex: number
  shortLabel: string
  axisLabel: string
  isForecast: boolean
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

/** แปลง YYYY-MM เป็นจำนวนเดือนรวมตั้งแต่ปี 0 เพื่อเปรียบเทียบ/คำนวณระยะห่าง */
export function ymToIndex(ym: string): number {
  const [y, m] = ym.split('-').map(Number)
  return y * 12 + (m - 1)
}

/** สร้างรายการ YYYY-MM ต่อเนื่องตั้งแต่ fromMonth ถึง toMonth (จำกัดสูงสุด maxMonths) */
export function enumerateMonths(fromMonth: string, toMonth: string, maxMonths = 24): string[] {
  const start = fromMonth <= toMonth ? fromMonth : toMonth
  const end = fromMonth <= toMonth ? toMonth : fromMonth
  const total = Math.min(Math.max(1, maxMonths), ymToIndex(end) - ymToIndex(start) + 1)
  return Array.from({ length: total }, (_, i) => addMonthsYm(start, i))
}

/**
 * ตรวจหาเดือนแรกที่เริ่มใช้งานจริง (ไม่ดึงย้อนไปตามงวดผ่อนย้อนหลังที่ paid_on != null && transaction_id == null)
 * เพื่อให้กราฟไม่แสดงเดือนก่อนเริ่มใช้งานเป็นเส้นตรงว่าง ๆ
 */
export function detectFirstTrackedMonth(input: {
  earliestTxMonth: string | null
  earliestOtStartAt: string | null
  earliestWorkDate: string | null
  cutoffDay: number
  planSummaries: Pick<PlanSummary, 'plan' | 'payments'>[]
  recurringSummaries: Pick<RecurringSummary, 'plan' | 'settlements'>[]
  includePersonalCashflow: boolean
  fallbackMonth: string
}): string {
  const candidates: string[] = []
  if (input.earliestTxMonth && /^\d{4}-\d{2}$/.test(input.earliestTxMonth)) {
    candidates.push(input.earliestTxMonth)
  }

  if (input.includePersonalCashflow) {
    if (input.earliestOtStartAt) {
      const cyc = cycleOfTimestamp(input.earliestOtStartAt, input.cutoffDay)
      if (/^\d{4}-\d{2}$/.test(cyc)) candidates.push(cyc)
    }
    if (input.earliestWorkDate && /^\d{4}-\d{2}-\d{2}$/.test(input.earliestWorkDate)) {
      candidates.push(cycleOfDate(input.earliestWorkDate, input.cutoffDay))
    }
    for (const { plan, settlements } of input.recurringSummaries) {
      if (plan.is_active && /^\d{4}-\d{2}$/.test(plan.start_month)) {
        candidates.push(plan.start_month)
      }
      for (const s of settlements) {
        if (s.transaction_id !== null && /^\d{4}-\d{2}$/.test(s.cycle_month)) {
          candidates.push(s.cycle_month)
        }
      }
    }
    for (const { payments } of input.planSummaries) {
      for (const p of payments) {
        // ข้ามงวดย้อนหลัง (paid_on มีค่าแต่ไม่ได้จ่ายลงสมุด) เพื่อไม่ดึงวันเริ่มกลับไปอดีต
        if (p.transaction_id === null && (p.paid_on ?? null) !== null) continue
        candidates.push(p.due_date.slice(0, 7))
      }
    }
  }

  if (candidates.length === 0) return input.fallbackMonth
  candidates.sort()
  return candidates[0]
}

/**
 * คำนวณช่วงเดือน [fromMonth..toMonth] ของกราฟตามตัวกรอง โดยไม่แสดงเดือนก่อน minStartMonth
 */
export function computeChartMonthWindow(input: {
  preset: ChartRangePreset
  selectedMonth: string
  todayMonth: string
  minStartMonth: string
  customFrom?: string
  customTo?: string
}): string[] {
  const { preset, selectedMonth, todayMonth, minStartMonth, customFrom, customTo } = input

  if (preset === 'custom') {
    const from = customFrom && /^\d{4}-\d{2}$/.test(customFrom) ? customFrom : minStartMonth
    const to = customTo && /^\d{4}-\d{2}$/.test(customTo) ? customTo : addMonthsYm(from, 5)
    return enumerateMonths(from, to, 24)
  }

  const anchor = selectedMonth > todayMonth ? selectedMonth : todayMonth
  const effectiveStart = minStartMonth <= anchor ? minStartMonth : anchor

  if (preset === 'actual') {
    const span = ymToIndex(anchor) - ymToIndex(effectiveStart) + 1
    const from = span > 24 ? addMonthsYm(anchor, -23) : effectiveStart
    return enumerateMonths(from, anchor, 24)
  }

  const targetLen = preset === '6m' ? 6 : 12
  const actualCount = ymToIndex(anchor) - ymToIndex(effectiveStart) + 1
  let from: string
  let to: string
  if (actualCount >= targetLen) {
    // เมื่อมีข้อมูลครบแล้ว ให้ยึดหน้าต่างย้อนหลังสิ้นสุดที่เดือนปัจจุบัน/ที่เลือก
    to = anchor
    from = addMonthsYm(to, -(targetLen - 1))
    if (from < effectiveStart) {
      from = effectiveStart
      to = addMonthsYm(from, targetLen - 1)
    }
  } else {
    // เมื่อเพิ่งเริ่มใช้ ให้เริ่มที่เดือนเริ่มใช้แล้วไล่ไปข้างหน้าจนครบ 6 หรือ 12 เดือน (ไม่แสดงเดือนก่อนเริ่ม)
    from = effectiveStart
    to = addMonthsYm(from, targetLen - 1)
  }
  return enumerateMonths(from, to, targetLen)
}

/**
 * สร้างชุดข้อมูลกราฟรายเดือนตามรายการเดือนที่กำหนด (รองรับทั้ง 1 เดือน, 6 เดือน, 12 เดือน และข้ามปี)
 * - กันนับซ้ำงวดผ่อน/บิลประจำที่จ่ายลงสมุดไปแล้ว (ตรวจจาก transaction_id === null)
 * - ระบุ isForecast สำหรับเดือนที่เกิน todayMonth เพื่อแสดงเป็นเส้นประคาดการณ์
 */
export function buildCashflowSeriesForMonths(input: {
  months: string[]
  todayMonth?: string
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
    months,
    todayMonth,
    yearTransactions,
    otSettings,
    salaryHistory,
    yearOtEntries,
    yearWorkDays,
    planSummaries,
    recurringSummaries,
    includePersonalCashflow,
  } = input

  if (months.length === 0) return []
  const monthIndexMap = new Map<string, number>()
  months.forEach((m, i) => monthIndexMap.set(m, i))

  const manualIncomeBySlot = new Array<number>(months.length).fill(0)
  const manualExpenseBySlot = new Array<number>(months.length).fill(0)
  for (const t of yearTransactions) {
    const slot = monthIndexMap.get(t.occurred_on.slice(0, 7))
    if (slot === undefined) continue
    const satang = toSatang(t.amount)
    if (t.kind === 'income') manualIncomeBySlot[slot] += satang
    else manualExpenseBySlot[slot] += satang
  }

  const commitmentBySlot = new Array<number>(months.length).fill(0)
  if (includePersonalCashflow) {
    for (const { payments } of planSummaries) {
      for (const p of payments) {
        if (p.transaction_id !== null) continue
        const slot = monthIndexMap.get(p.due_date.slice(0, 7))
        if (slot === undefined) continue
        commitmentBySlot[slot] += toSatang(p.amount)
      }
    }

    for (const { plan, settledMap } of recurringSummaries) {
      for (let slot = 0; slot < months.length; slot++) {
        const ym = months[slot]
        const settled = settledMap.get(ym)
        if (isRecurringSettled(settled)) {
          if (settled && settled.transaction_id === null) {
            commitmentBySlot[slot] += toSatang(settled.amount)
          }
        } else if (plan.is_active && ym >= plan.start_month) {
          commitmentBySlot[slot] += toSatang(plan.monthly_amount)
        }
      }
    }
  }

  const parsedEntries =
    includePersonalCashflow && otSettings
      ? yearOtEntries.map((entry) => ({ entry, ms: Date.parse(entry.start_at) }))
      : []

  const spansMultipleYears = months[0].slice(0, 4) !== months[months.length - 1].slice(0, 4)

  const points: AnnualCashflowPoint[] = []
  for (let slot = 0; slot < months.length; slot++) {
    const month = months[slot]
    const monthIdx = Number(month.slice(5, 7)) - 1
    const shortLabel = THAI_MONTHS_SHORT[monthIdx] ?? month.slice(5, 7)
    const shortYear = month.slice(2, 4)
    const showYear = spansMultipleYears && (slot === 0 || monthIdx === 0)
    const axisLabel = showYear ? `${shortLabel} ${shortYear}` : shortLabel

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

    const manualIncomeSatang = manualIncomeBySlot[slot]
    const manualExpenseSatang = manualExpenseBySlot[slot]
    const commitmentSatang = commitmentBySlot[slot]

    const totalIncomeSatang = autoSalarySatang + manualIncomeSatang
    const totalOutflowSatang = manualExpenseSatang + commitmentSatang
    const netBalanceSatang = totalIncomeSatang - totalOutflowSatang
    const shortfallSatang = netBalanceSatang < 0 ? Math.abs(netBalanceSatang) : 0

    points.push({
      month,
      monthIndex: monthIdx,
      shortLabel,
      axisLabel,
      isForecast: Boolean(todayMonth && month > todayMonth),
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

/** ตัวช่วยสร้างชุดข้อมูล 12 เดือน ม.ค.–ธ.ค. ของปีที่ระบุ */
export function buildAnnualCashflowSeries(input: {
  year: number
  todayMonth?: string
  yearTransactions: Pick<Transaction, 'kind' | 'amount' | 'occurred_on'>[]
  otSettings: OtSettings | null
  salaryHistory: SalaryHistoryItem[]
  yearOtEntries: OtEntry[]
  yearWorkDays: Pick<WorkDay, 'work_date'>[]
  planSummaries: Pick<PlanSummary, 'plan' | 'payments'>[]
  recurringSummaries: Pick<RecurringSummary, 'plan' | 'settledMap'>[]
  includePersonalCashflow: boolean
}): AnnualCashflowPoint[] {
  const months = Array.from(
    { length: 12 },
    (_, i) => `${input.year}-${String(i + 1).padStart(2, '0')}`,
  )
  return buildCashflowSeriesForMonths({ ...input, months })
}
