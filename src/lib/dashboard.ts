import { toSatang } from './money.ts'
import type { Category, Transaction } from './types.ts'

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
