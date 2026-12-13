import { supabase, unwrap } from '../../lib/supabase'
import { monthRange } from '../../lib/date'
import type { Category, Kind, Transaction } from '../../lib/types'

/** สมุดส่วนตัว = สมุดแรกที่ผู้ใช้เป็นเจ้าของ (trigger สร้างให้ตอนสมัคร) */
export async function getPersonalBookId(userId: string): Promise<string> {
  const rows = unwrap(await supabase.from('books').select('id')
    .eq('owner_id', userId).order('created_at').limit(1))
  if (rows.length) return rows[0].id
  // เผื่อบัญชีที่สมัครก่อนติดตั้ง trigger
  return unwrap<{ id: string }>(await supabase.from('books').insert({ name: 'ส่วนตัว' }).select('id').single()).id
}

export async function listCategories(bookId: string): Promise<Category[]> {
  return unwrap(await supabase.from('categories').select('id,name,kind')
    .eq('book_id', bookId).order('name'))
}

export async function addCategory(bookId: string, name: string, kind: Kind): Promise<Category> {
  return unwrap(await supabase.from('categories')
    .insert({ book_id: bookId, name, kind }).select('id,name,kind').single())
}

interface TxJoinRow {
  id: string
  kind: Kind
  category_id: string | null
  amount: number
  occurred_on: string
  note: string | null
  created_by: string | null
  profiles: { display_name: string | null } | { display_name: string | null }[] | null
}

export async function listTransactionsInRange(
  bookId: string,
  from: string,
  to: string,
): Promise<Transaction[]> {
  const all: Transaction[] = []
  // Data API จำกัดจำนวนแถวต่อครั้ง จึงดึงเป็นหน้าจนกว่าจะหมด
  for (;;) {
    const page = unwrap(await supabase.from('transactions')
      .select('id,kind,category_id,amount,occurred_on,note,created_by,profiles(display_name)')
      .eq('book_id', bookId).gte('occurred_on', from).lt('occurred_on', to)
      .order('occurred_on', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id')
      .range(all.length, all.length + 499)) as TxJoinRow[]
    for (const r of page) {
      const prof = Array.isArray(r.profiles) ? r.profiles[0] : r.profiles
      all.push({
        id: r.id,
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

export async function listTransactions(bookId: string, month: string): Promise<Transaction[]> {
  const { from, to } = monthRange(month)
  return listTransactionsInRange(bookId, from, to)
}

export async function getEarliestTransactionMonth(bookId: string): Promise<string | null> {
  const row = unwrap(
    await supabase
      .from('transactions')
      .select('occurred_on')
      .eq('book_id', bookId)
      .order('occurred_on', { ascending: true })
      .limit(1)
      .maybeSingle(),
  ) as { occurred_on: string } | null
  return row?.occurred_on ? row.occurred_on.slice(0, 7) : null
}

export type TransactionInput = Omit<Transaction, 'id'>

/** มี id = แก้ไข, ไม่มี = เพิ่มใหม่ */
export async function saveTransaction(bookId: string, input: TransactionInput, id?: string) {
  const query = id
    ? supabase.from('transactions').update(input).eq('id', id)
    : supabase.from('transactions').insert({ ...input, book_id: bookId })
  // select กลับมา: ถ้า RLS บล็อก update จะได้ 0 แถวโดยไม่มี error
  unwrap(await query.select('id').single())
}

export async function deleteTransaction(id: string) {
  unwrap(await supabase.from('transactions').delete().eq('id', id).select('id').single())
}
