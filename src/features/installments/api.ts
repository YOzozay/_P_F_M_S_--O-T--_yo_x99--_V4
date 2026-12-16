import { normalizePaymentChannel } from '../../lib/installments'
import { supabase, unwrap } from '../../lib/supabase'
import type {
  BookOption,
  BookRole,
  InstallmentPayment,
  InstallmentPlan,
  PaymentChannel,
  RecurringObligation,
  RecurringSettlement,
} from '../../lib/types'

const CHANNEL_COLS = 'id,user_id,name'
const PLAN_COLS =
  'id,user_id,title,total_amount,months,first_due,initial_paid_months,is_variable,principal_remaining,mrr_rate,rate_formula,payment_channel,exclude_from_batch_pay'
const PAYMENT_COLS = 'id,plan_id,seq,due_date,amount,transaction_id,paid_on'
const RECURRING_COLS =
  'id,user_id,title,monthly_amount,due_day,start_month,principal_remaining,mrr_rate,rate_formula,payment_channel,exclude_from_batch_pay,is_active'
const SETTLEMENT_COLS = 'id,recurring_id,cycle_month,amount,transaction_id,paid_on'

interface BookMemberRow {
  role: BookRole
  books: { id: string; name: string; created_at?: string } | { id: string; name: string; created_at?: string }[] | null
}

/** รายชื่อสมุดที่ผู้ใช้บันทึกค่าใช้จ่ายได้ (owner / editor) เรียงสมุดหลักของตัวเองไว้บนสุด */
export async function listEditableBooks(userId: string): Promise<BookOption[]> {
  const rows = unwrap(
    await supabase
      .from('book_members')
      .select('role, books(id, name, created_at)')
      .eq('user_id', userId)
      .in('role', ['owner', 'editor']),
  ) as BookMemberRow[]

  const list: (BookOption & { createdAt: string })[] = []
  for (const r of rows) {
    const book = Array.isArray(r.books) ? r.books[0] : r.books
    if (!book) continue
    list.push({
      id: book.id,
      name: book.name,
      role: r.role,
      createdAt: book.created_at ?? '',
    })
  }
  return list
    .sort((a, b) => {
      if (a.role !== b.role) return a.role === 'owner' ? -1 : 1
      return a.createdAt.localeCompare(b.createdAt)
    })
    .map(({ id, name, role }) => ({ id, name, role }))
}

export async function listPaymentChannels(userId: string): Promise<PaymentChannel[]> {
  const rows = unwrap(
    await supabase
      .from('payment_channels')
      .select(CHANNEL_COLS)
      .eq('user_id', userId)
      .order('created_at', { ascending: true })
      .order('id'),
  ) as PaymentChannel[]

  return rows.sort((a, b) => a.name.localeCompare(b.name, 'th', { numeric: true }))
}

export async function createPaymentChannel(userId: string, rawName: string): Promise<PaymentChannel> {
  const clean = normalizePaymentChannel(rawName)
  if (!clean) throw new Error('กรุณากรอกชื่อบัตรหรือประเภทการผ่อน')

  const { data, error } = await supabase
    .from('payment_channels')
    .insert({ user_id: userId, name: clean })
    .select(CHANNEL_COLS)
    .single()

  if (error) {
    if (error.code === '23505' || /duplicate key|unique/i.test(error.message)) {
      throw new Error(`มี "${clean}" อยู่ในรายการบัตรแล้ว`)
    }
    throw new Error(error.message)
  }
  return data as PaymentChannel
}

export async function renamePaymentChannel(id: string, rawNewName: string): Promise<string> {
  const clean = normalizePaymentChannel(rawNewName)
  if (!clean) throw new Error('กรุณากรอกชื่อบัตรหรือประเภทการผ่อน')

  const { data, error } = await supabase.rpc('rename_payment_channel', {
    p_id: id,
    p_new_name: clean,
  })
  if (error) {
    if (error.code === '23505' || /duplicate key|unique/i.test(error.message)) {
      throw new Error(`มี "${clean}" อยู่ในรายการบัตรแล้ว`)
    }
    throw new Error(error.message)
  }
  return String(data ?? clean)
}

export async function deletePaymentChannel(id: string): Promise<void> {
  const { error } = await supabase.rpc('delete_payment_channel', { p_id: id })
  if (error) throw new Error(error.message)
}

export async function listPlansWithPayments(userId: string): Promise<{
  plans: InstallmentPlan[]
  paymentsByPlan: Record<string, InstallmentPayment[]>
}> {
  const plans = unwrap(
    await supabase
      .from('installment_plans')
      .select(PLAN_COLS)
      .eq('user_id', userId)
      .order('first_due', { ascending: false })
      .order('id'),
  ) as InstallmentPlan[]

  if (plans.length === 0) return { plans: [], paymentsByPlan: {} }

  const payments: InstallmentPayment[] = []
  for (;;) {
    const page = unwrap(
      await supabase
        .from('installment_payments')
        .select(PAYMENT_COLS)
        .order('seq')
        .order('id')
        .range(payments.length, payments.length + 499),
    ) as InstallmentPayment[]
    payments.push(...page)
    if (page.length === 0) break
  }

  const paymentsByPlan: Record<string, InstallmentPayment[]> = {}
  for (const p of plans) paymentsByPlan[p.id] = []
  for (const pay of payments) {
    const bucket = paymentsByPlan[pay.plan_id]
    if (bucket) bucket.push(pay)
  }
  return { plans, paymentsByPlan }
}

export async function createPlan(
  userId: string,
  input: {
    title: string
    total_amount: number
    months: number
    first_due: string
    initial_paid_months?: number
    is_variable?: boolean
    principal_remaining?: number | null
    mrr_rate?: number | null
    rate_formula?: string | null
    payment_channel?: string | null
    exclude_from_batch_pay?: boolean
  },
): Promise<InstallmentPlan> {
  return unwrap(
    await supabase
      .from('installment_plans')
      .insert({
        user_id: userId,
        title: input.title,
        total_amount: input.total_amount,
        months: input.months,
        first_due: input.first_due,
        initial_paid_months: input.initial_paid_months ?? 0,
        is_variable: input.is_variable ?? false,
        principal_remaining: input.principal_remaining ?? null,
        mrr_rate: input.mrr_rate ?? null,
        rate_formula: input.rate_formula?.trim() ? input.rate_formula.trim() : null,
        payment_channel: normalizePaymentChannel(input.payment_channel),
        exclude_from_batch_pay: Boolean(input.exclude_from_batch_pay),
      })
      .select(PLAN_COLS)
      .single(),
  )
}

export async function adjustPlan(input: {
  planId: string
  fromSeq: number | null
  toSeq: number | null
  newAmount: number | null
  isVariable: boolean
  principalRemaining: number | null
  mrrRate: number | null
  rateFormula: string | null
}): Promise<number> {
  const { data, error } = await supabase.rpc('adjust_installment_plan', {
    p_plan: input.planId,
    p_from_seq: input.fromSeq,
    p_to_seq: input.toSeq,
    p_new_amount: input.newAmount,
    p_is_variable: input.isVariable,
    p_principal_remaining: input.principalRemaining,
    p_mrr_rate: input.mrrRate,
    p_rate_formula: input.rateFormula,
  })
  if (error) throw new Error(error.message)
  return Number(data ?? 0)
}

export async function markPaymentPaidRetroactive(paymentId: string, paidOn: string): Promise<void> {
  unwrap(
    await supabase
      .from('installment_payments')
      .update({ paid_on: paidOn })
      .eq('id', paymentId)
      .is('transaction_id', null)
      .select('id')
      .single(),
  )
}

export async function unmarkPaymentPaidRetroactive(paymentId: string): Promise<void> {
  unwrap(
    await supabase
      .from('installment_payments')
      .update({ paid_on: null })
      .eq('id', paymentId)
      .is('transaction_id', null)
      .select('id')
      .single(),
  )
}

export async function updatePlanMeta(
  id: string,
  patch: { title: string; payment_channel: string | null; exclude_from_batch_pay?: boolean },
): Promise<void> {
  const payload: Record<string, unknown> = {
    title: patch.title,
    payment_channel: normalizePaymentChannel(patch.payment_channel),
  }
  if (typeof patch.exclude_from_batch_pay === 'boolean') {
    payload.exclude_from_batch_pay = patch.exclude_from_batch_pay
  }
  unwrap(
    await supabase
      .from('installment_plans')
      .update(payload)
      .eq('id', id)
      .select('id')
      .single(),
  )
}

export async function deletePlan(id: string): Promise<void> {
  unwrap(
    await supabase
      .from('installment_plans')
      .delete()
      .eq('id', id)
      .select('id')
      .single(),
  )
}

export interface PayResult {
  transactionId: string | null
  alreadyPaid: boolean
}

/**
 * เรียก RPC pay_installment (สร้างรายจ่ายในสมุด + ผูกงวดใน transaction เดียว)
 * ถ้าถูกจ่ายไปแล้วก่อนหน้า (concurrency) คืน alreadyPaid: true แทน throw เพื่อรีเฟรช UI อย่างปลอดภัย
 */
export async function payInstallment(
  paymentId: string,
  bookId: string,
  paidOn: string,
): Promise<PayResult> {
  const { data, error } = await supabase.rpc('pay_installment', {
    payment: paymentId,
    book: bookId,
    paid_on: paidOn,
  })
  if (error) {
    if (/already paid/i.test(error.message)) {
      return { transactionId: null, alreadyPaid: true }
    }
    throw new Error(error.message)
  }
  return { transactionId: data as string, alreadyPaid: false }
}

export async function listRecurringWithSettlements(userId: string): Promise<{
  plans: RecurringObligation[]
  settlementsByPlan: Record<string, RecurringSettlement[]>
}> {
  const plans = unwrap(
    await supabase
      .from('recurring_obligations')
      .select(RECURRING_COLS)
      .eq('user_id', userId)
      .order('is_active', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id'),
  ) as RecurringObligation[]

  if (plans.length === 0) return { plans: [], settlementsByPlan: {} }

  const rows: RecurringSettlement[] = []
  for (;;) {
    const page = unwrap(
      await supabase
        .from('recurring_settlements')
        .select(SETTLEMENT_COLS)
        .order('cycle_month', { ascending: false })
        .order('id')
        .range(rows.length, rows.length + 499),
    ) as RecurringSettlement[]
    rows.push(...page)
    if (page.length === 0) break
  }

  const settlementsByPlan: Record<string, RecurringSettlement[]> = {}
  for (const p of plans) settlementsByPlan[p.id] = []
  for (const row of rows) {
    const bucket = settlementsByPlan[row.recurring_id]
    if (bucket) bucket.push(row)
  }
  return { plans, settlementsByPlan }
}

export async function createRecurringPlan(
  userId: string,
  input: {
    title: string
    monthly_amount: number
    due_day: number
    start_month: string
    principal_remaining: number | null
    mrr_rate: number | null
    rate_formula: string | null
    payment_channel?: string | null
    exclude_from_batch_pay?: boolean
  },
): Promise<RecurringObligation> {
  return unwrap(
    await supabase
      .from('recurring_obligations')
      .insert({
        user_id: userId,
        title: input.title,
        monthly_amount: input.monthly_amount,
        due_day: input.due_day,
        start_month: input.start_month,
        principal_remaining: input.principal_remaining,
        mrr_rate: input.mrr_rate,
        rate_formula: input.rate_formula?.trim() ? input.rate_formula.trim() : null,
        payment_channel: normalizePaymentChannel(input.payment_channel),
        exclude_from_batch_pay: Boolean(input.exclude_from_batch_pay),
        is_active: true,
      })
      .select(RECURRING_COLS)
      .single(),
  )
}

export async function updateRecurringPlan(
  id: string,
  patch: {
    title: string
    monthly_amount: number
    due_day: number
    start_month: string
    principal_remaining: number | null
    mrr_rate: number | null
    rate_formula: string | null
    payment_channel?: string | null
    exclude_from_batch_pay?: boolean
    is_active: boolean
  },
): Promise<void> {
  const payload: Record<string, unknown> = {
    title: patch.title,
    monthly_amount: patch.monthly_amount,
    due_day: patch.due_day,
    start_month: patch.start_month,
    principal_remaining: patch.principal_remaining,
    mrr_rate: patch.mrr_rate,
    rate_formula: patch.rate_formula?.trim() ? patch.rate_formula.trim() : null,
    payment_channel: normalizePaymentChannel(patch.payment_channel),
    is_active: patch.is_active,
  }
  if (typeof patch.exclude_from_batch_pay === 'boolean') {
    payload.exclude_from_batch_pay = patch.exclude_from_batch_pay
  }
  unwrap(
    await supabase
      .from('recurring_obligations')
      .update(payload)
      .eq('id', id)
      .select('id')
      .single(),
  )
}

export async function deleteRecurringPlan(id: string): Promise<void> {
  unwrap(
    await supabase
      .from('recurring_obligations')
      .delete()
      .eq('id', id)
      .select('id')
      .single(),
  )
}

export async function payRecurring(
  recurringId: string,
  cycleMonth: string,
  bookId: string,
  paidOn: string,
  customAmount?: number | null,
): Promise<PayResult> {
  const { data, error } = await supabase.rpc('pay_recurring_bill', {
    p_recurring: recurringId,
    p_cycle_month: cycleMonth,
    p_book: bookId,
    p_paid_on: paidOn,
    p_amount: customAmount ?? null,
  })
  if (error) {
    if (/already paid/i.test(error.message)) {
      return { transactionId: null, alreadyPaid: true }
    }
    throw new Error(error.message)
  }
  return { transactionId: data as string, alreadyPaid: false }
}

export async function markRecurringPaidOffLedger(
  recurringId: string,
  cycleMonth: string,
  amount: number,
  paidOn: string,
): Promise<'marked' | 'already_paid'> {
  const existing = unwrap(
    await supabase
      .from('recurring_settlements')
      .select('id,transaction_id,paid_on')
      .eq('recurring_id', recurringId)
      .eq('cycle_month', cycleMonth)
      .maybeSingle(),
  ) as { id: string; transaction_id: string | null; paid_on: string | null } | null

  if (existing && (existing.transaction_id !== null || existing.paid_on !== null)) {
    return 'already_paid'
  }
  if (existing) {
    unwrap(
      await supabase
        .from('recurring_settlements')
        .update({ amount, paid_on: paidOn })
        .eq('id', existing.id)
        .is('transaction_id', null)
        .select('id')
        .single(),
    )
    return 'marked'
  }
  unwrap(
    await supabase
      .from('recurring_settlements')
      .insert({
        recurring_id: recurringId,
        cycle_month: cycleMonth,
        amount,
        paid_on: paidOn,
      })
      .select('id')
      .single(),
  )
  return 'marked'
}

export interface BatchPayItemPayload {
  kind: 'installment' | 'recurring'
  payment_id?: string
  recurring_id?: string
  cycle_month?: string
  amount?: number | null
}

export interface BatchPayResult {
  paidCount: number
  skippedCount: number
  totalAmount: number
}

/** จ่ายหลายรายการพร้อมกันใน transaction เดียวผ่าน RPC pay_batch_obligations */
export async function payBatchObligations(
  items: BatchPayItemPayload[],
  bookId: string,
  paidOn: string,
): Promise<BatchPayResult> {
  const { data, error } = await supabase.rpc('pay_batch_obligations', {
    p_items: items,
    p_book: bookId,
    p_paid_on: paidOn,
  })
  if (error) throw new Error(error.message)
  const raw = (data ?? {}) as { paid_count?: number; skipped_count?: number; total_amount?: number | string }
  return {
    paidCount: Number(raw.paid_count ?? 0),
    skippedCount: Number(raw.skipped_count ?? 0),
    totalAmount: Number(raw.total_amount ?? 0),
  }
}

export async function updateBatchPayExclusions(
  changes: { kind: 'installment' | 'recurring'; planId: string; excluded: boolean }[],
): Promise<void> {
  if (changes.length === 0) return
  await Promise.all(
    changes.map(async (c) => {
      const table = c.kind === 'installment' ? 'installment_plans' : 'recurring_obligations'
      unwrap(
        await supabase
          .from(table)
          .update({ exclude_from_batch_pay: c.excluded })
          .eq('id', c.planId)
          .select('id')
          .single(),
      )
    }),
  )
}

export async function unmarkRecurringPaidOffLedger(settlementId: string): Promise<void> {
  unwrap(
    await supabase
      .from('recurring_settlements')
      .delete()
      .eq('id', settlementId)
      .is('transaction_id', null)
      .select('id')
      .maybeSingle(),
  )
}
