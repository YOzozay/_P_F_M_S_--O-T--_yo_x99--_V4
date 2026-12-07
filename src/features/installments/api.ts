import { supabase, unwrap } from '../../lib/supabase'
import type { BookOption, BookRole, InstallmentPayment, InstallmentPlan } from '../../lib/types'

const PLAN_COLS = 'id,user_id,title,total_amount,months,first_due,initial_paid_months'
const PAYMENT_COLS = 'id,plan_id,seq,due_date,amount,transaction_id,paid_on'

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
      })
      .select(PLAN_COLS)
      .single(),
  )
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

export async function renamePlan(id: string, title: string): Promise<void> {
  unwrap(
    await supabase
      .from('installment_plans')
      .update({ title })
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
