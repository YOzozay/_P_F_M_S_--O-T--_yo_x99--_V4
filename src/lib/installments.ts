import { toSatang } from './money.ts'
import type { InstallmentPayment, InstallmentPlan } from './types.ts'

export const INSTALLMENT_MAX_MONTHS = 600

export interface SchedulePreview {
  perMonth: number
  lastMonth: number
  hasRemainderAdjustment: boolean
}

/** ตรงกับ trigger generate_payments() ใน 0001_init.sql: ปัดลง 2 ตำแหน่งแล้วปัดเศษลงงวดสุดท้าย */
export function previewInstallmentSchedule(totalAmount: number, months: number): SchedulePreview | null {
  if (!Number.isFinite(totalAmount) || !Number.isInteger(months)) return null
  if (months < 1 || months > INSTALLMENT_MAX_MONTHS) return null
  const totalSatang = toSatang(totalAmount)
  if (totalSatang < months) return null

  const perSatang = Math.floor(totalSatang / months)
  const lastSatang = totalSatang - perSatang * (months - 1)
  return {
    perMonth: perSatang / 100,
    lastMonth: lastSatang / 100,
    hasRemainderAdjustment: lastSatang !== perSatang,
  }
}

/** จำนวนวันจาก fromYmd -> toYmd (บวก = อนาคต, ลบ = เกินกำหนด) */
export function diffYmdDays(fromYmd: string, toYmd: string): number {
  const [fy, fm, fd] = fromYmd.split('-').map(Number)
  const [ty, tm, td] = toYmd.split('-').map(Number)
  const fromMs = Date.UTC(fy, fm - 1, fd)
  const toMs = Date.UTC(ty, tm - 1, td)
  return Math.round((toMs - fromMs) / 86_400_000)
}

export function isInstallmentPaid(
  payment: Pick<InstallmentPayment, 'transaction_id' | 'paid_on'>,
): boolean {
  return payment.transaction_id !== null || (payment.paid_on ?? null) !== null
}

/** คำนวณวันครบกำหนดของงวดที่ seq (1-based) ให้ตรงกับ Postgres make_interval(months => n - 1) */
export function computePaymentDueDate(firstDueYmd: string, seq: number): string {
  const [y, m, d] = firstDueYmd.split('-').map(Number)
  const totalMonths = y * 12 + (m - 1) + (seq - 1)
  const targetYear = Math.floor(totalMonths / 12)
  const targetMonthIndex = totalMonths % 12
  const lastDay = new Date(Date.UTC(targetYear, targetMonthIndex + 1, 0)).getUTCDate()
  const day = Math.min(d, lastDay)
  return `${targetYear}-${String(targetMonthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** นับจำนวนงวดที่มีวันครบกำหนดก่อนวัน cutoffYmd (ใช้แนะนำจำนวนงวดจ่ายย้อนหลัง) */
export function countInitialPaidMonthsBefore(
  firstDueYmd: string,
  months: number,
  cutoffYmd: string,
): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(firstDueYmd) || !/^\d{4}-\d{2}-\d{2}$/.test(cutoffYmd)) return 0
  if (!Number.isInteger(months) || months < 1) return 0
  let count = 0
  for (let seq = 1; seq <= months; seq++) {
    if (computePaymentDueDate(firstDueYmd, seq) < cutoffYmd) count++
    else break
  }
  return count
}

export interface PlanSummary {
  plan: InstallmentPlan
  payments: InstallmentPayment[]
  paidCount: number
  retroactiveCount: number
  remainingCount: number
  paidAmount: number
  remainingAmount: number
  effectiveRemainingDebt: number
  hasPrincipalOverride: boolean
  nextDue: InstallmentPayment | null
  overdueCount: number
  overdueAmount: number
  progressPct: number
  isCompleted: boolean
}

export function parseNonNegativeAmount(raw: string): number | null {
  const cleaned = raw.trim().replace(/,/g, '')
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null
  const num = Number(cleaned)
  if (!Number.isFinite(num) || num < 0) return null
  return Math.round(num * 100) / 100
}

export function parseInterestRate(raw: string): number | null {
  const cleaned = raw.trim().replace(/%$/, '').trim()
  if (!/^\d+(\.\d{1,3})?$/.test(cleaned)) return null
  const num = Number(cleaned)
  if (!Number.isFinite(num) || num < 0 || num > 100) return null
  return Math.round(num * 1000) / 1000
}

export function countUnpaidInRange(
  payments: Pick<InstallmentPayment, 'seq' | 'transaction_id' | 'paid_on'>[],
  fromSeq: number,
  toSeq: number,
): number {
  let count = 0
  for (const p of payments) {
    if (!isInstallmentPaid(p) && p.seq >= fromSeq && p.seq <= toSeq) count++
  }
  return count
}

/** สรุปยอดคงเหลือ งวดที่เหลือ และวันครบกำหนดถัดไปของแผนผ่อน 1 แผน (คำนวณเป็นสตางค์) */
export function summarizePlan(
  plan: InstallmentPlan,
  payments: InstallmentPayment[],
  todayYmd: string,
): PlanSummary {
  const sorted = [...payments].sort((a, b) => a.seq - b.seq)
  let paidSatang = 0
  let remainingSatang = 0
  let overdueSatang = 0
  let paidCount = 0
  let retroactiveCount = 0
  let remainingCount = 0
  let overdueCount = 0
  let nextDue: InstallmentPayment | null = null

  for (const p of sorted) {
    const satang = toSatang(p.amount)
    if (isInstallmentPaid(p)) {
      paidCount++
      if (p.transaction_id === null) retroactiveCount++
      paidSatang += satang
    } else {
      remainingCount++
      remainingSatang += satang
      if (!nextDue) nextDue = p
      if (p.due_date < todayYmd) {
        overdueCount++
        overdueSatang += satang
      }
    }
  }

  const totalCount = sorted.length
  const remainingAmount = remainingSatang / 100
  const isCompleted = totalCount > 0 && remainingCount === 0
  const hasPrincipalOverride = !isCompleted && plan.principal_remaining != null
  const effectiveRemainingDebt = isCompleted
    ? 0
    : hasPrincipalOverride
      ? toSatang(plan.principal_remaining!) / 100
      : remainingAmount

  return {
    plan,
    payments: sorted,
    paidCount,
    retroactiveCount,
    remainingCount,
    paidAmount: paidSatang / 100,
    remainingAmount,
    effectiveRemainingDebt,
    hasPrincipalOverride,
    nextDue,
    overdueCount,
    overdueAmount: overdueSatang / 100,
    progressPct: totalCount > 0 ? Math.round((paidCount / totalCount) * 100) : 0,
    isCompleted,
  }
}

export interface DuePaymentItem {
  plan: InstallmentPlan
  payment: InstallmentPayment
  status: 'overdue' | 'due_soon'
  daysDelta: number // < 0 เกินกำหนด, 0 ครบวันนี้, > 0 อีก N วัน
}

/** รวมงวดที่เกินกำหนดและใกล้ครบกำหนด (ค่าเริ่มต้นภายใน 7 วัน) เรียงตามวันครบกำหนด */
export function collectDuePayments(
  summaries: Pick<PlanSummary, 'plan' | 'payments'>[],
  todayYmd: string,
  withinDays = 7,
): DuePaymentItem[] {
  const due: DuePaymentItem[] = []
  for (const { plan, payments } of summaries) {
    for (const payment of payments) {
      if (isInstallmentPaid(payment)) continue
      const daysDelta = diffYmdDays(todayYmd, payment.due_date)
      if (daysDelta < 0) {
        due.push({ plan, payment, status: 'overdue', daysDelta })
      } else if (daysDelta <= withinDays) {
        due.push({ plan, payment, status: 'due_soon', daysDelta })
      }
    }
  }
  return due.sort(
    (a, b) =>
      a.payment.due_date.localeCompare(b.payment.due_date) ||
      a.payment.seq - b.payment.seq ||
      a.plan.title.localeCompare(b.plan.title),
  )
}

export interface AllPlansSummary {
  totalRemainingAmount: number
  principalOverrideCount: number
  activeCount: number
  completedCount: number
  overdueCount: number
  overdueAmount: number
  dueSoonCount: number
  dueSoonAmount: number
}

export function summarizeAllPlans(
  summaries: PlanSummary[],
  todayYmd: string,
  withinDays = 7,
): AllPlansSummary {
  let remainingSatang = 0
  let principalOverrideCount = 0
  let activeCount = 0
  let completedCount = 0

  for (const s of summaries) {
    remainingSatang += toSatang(s.effectiveRemainingDebt)
    if (s.hasPrincipalOverride) principalOverrideCount++
    if (s.isCompleted) completedCount++
    else activeCount++
  }

  const due = collectDuePayments(summaries, todayYmd, withinDays)
  let overdueCount = 0
  let overdueSatang = 0
  let dueSoonCount = 0
  let dueSoonSatang = 0
  for (const item of due) {
    const satang = toSatang(item.payment.amount)
    if (item.status === 'overdue') {
      overdueCount++
      overdueSatang += satang
    } else {
      dueSoonCount++
      dueSoonSatang += satang
    }
  }

  return {
    totalRemainingAmount: remainingSatang / 100,
    principalOverrideCount,
    activeCount,
    completedCount,
    overdueCount,
    overdueAmount: overdueSatang / 100,
    dueSoonCount,
    dueSoonAmount: dueSoonSatang / 100,
  }
}

export const PAYMENT_CHANNEL_MAX_LEN = 60
export const CHANNEL_FILTER_NONE = '__none__'

/** ทำความสะอาดชื่อประเภท/บัตรที่ใช้ผ่อน (คืน null หากว่าง) */
export function normalizePaymentChannel(raw: string | null | undefined): string | null {
  if (!raw) return null
  const clean = raw.replace(/\s+/g, ' ').trim()
  if (!clean) return null
  return clean.slice(0, PAYMENT_CHANNEL_MAX_LEN)
}

/** รวบรวมรายชื่อประเภท/บัตรทั้งหมด (รวมที่ผู้ใช้บันทึกไว้เองและที่ผูกในรายการ, ไม่ซ้ำ, เรียงตามตัวอักษรไทย/เลข) */
export function collectPaymentChannels(
  plans: Pick<InstallmentPlan, 'payment_channel'>[],
  recurringPlans: { payment_channel?: string | null }[],
  savedChannels: { name: string }[] = [],
): string[] {
  const byKey = new Map<string, string>()
  const add = (raw: string | null | undefined) => {
    const clean = normalizePaymentChannel(raw)
    if (!clean) return
    const key = clean.toLowerCase()
    if (!byKey.has(key)) byKey.set(key, clean)
  }
  for (const c of savedChannels) add(c.name)
  for (const p of plans) add(p.payment_channel)
  for (const r of recurringPlans) add(r.payment_channel)
  return Array.from(byKey.values()).sort((a, b) => a.localeCompare(b, 'th', { numeric: true }))
}

/** นับจำนวนรายการ (แผนผ่อน + บิลประจำ) ที่ผูกกับแต่ละบัตร (key เป็นตัวพิมพ์เล็ก) */
export function countChannelUsage(
  plans: Pick<InstallmentPlan, 'payment_channel'>[],
  recurringPlans: { payment_channel?: string | null }[],
): { counts: Map<string, number>; untagged: number } {
  const counts = new Map<string, number>()
  let untagged = 0
  const bump = (raw: string | null | undefined) => {
    const clean = normalizePaymentChannel(raw)
    if (!clean) {
      untagged++
      return
    }
    const key = clean.toLowerCase()
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  for (const p of plans) bump(p.payment_channel)
  for (const r of recurringPlans) bump(r.payment_channel)
  return { counts, untagged }
}

export function matchesChannelFilter(
  channel: string | null | undefined,
  filter: string,
): boolean {
  if (filter === 'all') return true
  const clean = normalizePaymentChannel(channel)
  if (filter === CHANNEL_FILTER_NONE) return clean === null
  const target = normalizePaymentChannel(filter)
  if (!clean || !target) return false
  return clean.toLowerCase() === target.toLowerCase()
}

export interface ChannelFilterSummary {
  count: number
  remainingDebt: number
  monthlyOutflow: number
}

/** สรุปจำนวนรายการ, ยอดหนี้คงเหลือ และยอดจ่ายต่อรอบถัดไปของประเภท/บัตรที่กรองอยู่ */
export function summarizeChannelSelection(
  planSummaries: PlanSummary[],
  recurringSummaries: {
    plan: { is_active: boolean; monthly_amount: number; payment_channel?: string | null }
    effectiveDebt: number
    nextDue: { amount: number } | null
  }[],
): ChannelFilterSummary {
  let remainingSatang = 0
  let monthlySatang = 0

  for (const s of planSummaries) {
    remainingSatang += toSatang(s.effectiveRemainingDebt)
    if (!s.isCompleted && s.nextDue) {
      monthlySatang += toSatang(s.nextDue.amount)
    }
  }

  for (const r of recurringSummaries) {
    remainingSatang += toSatang(r.effectiveDebt)
    if (r.plan.is_active) {
      monthlySatang += toSatang(r.nextDue ? r.nextDue.amount : r.plan.monthly_amount)
    }
  }

  return {
    count: planSummaries.length + recurringSummaries.length,
    remainingDebt: remainingSatang / 100,
    monthlyOutflow: monthlySatang / 100,
  }
}

export type BatchPayScope = 'current_month' | 'next_each'

export interface BatchPayCandidate {
  key: string
  kind: 'installment' | 'recurring'
  planId: string
  title: string
  channel: string | null
  badgeText: string
  dueDate: string // YYYY-MM-DD
  cycleMonth: string // YYYY-MM
  amount: number
  isOverdue: boolean
  daysDelta: number
  excludedByDefault: boolean
  paymentId?: string
}

export interface BatchPayRecurringInput {
  plan: {
    id: string
    title: string
    is_active: boolean
    payment_channel?: string | null
    exclude_from_batch_pay?: boolean
  }
  unpaidDueItems: {
    cycleMonth: string
    dueDate: string
    amount: number
    daysDelta: number
  }[]
  nextDue: {
    cycleMonth: string
    dueDate: string
    amount: number
    daysDelta: number
  } | null
}

/** รวบรวมรายการที่ยังไม่จ่ายสำหรับปุ่ม "จ่ายทั้งหมด" (จัดกลุ่มรายการที่ยกเว้นอัตโนมัติไว้ด้านล่าง) */
export function collectBatchPayCandidates(
  planSummaries: PlanSummary[],
  recurringSummaries: BatchPayRecurringInput[],
  todayYmd: string,
  scope: BatchPayScope,
): BatchPayCandidate[] {
  const currentMonth = todayYmd.slice(0, 7)
  const items: BatchPayCandidate[] = []

  for (const s of planSummaries) {
    if (s.isCompleted) continue
    const excluded = Boolean(s.plan.exclude_from_batch_pay)
    const channel = normalizePaymentChannel(s.plan.payment_channel)

    const targetPayments =
      scope === 'current_month'
        ? s.payments.filter((p) => !isInstallmentPaid(p) && p.due_date.slice(0, 7) <= currentMonth)
        : s.nextDue
          ? [s.nextDue]
          : []

    for (const p of targetPayments) {
      const daysDelta = diffYmdDays(todayYmd, p.due_date)
      items.push({
        key: `inst:${p.id}`,
        kind: 'installment',
        planId: s.plan.id,
        paymentId: p.id,
        title: s.plan.title,
        channel,
        badgeText: `งวด ${p.seq}/${s.plan.months}`,
        dueDate: p.due_date,
        cycleMonth: p.due_date.slice(0, 7),
        amount: Number(p.amount),
        isOverdue: daysDelta < 0,
        daysDelta,
        excludedByDefault: excluded,
      })
    }
  }

  for (const r of recurringSummaries) {
    if (!r.plan.is_active) continue
    const excluded = Boolean(r.plan.exclude_from_batch_pay)
    const channel = normalizePaymentChannel(r.plan.payment_channel)

    const cycles: BatchPayRecurringInput['unpaidDueItems'] = []
    if (scope === 'current_month') {
      for (const c of r.unpaidDueItems) {
        if (c.cycleMonth <= currentMonth) cycles.push(c)
      }
      if (
        r.nextDue &&
        r.nextDue.cycleMonth <= currentMonth &&
        !cycles.some((c) => c.cycleMonth === r.nextDue!.cycleMonth)
      ) {
        cycles.push(r.nextDue)
      }
    } else {
      const first = r.unpaidDueItems[0] ?? r.nextDue
      if (first) cycles.push(first)
    }

    for (const c of cycles) {
      items.push({
        key: `rec:${r.plan.id}:${c.cycleMonth}`,
        kind: 'recurring',
        planId: r.plan.id,
        title: r.plan.title,
        channel,
        badgeText: `รอบ ${c.cycleMonth}`,
        dueDate: c.dueDate,
        cycleMonth: c.cycleMonth,
        amount: Number(c.amount),
        isOverdue: c.daysDelta < 0,
        daysDelta: c.daysDelta,
        excludedByDefault: excluded,
      })
    }
  }

  return items.sort((a, b) => {
    if (a.excludedByDefault !== b.excludedByDefault) return a.excludedByDefault ? 1 : -1
    return (
      a.dueDate.localeCompare(b.dueDate) ||
      a.title.localeCompare(b.title, 'th', { numeric: true }) ||
      a.badgeText.localeCompare(b.badgeText, 'th', { numeric: true })
    )
  })
}

export interface BatchSelectionSummary {
  selectedCount: number
  totalAmount: number
  excludedDefaultCount: number
}

/** สรุปจำนวนรายการและยอดรวมที่เลือกจ่ายพร้อมกัน (คำนวณเป็นสตางค์ไม่เพี้ยน) */
export function summarizeBatchSelection(
  candidates: BatchPayCandidate[],
  selectedKeys: ReadonlySet<string>,
  amountOverrides: Readonly<Record<string, number>> = {},
): BatchSelectionSummary {
  let selectedCount = 0
  let totalSatang = 0
  let excludedDefaultCount = 0

  for (const item of candidates) {
    if (item.excludedByDefault) excludedDefaultCount++
    if (!selectedKeys.has(item.key)) continue
    const override = amountOverrides[item.key]
    const amt = typeof override === 'number' && Number.isFinite(override) ? override : item.amount
    selectedCount++
    totalSatang += toSatang(amt)
  }

  return {
    selectedCount,
    totalAmount: totalSatang / 100,
    excludedDefaultCount,
  }
}
