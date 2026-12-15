import type { FullBackupPayload } from '../../lib/export'
import { supabase, unwrap } from '../../lib/supabase'
import type { Category, Kind, Transaction } from '../../lib/types'
import * as instApi from '../installments/api'
import * as otApi from '../ot/api'
import * as sharingApi from '../sharing/api'

interface RawTxRow {
  id: string
  book_id: string
  kind: Kind
  category_id: string | null
  amount: number
  occurred_on: string
  note: string | null
  created_by: string | null
  profiles: { display_name: string | null } | { display_name: string | null }[] | null
}

async function listAllCategoriesForBooks(bookIds: string[]): Promise<(Category & { book_id: string })[]> {
  if (bookIds.length === 0) return []
  return unwrap(
    await supabase
      .from('categories')
      .select('id,book_id,name,kind')
      .in('book_id', bookIds)
      .order('name'),
  ) as (Category & { book_id: string })[]
}

async function listAllTransactionsForBooks(bookIds: string[]): Promise<(Transaction & { book_id: string })[]> {
  if (bookIds.length === 0) return []
  const all: (Transaction & { book_id: string })[] = []
  for (;;) {
    const page = unwrap(
      await supabase
        .from('transactions')
        .select('id,book_id,kind,category_id,amount,occurred_on,note,created_by,profiles(display_name)')
        .in('book_id', bookIds)
        .order('occurred_on', { ascending: false })
        .order('id')
        .range(all.length, all.length + 499),
    ) as RawTxRow[]

    for (const r of page) {
      const prof = Array.isArray(r.profiles) ? r.profiles[0] : r.profiles
      all.push({
        id: r.id,
        book_id: r.book_id,
        kind: r.kind,
        category_id: r.category_id,
        amount: Number(r.amount),
        occurred_on: r.occurred_on,
        note: r.note,
        created_by: r.created_by,
        creator_name: prof?.display_name ?? null,
      })
    }
    if (page.length === 0) return all
  }
}

export async function fetchFullBackup(userId: string, userEmail: string): Promise<FullBackupPayload> {
  const [profile, books, otSettings, salaryHistory, otEntries, workDays, instData, recData, paymentChannels] = await Promise.all([
    supabase.from('profiles').select('display_name').eq('id', userId).maybeSingle(),
    sharingApi.listBooks(userId),
    otApi.getOtSettings(userId),
    otApi.listSalaryHistory(userId),
    otApi.listOtEntries(userId),
    otApi.listWorkDays(userId),
    instApi.listPlansWithPayments(userId),
    instApi.listRecurringWithSettlements(userId),
    instApi.listPaymentChannels(userId),
  ])

  const profileRow = unwrap(profile) as { display_name: string | null } | null
  const bookIds = books.map((b) => b.id)
  const [categories, transactions] = await Promise.all([
    listAllCategoriesForBooks(bookIds),
    listAllTransactionsForBooks(bookIds),
  ])

  const installmentPayments = Object.values(instData.paymentsByPlan).flat()
  const recurringSettlements = Object.values(recData.settlementsByPlan).flat()

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    user: {
      id: userId,
      email: userEmail,
      display_name: profileRow?.display_name ?? null,
    },
    books,
    categories,
    transactions,
    ot_settings: otSettings,
    salary_history: salaryHistory,
    ot_entries: otEntries,
    work_days: workDays,
    installment_plans: instData.plans,
    installment_payments: installmentPayments,
    payment_channels: paymentChannels,
    recurring_obligations: recData.plans,
    recurring_settlements: recurringSettlements,
  }
}
