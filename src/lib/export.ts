import type {
  BookOption,
  Category,
  InstallmentPayment,
  InstallmentPlan,
  OtEntry,
  OtSettings,
  SalaryHistoryItem,
  Transaction,
  WorkDay,
} from './types.ts'

/** ป้องกัน Excel formula injection สำหรับข้อความที่ขึ้นต้นด้วย =, +, -, @ */
export function csvCell(value: string | number | null | undefined): string {
  const raw = value == null ? '' : String(value)
  const safe = /^[=+\-@]/.test(raw) && typeof value === 'string' ? `'${raw}` : raw
  return `"${safe.replace(/"/g, '""')}"`
}

export function buildCsv(header: string[], rows: (string | number | null | undefined)[][]): string {
  const lines = [header.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))]
  return `\uFEFF${lines.join('\r\n')}`
}

export function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

export interface FullBackupPayload {
  version: 1
  exportedAt: string
  user: { id: string; email: string; display_name: string | null }
  books: BookOption[]
  categories: (Category & { book_id: string })[]
  transactions: (Transaction & { book_id: string })[]
  ot_settings: OtSettings | null
  salary_history: SalaryHistoryItem[]
  ot_entries: OtEntry[]
  work_days: WorkDay[]
  installment_plans: InstallmentPlan[]
  installment_payments: InstallmentPayment[]
}

export function formatBackupJson(payload: FullBackupPayload): string {
  return JSON.stringify(payload, null, 2)
}

export function transactionsToCsv(
  rows: (Transaction & { book_id: string })[],
  books: BookOption[],
  categories: (Category & { book_id: string })[],
): string {
  const bookName = new Map(books.map((b) => [b.id, b.name]))
  const catName = new Map(categories.map((c) => [c.id, c.name]))

  const header = ['สมุดบัญชี', 'วันที่', 'ประเภท', 'หมวดหมู่', 'จำนวนเงิน(บาท)', 'บันทึก', 'ผู้บันทึก']
  const body = rows.map((r) => [
    bookName.get(r.book_id) ?? 'ไม่ทราบสมุด',
    r.occurred_on,
    r.kind === 'income' ? 'รายรับ' : 'รายจ่าย',
    r.category_id ? (catName.get(r.category_id) ?? 'ไม่ระบุ') : 'ไม่ระบุ',
    Number(r.amount).toFixed(2),
    r.note ?? '',
    r.creator_name ?? r.created_by ?? '',
  ])
  return buildCsv(header, body)
}

export function installmentsToCsv(
  plans: InstallmentPlan[],
  paymentsByPlan: Record<string, InstallmentPayment[]>,
): string {
  const header = ['รายการผ่อน', 'งวดที่', 'จำนวนงวดทั้งหมด', 'วันครบกำหนด', 'ค่างวด(บาท)', 'สถานะ']
  const body: (string | number | null)[][] = []
  for (const plan of plans) {
    const payments = [...(paymentsByPlan[plan.id] ?? [])].sort((a, b) => a.seq - b.seq)
    for (const p of payments) {
      body.push([
        plan.title,
        p.seq,
        plan.months,
        p.due_date,
        Number(p.amount).toFixed(2),
        p.transaction_id ? 'จ่ายแล้ว' : p.paid_on ? 'จ่ายแล้ว (ย้อนหลัง)' : 'รอชำระ',
      ])
    }
  }
  return buildCsv(header, body)
}
