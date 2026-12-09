/** แปลงข้อความเป็นจำนวนเงิน คืน null ถ้าไม่ถูกต้อง (ทศนิยมไม่เกิน 2 ตำแหน่ง, ตรงกับ numeric(12,2)) */
export function parseAmount(input: string): number | null {
  const s = input.replace(/,/g, '').trim()
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(s)) return null
  const n = Number(s)
  return n > 0 ? n : null
}

/** รวมยอดเป็นสตางค์ (integer) กันปัญหา floating point */
export function summarize(rows: { kind: 'income' | 'expense'; amount: number }[]) {
  let income = 0
  let expense = 0
  for (const r of rows) {
    const satang = Math.round(Number(r.amount) * 100)
    if (r.kind === 'income') income += satang
    else expense += satang
  }
  return { income: income / 100, expense: expense / 100, balance: (income - expense) / 100 }
}

export const toSatang = (n: number) => Math.round(Number(n) * 100)

export const baht = (n: number) =>
  n.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export function formatBaht(amount: number): string {
  const satang = Math.round(Number(amount) * 100)
  if (satang === 0) return '฿0.00'
  return `${satang < 0 ? '−' : ''}฿${baht(Math.abs(satang) / 100)}`
}

export function formatBahtSigned(amount: number): string {
  const satang = Math.round(Number(amount) * 100)
  if (satang === 0) return '฿0.00'
  return `${satang > 0 ? '+' : '−'}฿${baht(Math.abs(satang) / 100)}`
}
