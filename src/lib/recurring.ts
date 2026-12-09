import { diffYmdDays } from './installments.ts'
import { toSatang } from './money.ts'
import type { RecurringObligation, RecurringSettlement } from './types.ts'

export function addMonthsYm(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number)
  const total = y * 12 + (m - 1) + delta
  const targetYear = Math.floor(total / 12)
  const targetMonth = (total % 12) + 1
  return `${targetYear}-${String(targetMonth).padStart(2, '0')}`
}

export function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + days))
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`
}

/** คำนวณวันครบกำหนดประจำเดือน YYYY-MM โดยจำกัดไม่เกินวันสุดท้ายของเดือนนั้น */
export function recurringDueDateForMonth(month: string, dueDay: number): string {
  const [y, m] = month.split('-').map(Number)
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const clamped = Math.min(Math.max(1, Math.trunc(dueDay)), lastDay)
  return `${y}-${String(m).padStart(2, '0')}-${String(clamped).padStart(2, '0')}`
}

export function isRecurringSettled(
  row: Pick<RecurringSettlement, 'transaction_id' | 'paid_on'> | null | undefined,
): boolean {
  return Boolean(row && (row.transaction_id !== null || (row.paid_on ?? null) !== null))
}

export interface RecurringCycleItem {
  plan: RecurringObligation
  cycleMonth: string
  dueDate: string
  amount: number
  status: 'overdue' | 'due_soon' | 'upcoming'
  daysDelta: number
}

export interface RecurringSummary {
  plan: RecurringObligation
  settlements: RecurringSettlement[]
  settledMap: Map<string, RecurringSettlement>
  settledCount: number
  totalSettledAmount: number
  overdueCount: number
  overdueAmount: number
  unpaidDueItems: RecurringCycleItem[]
  nextDue: RecurringCycleItem | null
  effectiveDebt: number
}

/** สรุปภาระรายการจ่ายประจำที่ไม่มีวันสิ้นสุด ณ วันที่อ้างอิง */
export function summarizeRecurringPlan(
  plan: RecurringObligation,
  settlements: RecurringSettlement[],
  todayYmd: string,
  withinDays = 7,
): RecurringSummary {
  const sortedSettlements = [...settlements].sort((a, b) =>
    b.cycle_month.localeCompare(a.cycle_month),
  )
  const settledMap = new Map<string, RecurringSettlement>()
  let settledCount = 0
  let totalSettledSatang = 0

  for (const s of sortedSettlements) {
    settledMap.set(s.cycle_month, s)
    if (isRecurringSettled(s)) {
      settledCount++
      totalSettledSatang += toSatang(s.amount)
    }
  }

  const currentMonth = todayYmd.slice(0, 7)
  const amount = Number(plan.monthly_amount)
  const amountSatang = toSatang(amount)
  const unpaidDueItems: RecurringCycleItem[] = []
  let overdueCount = 0
  let overdueSatang = 0

  if (plan.is_active) {
    let cursor = plan.start_month
    // สร้างรายการที่ยังไม่จ่ายตั้งแต่เดือนเริ่มนับจนถึงเดือนปัจจุบัน (กัน loop เกินจำเป็น)
    for (let guard = 0; guard < 1200 && cursor <= currentMonth; guard++) {
      const existing = settledMap.get(cursor)
      if (!isRecurringSettled(existing)) {
        const dueDate = recurringDueDateForMonth(cursor, plan.due_day)
        const daysDelta = diffYmdDays(todayYmd, dueDate)
        const status: RecurringCycleItem['status'] =
          daysDelta < 0 ? 'overdue' : daysDelta <= withinDays ? 'due_soon' : 'upcoming'
        if (daysDelta < 0) {
          overdueCount++
          overdueSatang += amountSatang
        }
        unpaidDueItems.push({
          plan,
          cycleMonth: cursor,
          dueDate,
          amount,
          status,
          daysDelta,
        })
      }
      cursor = addMonthsYm(cursor, 1)
    }
  }

  let nextDue: RecurringCycleItem | null = null
  if (plan.is_active) {
    if (unpaidDueItems.length > 0) {
      nextDue = unpaidDueItems[0]
    } else {
      let candidate = plan.start_month > currentMonth ? plan.start_month : addMonthsYm(currentMonth, 1)
      for (let guard = 0; guard < 120; guard++) {
        if (!isRecurringSettled(settledMap.get(candidate))) break
        candidate = addMonthsYm(candidate, 1)
      }
      const dueDate = recurringDueDateForMonth(candidate, plan.due_day)
      const daysDelta = diffYmdDays(todayYmd, dueDate)
      nextDue = {
        plan,
        cycleMonth: candidate,
        dueDate,
        amount,
        status: daysDelta < 0 ? 'overdue' : daysDelta <= withinDays ? 'due_soon' : 'upcoming',
        daysDelta,
      }
    }
  }

  const effectiveDebt =
    plan.is_active && plan.principal_remaining != null
      ? toSatang(plan.principal_remaining) / 100
      : 0

  return {
    plan,
    settlements: sortedSettlements,
    settledMap,
    settledCount,
    totalSettledAmount: totalSettledSatang / 100,
    overdueCount,
    overdueAmount: overdueSatang / 100,
    unpaidDueItems,
    nextDue,
    effectiveDebt,
  }
}

/** รวบรวมรอบที่ค้างชำระหรือใกล้ครบกำหนดภายใน withinDays (รองรับข้ามสิ้นเดือน/สิ้นปี) */
export function collectRecurringDueItems(
  summaries: RecurringSummary[],
  todayYmd: string,
  withinDays = 7,
): RecurringCycleItem[] {
  const horizonMonth = addDaysYmd(todayYmd, withinDays).slice(0, 7)
  const due: RecurringCycleItem[] = []

  for (const { plan, settledMap } of summaries) {
    if (!plan.is_active) continue
    let cursor = plan.start_month
    for (let guard = 0; guard < 1200 && cursor <= horizonMonth; guard++) {
      if (!isRecurringSettled(settledMap.get(cursor))) {
        const dueDate = recurringDueDateForMonth(cursor, plan.due_day)
        const daysDelta = diffYmdDays(todayYmd, dueDate)
        if (daysDelta <= withinDays) {
          due.push({
            plan,
            cycleMonth: cursor,
            dueDate,
            amount: Number(plan.monthly_amount),
            status: daysDelta < 0 ? 'overdue' : 'due_soon',
            daysDelta,
          })
        }
      }
      cursor = addMonthsYm(cursor, 1)
    }
  }

  return due.sort(
    (a, b) =>
      a.dueDate.localeCompare(b.dueDate) ||
      a.plan.title.localeCompare(b.plan.title),
  )
}
