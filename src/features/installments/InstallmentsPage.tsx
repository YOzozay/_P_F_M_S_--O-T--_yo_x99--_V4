import { useCallback, useEffect, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { CheckCheck, CreditCard } from 'lucide-react'
import { toast } from 'sonner'
import { todayBangkok } from '../../lib/date'
import {
  CHANNEL_FILTER_NONE,
  collectBatchPayCandidates,
  collectDuePayments,
  collectPaymentChannels,
  countChannelUsage,
  isInstallmentPaid,
  matchesChannelFilter,
  normalizePaymentChannel,
  summarizeAllPlans,
  summarizeChannelSelection,
  summarizePlan,
  type PlanSummary,
} from '../../lib/installments'
import { baht, toSatang } from '../../lib/money'
import {
  collectRecurringDueItems,
  isRecurringSettled,
  recurringDueDateForMonth,
  summarizeRecurringPlan,
  type RecurringCycleItem,
  type RecurringSummary,
} from '../../lib/recurring'
import type {
  BookOption,
  InstallmentPayment,
  InstallmentPlan,
  PaymentChannel,
  RecurringObligation,
  RecurringSettlement,
} from '../../lib/types'
import AdjustInstallmentModal from './AdjustInstallmentModal'
import * as api from './api'
import BatchPayModal from './BatchPayModal'
import EditRecurringModal from './EditRecurringModal'
import InstallmentPlanForm from './InstallmentPlanForm'
import ManageChannelsModal from './ManageChannelsModal'
import PaymentChannelSelect from './PaymentChannelSelect'
import PayInstallmentModal, { type PayModalTarget } from './PayInstallmentModal'

type PlanFilter = 'active' | 'completed' | 'all'

function dueBadgeText(daysDelta: number): string {
  if (daysDelta < 0) return `ค้าง ${Math.abs(daysDelta)} วัน`
  if (daysDelta === 0) return 'ครบกำหนดวันนี้'
  return `อีก ${daysDelta} วัน`
}

export default function InstallmentsPage({ user }: { user: User }) {
  const [plans, setPlans] = useState<InstallmentPlan[]>([])
  const [paymentsByPlan, setPaymentsByPlan] = useState<Record<string, InstallmentPayment[]>>({})
  const [recurringPlans, setRecurringPlans] = useState<RecurringObligation[]>([])
  const [settlementsByPlan, setSettlementsByPlan] = useState<Record<string, RecurringSettlement[]>>({})
  const [paymentChannels, setPaymentChannels] = useState<PaymentChannel[]>([])
  const [books, setBooks] = useState<BookOption[]>([])
  const [filter, setFilter] = useState<PlanFilter>('active')
  const [channelFilter, setChannelFilter] = useState<string>('all')
  const [manageChannelsOpen, setManageChannelsOpen] = useState(false)
  const [batchPayOpen, setBatchPayOpen] = useState(false)
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [expandedRecurring, setExpandedRecurring] = useState<Record<string, boolean>>({})
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameText, setRenameText] = useState('')
  const [renameChannel, setRenameChannel] = useState('')
  const [renameExcludeBatch, setRenameExcludeBatch] = useState(false)
  const [payTarget, setPayTarget] = useState<PayModalTarget | null>(null)
  const [adjustTarget, setAdjustTarget] = useState<PlanSummary | null>(null)
  const [editRecurringTarget, setEditRecurringTarget] = useState<RecurringObligation | null>(null)
  const [busyPaymentIds, setBusyPaymentIds] = useState<Set<string>>(() => new Set())
  const [deletingPlanIds, setDeletingPlanIds] = useState<Set<string>>(() => new Set())
  const [renamingBusy, setRenamingBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [mobileFormOpen, setMobileFormOpen] = useState(false)
  const setNotice = (msg: string) => {
    if (msg) toast.success(msg)
  }

  const request = useRef(0)
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e))

  const reload = useCallback(async () => {
    const mine = ++request.current
    setLoading(true)
    try {
      const [{ plans: pRows, paymentsByPlan: map }, recData, channelRows, editableBooks] = await Promise.all([
        api.listPlansWithPayments(user.id),
        api.listRecurringWithSettlements(user.id),
        api.listPaymentChannels(user.id),
        api.listEditableBooks(user.id),
      ])
      if (mine === request.current) {
        setPlans(pRows)
        setPaymentsByPlan(map)
        setRecurringPlans(recData.plans)
        setSettlementsByPlan(recData.settlementsByPlan)
        setPaymentChannels(channelRows)
        setBooks(editableBooks)
        setError('')
      }
    } catch (e) {
      if (mine === request.current) {
        fail(e)
      }
    } finally {
      if (mine === request.current) setLoading(false)
    }
  }, [user.id])

  const latestReload = useRef(reload)
  latestReload.current = reload
  useEffect(() => { void reload() }, [reload])

  async function handleCreateChannel(name: string): Promise<PaymentChannel> {
    const created = await api.createPaymentChannel(user.id, name)
    setPaymentChannels((prev) =>
      [...prev, created].sort((a, b) => a.name.localeCompare(b.name, 'th', { numeric: true })),
    )
    setError('')
    setNotice(`เพิ่มบัตร "${created.name}" แล้ว`)
    return created
  }

  async function handleRenameChannel(id: string, newName: string): Promise<void> {
    const existing = paymentChannels.find((c) => c.id === id)
    const renamed = await api.renamePaymentChannel(id, newName)
    if (existing && channelFilter.toLowerCase() === existing.name.toLowerCase()) {
      setChannelFilter(renamed)
    }
    setError('')
    setNotice(`เปลี่ยนชื่อบัตรเป็น "${renamed}" แล้ว`)
    await latestReload.current()
  }

  async function handleDeleteChannel(channel: PaymentChannel): Promise<void> {
    await api.deletePaymentChannel(channel.id)
    if (channelFilter.toLowerCase() === channel.name.toLowerCase()) {
      setChannelFilter('all')
    }
    setError('')
    setNotice(`ลบบัตร "${channel.name}" แล้ว`)
    await latestReload.current()
  }

  async function handleCreateInstallment(input: {
    title: string
    total_amount: number
    months: number
    first_due: string
    initial_paid_months: number
    is_variable: boolean
    principal_remaining: number | null
    mrr_rate: number | null
    rate_formula: string | null
    payment_channel: string | null
    exclude_from_batch_pay: boolean
  }) {
    try {
      const created = await api.createPlan(user.id, input)
      setError('')
      setNotice(
        input.initial_paid_months > 0
          ? `สร้างแผน "${created.title}" จำนวน ${created.months} งวด (บันทึกจ่ายย้อนหลังแล้ว ${input.initial_paid_months} งวด) เรียบร้อยแล้ว`
          : `สร้างแผน "${created.title}" จำนวน ${created.months} งวดเรียบร้อยแล้ว`,
      )
      setMobileFormOpen(false)
      await latestReload.current()
      return true
    } catch (e) {
      fail(e)
      return false
    }
  }

  async function handleCreateRecurring(input: {
    title: string
    monthly_amount: number
    due_day: number
    start_month: string
    principal_remaining: number | null
    mrr_rate: number | null
    rate_formula: string | null
    payment_channel: string | null
    exclude_from_batch_pay: boolean
  }) {
    try {
      const created = await api.createRecurringPlan(user.id, input)
      setError('')
      setNotice(
        `เพิ่มรายการจ่ายประจำ "${created.title}" เดือนละ ฿${baht(Number(created.monthly_amount))} (เริ่มนับ ${created.start_month}) เรียบร้อยแล้ว`,
      )
      setMobileFormOpen(false)
      await latestReload.current()
      return true
    } catch (e) {
      fail(e)
      return false
    }
  }

  async function handleAdjustSave(input: {
    planId: string
    fromSeq: number | null
    toSeq: number | null
    newAmount: number | null
    isVariable: boolean
    principalRemaining: number | null
    mrrRate: number | null
    rateFormula: string | null
  }) {
    const updatedCount = await api.adjustPlan(input)
    const targetTitle = adjustTarget?.plan.title ?? 'แผนผ่อนชำระ'
    setAdjustTarget(null)
    setError('')
    setNotice(
      input.newAmount !== null
        ? `ปรับค่างวด "${targetTitle}" เป็น ฿${baht(input.newAmount)} แล้ว (${updatedCount} งวดที่รอชำระ)`
        : `บันทึกข้อมูลเงินต้น / MRR ของ "${targetTitle}" เรียบร้อยแล้ว`,
    )
    await latestReload.current()
  }

  async function handleEditRecurringSave(
    id: string,
    patch: {
      title: string
      monthly_amount: number
      due_day: number
      start_month: string
      principal_remaining: number | null
      mrr_rate: number | null
      rate_formula: string | null
      payment_channel: string | null
      exclude_from_batch_pay: boolean
      is_active: boolean
    },
  ) {
    await api.updateRecurringPlan(id, patch)
    setEditRecurringTarget(null)
    setError('')
    setNotice(
      patch.is_active
        ? `อัปเดต "${patch.title}" (฿${baht(patch.monthly_amount)}/เดือน) เรียบร้อยแล้ว`
        : `ปิดการใช้งาน "${patch.title}" แล้ว (ประวัติที่จ่ายไว้ยังอยู่ครบ)`,
    )
    await latestReload.current()
  }

  async function handleDelete(plan: InstallmentPlan, paidCount: number) {
    if (deletingPlanIds.has(plan.id)) return
    const confirmMsg =
      paidCount > 0
        ? `ลบแผน "${plan.title}"?\n(งวดที่จ่ายไปแล้ว ${paidCount} รายการจะยังคงอยู่ในหน้ารายรับจ่าย)`
        : `ลบแผน "${plan.title}"?`
    if (!window.confirm(confirmMsg)) return

    setDeletingPlanIds((prev) => new Set(prev).add(plan.id))
    try {
      await api.deletePlan(plan.id)
      if (renamingId === plan.id) setRenamingId(null)
      setError('')
      setNotice(`ลบแผน "${plan.title}" แล้ว`)
      await latestReload.current()
    } catch (e) {
      fail(e)
    } finally {
      setDeletingPlanIds((prev) => {
        const next = new Set(prev)
        next.delete(plan.id)
        return next
      })
    }
  }

  async function handleDeleteRecurring(plan: RecurringObligation, settledCount: number) {
    if (deletingPlanIds.has(plan.id)) return
    const confirmMsg =
      settledCount > 0
        ? `ลบรายการ "${plan.title}"?\n(รายจ่าย ${settledCount} เดือนที่เคยลงสมุดบัญชีไว้จะยังคงอยู่ในหน้ารายรับจ่าย)`
        : `ลบรายการ "${plan.title}"?`
    if (!window.confirm(confirmMsg)) return

    setDeletingPlanIds((prev) => new Set(prev).add(plan.id))
    try {
      await api.deleteRecurringPlan(plan.id)
      setError('')
      setNotice(`ลบรายการ "${plan.title}" แล้ว`)
      await latestReload.current()
    } catch (e) {
      fail(e)
    } finally {
      setDeletingPlanIds((prev) => {
        const next = new Set(prev)
        next.delete(plan.id)
        return next
      })
    }
  }

  async function handleRename(planId: string) {
    if (renamingBusy) return
    const clean = renameText.trim()
    if (!clean) return setError('ชื่อแผนผ่อนชำระต้องไม่ว่าง')
    const cleanChannel = normalizePaymentChannel(renameChannel)
    setRenamingBusy(true)
    try {
      await api.updatePlanMeta(planId, {
        title: clean,
        payment_channel: cleanChannel,
        exclude_from_batch_pay: renameExcludeBatch,
      })
      setRenamingId(null)
      setError('')
      setNotice(
        cleanChannel
          ? `อัปเดต "${clean}" (${cleanChannel}) แล้ว`
          : `อัปเดต "${clean}" แล้ว`,
      )
      await latestReload.current()
    } catch (e) {
      fail(e)
    } finally {
      setRenamingBusy(false)
    }
  }

  async function handleBatchPayConfirm(input: {
    items: api.BatchPayItemPayload[]
    bookId: string
    paidOn: string
    exclusionChanges: { kind: 'installment' | 'recurring'; planId: string; excluded: boolean }[]
  }) {
    const bookName = books.find((b) => b.id === input.bookId)?.name ?? 'สมุดบัญชี'
    const result = await api.payBatchObligations(input.items, input.bookId, input.paidOn)
    let savedDefaultsFailed = false
    if (input.exclusionChanges.length > 0) {
      try {
        await api.updateBatchPayExclusions(input.exclusionChanges)
      } catch {
        savedDefaultsFailed = true
      }
    }
    setBatchPayOpen(false)
    setError(savedDefaultsFailed ? 'บันทึกการจ่ายแล้ว แต่บันทึกค่าเริ่มต้นการยกเว้นไม่สำเร็จ' : '')
    if (result.paidCount === 0) {
      setNotice('รายการที่เลือกทั้งหมดถูกชำระไปแล้ว ระบบอัปเดตสถานะล่าสุดให้แล้ว')
    } else if (result.skippedCount > 0) {
      setNotice(
        `จ่ายสำเร็จ ${result.paidCount} รายการ รวม ฿${baht(result.totalAmount)} ลงสมุด "${bookName}" (ข้าม ${result.skippedCount} รายการที่จ่ายแล้ว)`,
      )
    } else {
      setNotice(
        `จ่ายสำเร็จ ${result.paidCount} รายการ รวม ฿${baht(result.totalAmount)} ลงสมุด "${bookName}" แล้ว`,
      )
    }
    await latestReload.current()
  }

  async function handlePayConfirm(
    target: PayModalTarget,
    bookId: string,
    paidOn: string,
    customAmount?: number | null,
  ) {
    const bookName = books.find((b) => b.id === bookId)?.name ?? 'สมุดบัญชี'
    if (target.kind === 'installment') {
      const result = await api.payInstallment(target.payment.id, bookId, paidOn)
      setPayTarget(null)
      setError('')
      if (result.alreadyPaid) {
        setNotice('งวดนี้ถูกชำระไปแล้ว ระบบอัปเดตสถานะล่าสุดให้เรียบร้อยแล้ว')
      } else {
        setNotice(
          `ชำระ "${target.plan.title}" งวด ${target.payment.seq}/${target.plan.months} (฿${baht(Number(target.payment.amount))}) ลงสมุด "${bookName}" แล้ว`,
        )
      }
    } else {
      const paidAmt = customAmount ?? target.item.amount
      const result = await api.payRecurring(
        target.item.plan.id,
        target.item.cycleMonth,
        bookId,
        paidOn,
        paidAmt,
      )
      setPayTarget(null)
      setError('')
      if (result.alreadyPaid) {
        setNotice(`รอบเดือน ${target.item.cycleMonth} ถูกชำระไปแล้ว ระบบอัปเดตสถานะล่าสุดให้เรียบร้อยแล้ว`)
      } else {
        setNotice(
          `ชำระ "${target.item.plan.title}" รอบ ${target.item.cycleMonth} (฿${baht(paidAmt)}) ลงสมุด "${bookName}" แล้ว`,
        )
      }
    }
    await latestReload.current()
  }

  async function handleMarkRetro(planTitle: string, p: InstallmentPayment) {
    if (busyPaymentIds.has(p.id)) return
    setBusyPaymentIds((prev) => new Set(prev).add(p.id))
    try {
      await api.markPaymentPaidRetroactive(p.id, p.due_date)
      setError('')
      setNotice(`มาร์ค "${planTitle}" งวด ${p.seq} เป็นจ่ายแล้วแบบย้อนหลัง (ไม่ลงสมุดรายจ่าย)`)
      await latestReload.current()
    } catch (e) {
      fail(e)
    } finally {
      setBusyPaymentIds((prev) => {
        const next = new Set(prev)
        next.delete(p.id)
        return next
      })
    }
  }

  async function handleUnmarkRetro(planTitle: string, p: InstallmentPayment) {
    if (busyPaymentIds.has(p.id)) return
    setBusyPaymentIds((prev) => new Set(prev).add(p.id))
    try {
      await api.unmarkPaymentPaidRetroactive(p.id)
      setError('')
      setNotice(`ยกเลิกสถานะจ่ายย้อนหลังของ "${planTitle}" งวด ${p.seq} แล้ว`)
      await latestReload.current()
    } catch (e) {
      fail(e)
    } finally {
      setBusyPaymentIds((prev) => {
        const next = new Set(prev)
        next.delete(p.id)
        return next
      })
    }
  }

  async function handleMarkRecurringOffLedger(item: RecurringCycleItem) {
    const key = `${item.plan.id}:${item.cycleMonth}`
    if (busyPaymentIds.has(key)) return
    setBusyPaymentIds((prev) => new Set(prev).add(key))
    try {
      const res = await api.markRecurringPaidOffLedger(
        item.plan.id,
        item.cycleMonth,
        item.amount,
        item.dueDate,
      )
      setError('')
      setNotice(
        res === 'already_paid'
          ? `รอบเดือน ${item.cycleMonth} ถูกชำระไว้แล้ว`
          : `มาร์ค "${item.plan.title}" รอบ ${item.cycleMonth} เป็นจ่ายแล้ว (ไม่ลงสมุดรายจ่าย)`,
      )
      await latestReload.current()
    } catch (e) {
      fail(e)
    } finally {
      setBusyPaymentIds((prev) => {
        const next = new Set(prev)
        next.delete(key)
        return next
      })
    }
  }

  async function handleUnmarkRecurringOffLedger(planTitle: string, s: RecurringSettlement) {
    if (busyPaymentIds.has(s.id)) return
    setBusyPaymentIds((prev) => new Set(prev).add(s.id))
    try {
      await api.unmarkRecurringPaidOffLedger(s.id)
      setError('')
      setNotice(`ยกเลิกสถานะจ่ายแล้วของ "${planTitle}" รอบ ${s.cycle_month} แล้ว`)
      await latestReload.current()
    } catch (e) {
      fail(e)
    } finally {
      setBusyPaymentIds((prev) => {
        const next = new Set(prev)
        next.delete(s.id)
        return next
      })
    }
  }

  const today = todayBangkok()
  const summaries = plans.map((plan) =>
    summarizePlan(plan, paymentsByPlan[plan.id] ?? [], today),
  )
  const allStats = summarizeAllPlans(summaries, today, 7)
  const dueItems = collectDuePayments(summaries, today, 7)

  const recurringSummaries = recurringPlans.map((plan) =>
    summarizeRecurringPlan(plan, settlementsByPlan[plan.id] ?? [], today, 7),
  )
  const recurringDueItems = collectRecurringDueItems(recurringSummaries, today, 7)

  const activeRecurringCount = recurringPlans.filter((p) => p.is_active).length
  const pausedRecurringCount = recurringPlans.length - activeRecurringCount
  const recurringDebtSatang = recurringSummaries.reduce(
    (sum, s) => sum + toSatang(s.effectiveDebt),
    0,
  )
  const recurringWithPrincipalCount = recurringSummaries.filter((s) => s.effectiveDebt > 0).length
  const combinedRemainingDebt = (toSatang(allStats.totalRemainingAmount) + recurringDebtSatang) / 100

  let combinedOverdueCount = allStats.overdueCount
  let combinedDueSoonCount = allStats.dueSoonCount
  let combinedDueSatang = toSatang(allStats.overdueAmount) + toSatang(allStats.dueSoonAmount)
  for (const item of recurringDueItems) {
    combinedDueSatang += toSatang(item.amount)
    if (item.status === 'overdue') combinedOverdueCount++
    else combinedDueSoonCount++
  }

  const unifiedDue = [
    ...dueItems.map((item) => ({
      key: `inst-${item.payment.id}`,
      title: item.plan.title,
      channel: normalizePaymentChannel(item.plan.payment_channel),
      badgeText: `งวด ${item.payment.seq}/${item.plan.months}`,
      dueDate: item.payment.due_date,
      daysDelta: item.daysDelta,
      status: item.status,
      amount: Number(item.payment.amount),
      disabled: busyPaymentIds.has(item.payment.id) || deletingPlanIds.has(item.plan.id),
      onPay: () => setPayTarget({ kind: 'installment', plan: item.plan, payment: item.payment }),
    })),
    ...recurringDueItems.map((item) => ({
      key: `rec-${item.plan.id}-${item.cycleMonth}`,
      title: item.plan.title,
      channel: normalizePaymentChannel(item.plan.payment_channel),
      badgeText: `รอบ ${item.cycleMonth}`,
      dueDate: item.dueDate,
      daysDelta: item.daysDelta,
      status: item.status,
      amount: item.amount,
      disabled:
        busyPaymentIds.has(`${item.plan.id}:${item.cycleMonth}`) ||
        deletingPlanIds.has(item.plan.id),
      onPay: () => setPayTarget({ kind: 'recurring', item }),
    })),
  ].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.title.localeCompare(b.title))

  const allChannels = collectPaymentChannels(plans, recurringPlans, paymentChannels)
  const totalChannelUsage = countChannelUsage(plans, recurringPlans)
  const effectiveChannelFilter =
    channelFilter === 'all' ||
    channelFilter === CHANNEL_FILTER_NONE ||
    allChannels.some((ch) => ch.toLowerCase() === channelFilter.toLowerCase())
      ? channelFilter
      : 'all'

  const statusSummaries = summaries.filter((s) => {
    if (filter === 'active') return !s.isCompleted
    if (filter === 'completed') return s.isCompleted
    return true
  })

  const statusRecurring = recurringSummaries.filter((s) => {
    if (filter === 'active') return s.plan.is_active
    if (filter === 'completed') return !s.plan.is_active
    return true
  })

  const statusUsage = countChannelUsage(
    statusSummaries.map((s) => s.plan),
    statusRecurring.map((s) => s.plan),
  )
  const channelCounts = statusUsage.counts
  const untaggedCount = statusUsage.untagged

  const filteredSummaries = statusSummaries.filter((s) =>
    matchesChannelFilter(s.plan.payment_channel, effectiveChannelFilter),
  )
  const filteredRecurring = statusRecurring.filter((s) =>
    matchesChannelFilter(s.plan.payment_channel, effectiveChannelFilter),
  )
  const channelSummary =
    effectiveChannelFilter !== 'all'
      ? summarizeChannelSelection(filteredSummaries, filteredRecurring)
      : null

  const totalItemsAll = plans.length + recurringPlans.length
  const totalActiveAll = allStats.activeCount + activeRecurringCount
  const totalClosedAll = allStats.completedCount + pausedRecurringCount
  const showFormOnMobile = mobileFormOpen || (!loading && totalItemsAll === 0)
  const showGroupLabels = filteredRecurring.length > 0 && filteredSummaries.length > 0

  const batchScopedCandidates = collectBatchPayCandidates(
    summaries.filter((s) => matchesChannelFilter(s.plan.payment_channel, effectiveChannelFilter)),
    recurringSummaries.filter((r) => matchesChannelFilter(r.plan.payment_channel, effectiveChannelFilter)),
    today,
    'current_month',
  )
  const batchDefaultCount = batchScopedCandidates.filter((c) => !c.excludedByDefault).length
  const channelFilterLabel =
    effectiveChannelFilter === 'all'
      ? null
      : effectiveChannelFilter === CHANNEL_FILTER_NONE
        ? 'ไม่ระบุประเภท/บัตร'
        : effectiveChannelFilter

  return (
    <div className="ledger-page">
      <section className="card inst-strip" aria-label="สรุปยอดผ่อนชำระและรายจ่ายประจำ">
        <div className="inst-strip-cell is-primary">
          <div className="strip-primary-meta">
            <span className="summary-label"><i className="dot out" aria-hidden="true" />ยอดหนี้ / ผ่อนคงเหลือรวม</span>
            <small className="text-muted">
              จาก {allStats.activeCount} แผนผ่อน
              {recurringWithPrincipalCount > 0 ? ` + เงินต้นบ้าน ${recurringWithPrincipalCount}` : ''}
              {allStats.principalOverrideCount > 0 && recurringWithPrincipalCount === 0
                ? ' (รวมเงินต้นล่าสุด)'
                : ''}
            </small>
          </div>
          <strong className="ledger-summary-val expense">฿{baht(combinedRemainingDebt)}</strong>
        </div>

        <div className="inst-strip-cell">
          <div className="dash-hero-head">
            <span className="summary-label">
              <i className={`dot ${combinedOverdueCount > 0 ? 'out' : 'bal'}`} aria-hidden="true" />
              ค้าง / ใกล้ครบ (7 วัน)
            </span>
            {combinedOverdueCount > 0 && (
              <span className="due-pill is-overdue">ค้าง {combinedOverdueCount}</span>
            )}
          </div>
          <strong className={`ledger-summary-val ${combinedOverdueCount > 0 ? 'expense' : ''}`}>
            ฿{baht(combinedDueSatang / 100)}
          </strong>
          <small className="text-muted">
            ค้าง {combinedOverdueCount} · ใกล้ครบ {combinedDueSoonCount}
          </small>
        </div>

        <div className="inst-strip-cell">
          <span className="summary-label"><i className="dot in" aria-hidden="true" />รายการทั้งหมด</span>
          <strong className="ledger-summary-val">{totalItemsAll} รายการ</strong>
          <small className="text-muted">
            มีงวด {plans.length} · ไม่มีกำหนด {recurringPlans.length}
          </small>
        </div>
      </section>

      {error && <p className="error-banner" role="alert">เกิดข้อผิดพลาด: {error}</p>}

      {totalItemsAll > 0 && (
        <div className="inst-mobile-add-bar">
          <button
            type="button"
            className={mobileFormOpen ? 'btn-outline full' : 'btn-primary full'}
            aria-expanded={mobileFormOpen}
            onClick={() => setMobileFormOpen((v) => !v)}
          >
            {mobileFormOpen ? 'ซ่อนฟอร์มเพิ่มแผนผ่อน / บิลประจำ' : '+ เพิ่มแผนผ่อน / บิลประจำใหม่'}
          </button>
        </div>
      )}

      <section className="ledger-grid">
        <div className={`ledger-form-col ot-form-col inst-form-col ${showFormOnMobile ? 'is-mobile-open' : ''}`}>
          <InstallmentPlanForm
            channels={paymentChannels}
            onCreateChannel={handleCreateChannel}
            onCreateInstallment={handleCreateInstallment}
            onCreateRecurring={handleCreateRecurring}
          />
        </div>

        <div className="ledger-list-col stack-col">
          {unifiedDue.length > 0 && (
            <section className="card due-card" aria-label="งวดที่ครบกำหนดและค้างชำระ">
              <div className="settings-section-head">
                <h2>
                  ต้องชำระเร็ว ๆ นี้ ({unifiedDue.length} รายการ)
                </h2>
                <small className="text-muted">รวมงวดผ่อนและรายการประจำที่เกินกำหนดหรือครบภายใน 7 วัน</small>
              </div>
              <ul className="due-list">
                {unifiedDue.map((item) => (
                  <li key={item.key} className="due-row">
                    <div className="due-main">
                      <div className="row wrap">
                        <strong>{item.title}</strong>
                        {item.channel && (
                          <span className="badge inst-badge-channel">
                            <CreditCard size={11} strokeWidth={2} aria-hidden="true" />
                            {item.channel}
                          </span>
                        )}
                        <span className="badge">{item.badgeText}</span>
                      </div>
                      <div className="due-sub">
                        <span className={`due-pill ${item.status === 'overdue' ? 'is-overdue' : 'is-soon'}`}>
                          {dueBadgeText(item.daysDelta)}
                        </span>
                        <small className="text-muted nowrap">ครบกำหนด {item.dueDate}</small>
                      </div>
                    </div>
                    <strong className="tx-amount expense due-amt">฿{baht(item.amount)}</strong>
                    <button
                      type="button"
                      className="btn-primary btn-sm due-btn"
                      disabled={item.disabled}
                      onClick={item.onPay}
                    >
                      จ่ายงวดนี้
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="ledger-list-header">
            <h2>รายการผ่อน &amp; จ่ายประจำ ({filteredSummaries.length + filteredRecurring.length})</h2>
            <div className="inst-list-controls">
              <div className="preset-row">
                <button
                  type="button"
                  className={`btn-chip ${filter === 'active' ? 'active' : ''}`}
                  onClick={() => setFilter('active')}
                >
                  กำลังใช้งาน ({totalActiveAll})
                </button>
                <button
                  type="button"
                  className={`btn-chip ${filter === 'completed' ? 'active' : ''}`}
                  onClick={() => setFilter('completed')}
                >
                  ครบ / ปิดแล้ว ({totalClosedAll})
                </button>
                <button
                  type="button"
                  className={`btn-chip ${filter === 'all' ? 'active' : ''}`}
                  onClick={() => setFilter('all')}
                >
                  ทั้งหมด ({totalItemsAll})
                </button>
              </div>
              <div className="inst-header-btns">
                {totalActiveAll > 0 && (
                  <button
                    type="button"
                    className={`${batchDefaultCount > 0 ? 'btn-primary' : 'btn-outline'} btn-sm inst-manage-btn`}
                    disabled={loading}
                    onClick={() => setBatchPayOpen(true)}
                  >
                    <CheckCheck size={15} strokeWidth={2.2} aria-hidden="true" />
                    <span>
                      {effectiveChannelFilter !== 'all' ? 'จ่ายบัตรนี้' : 'จ่ายทั้งหมด'}
                      {batchDefaultCount > 0 ? ` (${batchDefaultCount})` : ''}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  className="btn-outline btn-sm inst-manage-btn"
                  onClick={() => setManageChannelsOpen(true)}
                >
                  <CreditCard size={14} strokeWidth={2} aria-hidden="true" />
                  <span>จัดการบัตร{paymentChannels.length > 0 ? ` (${paymentChannels.length})` : ''}</span>
                </button>
              </div>
            </div>
          </div>

          {allChannels.length > 0 && (
            <div className="inst-channel-filter-row" role="group" aria-label="กรองตามประเภทหรือบัตรที่ใช้ผ่อน">
              <button
                type="button"
                className={`btn-chip ${effectiveChannelFilter === 'all' ? 'active' : ''}`}
                aria-pressed={effectiveChannelFilter === 'all'}
                onClick={() => setChannelFilter('all')}
              >
                ทุกประเภท ({statusSummaries.length + statusRecurring.length})
              </button>
              {allChannels.map((ch) => {
                const isSelected = effectiveChannelFilter.toLowerCase() === ch.toLowerCase()
                return (
                  <button
                    key={ch}
                    type="button"
                    className={`btn-chip inst-channel-chip ${isSelected ? 'active' : ''}`}
                    aria-pressed={isSelected}
                    onClick={() => setChannelFilter(ch)}
                  >
                    <CreditCard size={12} strokeWidth={2} aria-hidden="true" />
                    <span>{ch} ({channelCounts.get(ch.toLowerCase()) ?? 0})</span>
                  </button>
                )
              })}
              {untaggedCount > 0 && (
                <button
                  type="button"
                  className={`btn-chip ${effectiveChannelFilter === CHANNEL_FILTER_NONE ? 'active' : ''}`}
                  aria-pressed={effectiveChannelFilter === CHANNEL_FILTER_NONE}
                  onClick={() => setChannelFilter(CHANNEL_FILTER_NONE)}
                >
                  ไม่ระบุ ({untaggedCount})
                </button>
              )}
            </div>
          )}

          {channelSummary && (
            <div className="inst-channel-summary" role="status">
              <div className="inst-channel-summary-title">
                <CreditCard size={14} strokeWidth={2} aria-hidden="true" />
                <strong>
                  {effectiveChannelFilter === CHANNEL_FILTER_NONE ? 'ยังไม่ระบุประเภท/บัตร' : effectiveChannelFilter}
                </strong>
                <span className="text-muted">({channelSummary.count} รายการ)</span>
              </div>
              <div className="inst-channel-summary-metrics">
                <span>
                  ยอด/รอบ <strong className="expense">฿{baht(channelSummary.monthlyOutflow)}</strong>
                </span>
                {channelSummary.remainingDebt > 0 && (
                  <span>
                    คงเหลือรวม <strong className="expense">฿{baht(channelSummary.remainingDebt)}</strong>
                  </span>
                )}
              </div>
            </div>
          )}

          {loading ? (
            <div className="card empty-state"><p>กำลังโหลดข้อมูลแผนผ่อนชำระ…</p></div>
          ) : filteredSummaries.length === 0 && filteredRecurring.length === 0 ? (
            <div className="card empty-state">
              <strong>
                {totalItemsAll === 0
                  ? 'ยังไม่มีแผนผ่อนหรือรายการจ่ายประจำ'
                  : filter === 'completed'
                    ? 'ยังไม่มีรายการที่ผ่อนครบหรือปิดแล้ว'
                    : 'ไม่มีรายการที่กำลังใช้งานอยู่ในขณะนี้'}
              </strong>
              <small>
                {totalItemsAll === 0
                  ? 'เพิ่มแผนใหม่จากฟอร์มด้านซ้าย (เลือกได้ทั้งแบบมีจำนวนงวดและแบบไม่มีกำหนดสำหรับบ้าน/MRR)'
                  : 'ลองเปลี่ยนตัวกรองด้านบนเพื่อดูรายการอื่น'}
              </small>
            </div>
          ) : (
            <div className="stack-col">
              {showGroupLabels && (
                <h3 className="inst-section-label">บิล &amp; รายจ่ายประจำ — ไม่มีกำหนดจบ ({filteredRecurring.length})</h3>
              )}
              {filteredRecurring.map((s: RecurringSummary) => {
                const isOpen = Boolean(expandedRecurring[s.plan.id])
                const isDeletingPlan = deletingPlanIds.has(s.plan.id)
                const pendingCycles: RecurringCycleItem[] = [...s.unpaidDueItems]
                if (
                  s.nextDue &&
                  !pendingCycles.some((c) => c.cycleMonth === s.nextDue!.cycleMonth)
                ) {
                  pendingCycles.push(s.nextDue)
                }
                const settledRows = s.settlements.filter((row) => isRecurringSettled(row))
                return (
                  <article key={s.plan.id} className="card plan-card">
                    <div className="plan-head">
                      <div className="plan-title-wrap">
                        <div className="row wrap">
                          <h3>{s.plan.title}</h3>
                          {normalizePaymentChannel(s.plan.payment_channel) && (
                            <span className="badge inst-badge-channel">
                              <CreditCard size={11} strokeWidth={2} aria-hidden="true" />
                              {normalizePaymentChannel(s.plan.payment_channel)}
                            </span>
                          )}
                          <span className="badge inst-badge-recurring">ไม่มีกำหนดจบ</span>
                          {s.plan.exclude_from_batch_pay && (
                            <span className="badge inst-badge-muted">ยกเว้นจ่ายรวม</span>
                          )}
                          <span
                            className={`due-pill ${
                              !s.plan.is_active
                                ? 'is-paid'
                                : s.overdueCount > 0
                                  ? 'is-overdue'
                                  : 'is-soon'
                            }`}
                          >
                            {!s.plan.is_active
                              ? 'ปิดรายการแล้ว'
                              : s.overdueCount > 0
                                ? `ค้าง ${s.overdueCount} เดือน`
                                : 'จ่ายต่อเนื่อง'}
                          </span>
                        </div>
                        <small className="text-muted plan-subline">
                          <span className="nowrap">฿{baht(Number(s.plan.monthly_amount))}/เดือน</span>
                          {' · '}
                          <span className="nowrap">ทุกวันที่ {s.plan.due_day}</span>
                          {' · '}
                          <span className="nowrap">เริ่ม {s.plan.start_month}</span>
                        </small>
                        {(s.plan.mrr_rate != null || s.plan.rate_formula || s.plan.principal_remaining != null) && (
                          <small className="text-muted">
                            {[
                              s.plan.principal_remaining != null
                                ? `เงินต้นคงเหลือ ฿${baht(Number(s.plan.principal_remaining))}`
                                : null,
                              s.plan.mrr_rate != null ? `MRR ${Number(s.plan.mrr_rate)}%` : null,
                              s.plan.rate_formula ? `เรต ${s.plan.rate_formula}` : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </small>
                        )}
                      </div>

                      <div className="row">
                        <button
                          type="button"
                          className="btn-link"
                          disabled={isDeletingPlan}
                          onClick={() => setEditRecurringTarget(s.plan)}
                        >
                          แก้ไข
                        </button>
                        <button
                          type="button"
                          className="btn-danger"
                          disabled={isDeletingPlan}
                          onClick={() => void handleDeleteRecurring(s.plan, s.settledCount)}
                        >
                          {isDeletingPlan ? 'กำลังลบ…' : 'ลบ'}
                        </button>
                      </div>
                    </div>

                    <div className="plan-metrics">
                      <div>
                        <small className="text-muted">
                          {s.plan.principal_remaining != null ? 'เงินต้นคงเหลือ' : 'รูปแบบยอดหนี้'}
                        </small>
                        <strong className={s.effectiveDebt > 0 ? 'expense' : ''}>
                          {s.plan.principal_remaining != null
                            ? `฿${baht(Number(s.plan.principal_remaining))}`
                            : 'ไม่ระบุเงินต้น'}
                        </strong>
                        <small className="text-muted">
                          ฿{baht(Number(s.plan.monthly_amount))}/เดือน
                        </small>
                      </div>
                      <div>
                        <small className="text-muted">จ่ายแล้วในระบบ</small>
                        <strong className="income">฿{baht(s.totalSettledAmount)}</strong>
                        <small className="text-muted">{s.settledCount} เดือน</small>
                      </div>
                      <div>
                        <small className="text-muted">ครบกำหนดถัดไป</small>
                        <strong>{s.nextDue ? s.nextDue.dueDate : 'ปิดรายการ'}</strong>
                        <small className="text-muted">
                          {s.nextDue
                            ? `รอบ ${s.nextDue.cycleMonth} · ฿${baht(s.nextDue.amount)}`
                            : 'ไม่ได้หักในงบรายเดือน'}
                        </small>
                      </div>
                    </div>

                    <div className="plan-footer-actions">
                      <div className="row wrap">
                        <button
                          type="button"
                          className="btn-outline btn-sm"
                          aria-expanded={isOpen}
                          onClick={() =>
                            setExpandedRecurring((prev) => ({
                              ...prev,
                              [s.plan.id]: !prev[s.plan.id],
                            }))
                          }
                        >
                          {isOpen ? 'ซ่อนรอบเดือน' : `ดูรอบเดือน (${pendingCycles.length + settledRows.length})`}
                        </button>
                        <button
                          type="button"
                          className="btn-outline btn-sm"
                          disabled={isDeletingPlan}
                          onClick={() => setEditRecurringTarget(s.plan)}
                        >
                          ปรับยอด / MRR
                        </button>
                      </div>

                      {s.nextDue && (
                        <button
                          type="button"
                          className="btn-primary btn-sm"
                          disabled={
                            busyPaymentIds.has(`${s.plan.id}:${s.nextDue.cycleMonth}`) ||
                            isDeletingPlan
                          }
                          onClick={() => setPayTarget({ kind: 'recurring', item: s.nextDue! })}
                        >
                          จ่ายรอบถัดไป ({s.nextDue.cycleMonth} · ฿{baht(s.nextDue.amount)})
                        </button>
                      )}
                    </div>

                    {isOpen && (
                      <ul className="payment-list" aria-label={`รอบชำระ ${s.plan.title}`}>
                        {pendingCycles.map((item) => {
                          const key = `${s.plan.id}:${item.cycleMonth}`
                          const isBusy = busyPaymentIds.has(key) || isDeletingPlan
                          return (
                            <li key={`pending-${item.cycleMonth}`} className="payment-row">
                              <span className="payment-seq">รอบ {item.cycleMonth}</span>
                              <span className="payment-date">
                                {item.dueDate}
                                {item.daysDelta < 0 && <span className="due-pill is-overdue">ค้าง</span>}
                              </span>
                              <strong className="payment-amt">฿{baht(item.amount)}</strong>
                              <div className="payment-action">
                                <button
                                  type="button"
                                  className="btn-outline btn-sm"
                                  disabled={isBusy}
                                  onClick={() => setPayTarget({ kind: 'recurring', item })}
                                >
                                  จ่ายรอบนี้
                                </button>
                                <button
                                  type="button"
                                  className="btn-link btn-sm"
                                  disabled={isBusy}
                                  onClick={() => void handleMarkRecurringOffLedger(item)}
                                >
                                  มาร์คจ่ายแล้ว
                                </button>
                              </div>
                            </li>
                          )
                        })}
                        {settledRows.map((row) => {
                          const dueDate = recurringDueDateForMonth(row.cycle_month, s.plan.due_day)
                          const isBusy = busyPaymentIds.has(row.id) || isDeletingPlan
                          return (
                            <li key={row.id} className="payment-row is-paid">
                              <span className="payment-seq">รอบ {row.cycle_month}</span>
                              <span className="payment-date">{dueDate}</span>
                              <strong className="payment-amt">฿{baht(Number(row.amount))}</strong>
                              <div className="payment-action">
                                {row.transaction_id !== null ? (
                                  <span className="due-pill is-paid">✓ จ่ายแล้ว</span>
                                ) : (
                                  <>
                                    <span className="due-pill is-paid">✓ นอกสมุด</span>
                                    <button
                                      type="button"
                                      className="btn-link btn-sm"
                                      disabled={isBusy}
                                      onClick={() => void handleUnmarkRecurringOffLedger(s.plan.title, row)}
                                    >
                                      ยกเลิกมาร์ค
                                    </button>
                                  </>
                                )}
                              </div>
                            </li>
                          )
                        })}
                      </ul>
                    )}
                  </article>
                )
              })}

              {showGroupLabels && (
                <h3 className="inst-section-label">แผนผ่อนชำระ — มีจำนวนงวด ({filteredSummaries.length})</h3>
              )}
              {filteredSummaries.map((s) => {
                const isOpen = Boolean(expanded[s.plan.id])
                const isRenaming = renamingId === s.plan.id
                const isDeletingPlan = deletingPlanIds.has(s.plan.id)
                return (
                  <article key={s.plan.id} className="card plan-card">
                    <div className="plan-head">
                      <div className="plan-title-wrap">
                        {isRenaming ? (
                          <form
                            className="plan-edit-form"
                            onSubmit={(e) => {
                              e.preventDefault()
                              void handleRename(s.plan.id)
                            }}
                          >
                            <div className="plan-edit-inputs">
                              <input
                                className="input-base"
                                aria-label="แก้ไขชื่อแผนผ่อนชำระ"
                                placeholder="ชื่อรายการ"
                                value={renameText}
                                disabled={renamingBusy}
                                onChange={(e) => setRenameText(e.target.value)}
                                maxLength={120}
                              />
                              <PaymentChannelSelect
                                ariaLabel="ประเภทหรือบัตรที่ใช้ผ่อน"
                                value={renameChannel}
                                channels={paymentChannels}
                                disabled={renamingBusy}
                                onChange={setRenameChannel}
                                onCreateChannel={handleCreateChannel}
                              />
                            </div>
                            <label className="checkbox-row">
                              <input
                                type="checkbox"
                                checked={renameExcludeBatch}
                                disabled={renamingBusy}
                                onChange={(e) => setRenameExcludeBatch(e.target.checked)}
                              />
                              <span>ยกเว้นจากปุ่ม &quot;จ่ายทั้งหมด&quot;</span>
                            </label>
                            <div className="row">
                              <button
                                type="submit"
                                className="btn-primary btn-sm"
                                disabled={renamingBusy}
                              >
                                {renamingBusy ? 'กำลังบันทึก…' : 'บันทึก'}
                              </button>
                              <button
                                type="button"
                                className="btn-outline btn-sm"
                                disabled={renamingBusy}
                                onClick={() => setRenamingId(null)}
                              >
                                ยกเลิก
                              </button>
                            </div>
                          </form>
                        ) : (
                          <div className="row wrap">
                            <h3>{s.plan.title}</h3>
                            {normalizePaymentChannel(s.plan.payment_channel) && (
                              <span className="badge inst-badge-channel">
                                <CreditCard size={11} strokeWidth={2} aria-hidden="true" />
                                {normalizePaymentChannel(s.plan.payment_channel)}
                              </span>
                            )}
                            {s.plan.is_variable && <span className="badge inst-badge-mrr">ปรับตาม MRR</span>}
                            {s.plan.exclude_from_batch_pay && (
                              <span className="badge inst-badge-muted">ยกเว้นจ่ายรวม</span>
                            )}
                            <span className={`due-pill ${s.isCompleted ? 'is-paid' : s.overdueCount > 0 ? 'is-overdue' : 'is-soon'}`}>
                              {s.isCompleted
                                ? 'ผ่อนครบแล้ว'
                                : s.overdueCount > 0
                                  ? `ค้าง ${s.overdueCount} งวด`
                                  : 'กำลังผ่อน'}
                            </span>
                          </div>
                        )}
                        <small className="text-muted">
                          ยอดรวม ฿{baht(Number(s.plan.total_amount))} · {s.plan.months} งวด · เริ่ม {s.plan.first_due}
                        </small>
                        {(s.plan.mrr_rate != null || s.plan.rate_formula || s.plan.principal_remaining != null) && (
                          <small className="text-muted">
                            {[
                              s.plan.principal_remaining != null
                                ? `เงินต้นคงเหลือ ฿${baht(Number(s.plan.principal_remaining))}`
                                : null,
                              s.plan.mrr_rate != null ? `MRR ${Number(s.plan.mrr_rate)}%` : null,
                              s.plan.rate_formula ? `เรต ${s.plan.rate_formula}` : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </small>
                        )}
                      </div>

                      {!isRenaming && (
                        <div className="row">
                          <button
                            type="button"
                            className="btn-link"
                            disabled={isDeletingPlan}
                            onClick={() => {
                              setRenamingId(s.plan.id)
                              setRenameText(s.plan.title)
                              setRenameChannel(s.plan.payment_channel ?? '')
                              setRenameExcludeBatch(Boolean(s.plan.exclude_from_batch_pay))
                            }}
                          >
                            แก้ไข
                          </button>
                          <button
                            type="button"
                            className="btn-danger"
                            disabled={isDeletingPlan}
                            onClick={() => void handleDelete(s.plan, s.paidCount)}
                          >
                            {isDeletingPlan ? 'กำลังลบ…' : 'ลบ'}
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="plan-progress-wrap">
                      <div className="plan-progress-track" aria-hidden="true">
                        <div className="plan-progress-fill" style={{ width: `${s.progressPct}%` }} />
                      </div>
                      <small className="text-muted">
                        จ่ายแล้ว {s.paidCount}/{s.plan.months} งวด ({s.progressPct}%)
                        {s.retroactiveCount > 0 ? ` · ย้อนหลัง ${s.retroactiveCount} งวด` : ''}
                      </small>
                    </div>

                    <div className="plan-metrics">
                      <div>
                        <small className="text-muted">{s.hasPrincipalOverride ? 'เงินต้นคงเหลือ' : 'คงเหลือ'}</small>
                        <strong className={s.effectiveRemainingDebt > 0 ? 'expense' : 'income'}>
                          ฿{baht(s.effectiveRemainingDebt)}
                        </strong>
                        <small className="text-muted">
                          เหลือ {s.remainingCount} งวด
                          {s.hasPrincipalOverride ? ` · รวมค่างวด ฿${baht(s.remainingAmount)}` : ''}
                        </small>
                      </div>
                      <div>
                        <small className="text-muted">จ่ายแล้ว</small>
                        <strong className="income">฿{baht(s.paidAmount)}</strong>
                        <small className="text-muted">{s.paidCount} งวด</small>
                      </div>
                      <div>
                        <small className="text-muted">ครบกำหนดถัดไป</small>
                        <strong>{s.nextDue ? s.nextDue.due_date : 'ครบทุกงวด'}</strong>
                        <small className="text-muted">
                          {s.nextDue ? `งวดที่ ${s.nextDue.seq} · ฿${baht(Number(s.nextDue.amount))}` : 'ปิดยอดเรียบร้อย'}
                        </small>
                      </div>
                    </div>

                    <div className="plan-footer-actions">
                      <div className="row wrap">
                        <button
                          type="button"
                          className="btn-outline btn-sm"
                          aria-expanded={isOpen}
                          onClick={() => setExpanded((prev) => ({ ...prev, [s.plan.id]: !prev[s.plan.id] }))}
                        >
                          {isOpen ? 'ซ่อนตารางงวด' : `ดูตารางงวด (${s.payments.length} งวด)`}
                        </button>
                        <button
                          type="button"
                          className={s.plan.is_variable ? 'btn-outline btn-sm' : 'btn-link btn-sm'}
                          disabled={isDeletingPlan}
                          onClick={() => setAdjustTarget(s)}
                        >
                          ปรับค่างวด / MRR
                        </button>
                      </div>

                      {s.nextDue && (
                        <button
                          type="button"
                          className="btn-primary btn-sm"
                          disabled={busyPaymentIds.has(s.nextDue.id) || isDeletingPlan}
                          onClick={() =>
                            setPayTarget({ kind: 'installment', plan: s.plan, payment: s.nextDue! })
                          }
                        >
                          จ่ายงวดถัดไป (งวด {s.nextDue.seq} · ฿{baht(Number(s.nextDue.amount))})
                        </button>
                      )}
                    </div>

                    {isOpen && (
                      <ul className="payment-list" aria-label={`ตารางงวด ${s.plan.title}`}>
                        {s.payments.map((p) => {
                          const isPaid = isInstallmentPaid(p)
                          const isRetroPaid = p.transaction_id === null && (p.paid_on ?? null) !== null
                          const isOverdue = !isPaid && p.due_date < today
                          const isBusy = busyPaymentIds.has(p.id) || isDeletingPlan
                          return (
                            <li key={p.id} className={`payment-row ${isPaid ? 'is-paid' : ''}`}>
                              <span className="payment-seq">งวด {p.seq}/{s.plan.months}</span>
                              <span className="payment-date">
                                {p.due_date}
                                {isOverdue && <span className="due-pill is-overdue">ค้าง</span>}
                              </span>
                              <strong className="payment-amt">฿{baht(Number(p.amount))}</strong>
                              <div className="payment-action">
                                {p.transaction_id !== null ? (
                                  <span className="due-pill is-paid">✓ จ่ายแล้ว</span>
                                ) : isRetroPaid ? (
                                  <>
                                    <span className="due-pill is-paid">✓ ย้อนหลัง</span>
                                    <button
                                      type="button"
                                      className="btn-link btn-sm"
                                      disabled={isBusy}
                                      onClick={() => void handleUnmarkRetro(s.plan.title, p)}
                                    >
                                      ยกเลิกย้อนหลัง
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      className="btn-outline btn-sm"
                                      disabled={isBusy}
                                      onClick={() =>
                                        setPayTarget({ kind: 'installment', plan: s.plan, payment: p })
                                      }
                                    >
                                      จ่ายงวดนี้
                                    </button>
                                    <button
                                      type="button"
                                      className="btn-link btn-sm"
                                      disabled={isBusy}
                                      onClick={() => void handleMarkRetro(s.plan.title, p)}
                                    >
                                      มาร์คจ่ายแล้ว
                                    </button>
                                  </>
                                )}
                              </div>
                            </li>
                          )
                        })}
                      </ul>
                    )}
                  </article>
                )
              })}
            </div>
          )}
        </div>
      </section>

      {payTarget && (
        <PayInstallmentModal
          target={payTarget}
          books={books}
          onClose={() => setPayTarget(null)}
          onConfirm={handlePayConfirm}
        />
      )}

      {adjustTarget && (
        <AdjustInstallmentModal
          summary={adjustTarget}
          onClose={() => setAdjustTarget(null)}
          onSave={handleAdjustSave}
        />
      )}

      {editRecurringTarget && (
        <EditRecurringModal
          plan={editRecurringTarget}
          channels={paymentChannels}
          onCreateChannel={handleCreateChannel}
          onClose={() => setEditRecurringTarget(null)}
          onSave={handleEditRecurringSave}
        />
      )}

      {manageChannelsOpen && (
        <ManageChannelsModal
          channels={paymentChannels}
          usageByKey={totalChannelUsage.counts}
          onClose={() => setManageChannelsOpen(false)}
          onCreate={handleCreateChannel}
          onRename={handleRenameChannel}
          onDelete={handleDeleteChannel}
        />
      )}

      {batchPayOpen && (
        <BatchPayModal
          planSummaries={summaries}
          recurringSummaries={recurringSummaries}
          books={books}
          todayYmd={today}
          initialChannelFilter={effectiveChannelFilter}
          channelFilterLabel={channelFilterLabel}
          onClose={() => setBatchPayOpen(false)}
          onConfirm={handleBatchPayConfirm}
        />
      )}
    </div>
  )
}
