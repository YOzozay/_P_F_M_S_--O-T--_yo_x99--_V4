import test from 'node:test'
import assert from 'node:assert/strict'
import { topExpenseCategories } from './dashboard.ts'
import {
  buildCsv,
  csvCell,
  formatBackupJson,
  installmentsToCsv,
  transactionsToCsv,
} from './export.ts'
import type { BookOption, Category, InstallmentPayment, InstallmentPlan, Transaction } from './types.ts'

test('csvCell ป้องกัน Excel formula injection และ escape เครื่องหมายคำพูด', () => {
  assert.equal(csvCell('=SUM(A1:A2)'), '"\'=SUM(A1:A2)"')
  assert.equal(csvCell('+123'), '"\'+123"')
  assert.equal(csvCell('-50'), '"\'-50"')
  assert.equal(csvCell('@cmd'), '"\'@cmd"')
  assert.equal(csvCell('ปกติ "OK"'), '"ปกติ ""OK"""')
  assert.equal(csvCell(100), '"100"')
})

test('transactionsToCsv และ installmentsToCsv ส่งออก UTF-8 BOM ครบถ้วน', () => {
  const books: BookOption[] = [{ id: 'b1', name: 'ส่วนตัว', role: 'owner' }]
  const categories: (Category & { book_id: string })[] = [
    { id: 'c1', book_id: 'b1', name: 'อาหาร', kind: 'expense' },
  ]
  const txs: (Transaction & { book_id: string })[] = [
    {
      id: 't1',
      book_id: 'b1',
      kind: 'expense',
      category_id: 'c1',
      amount: 120.5,
      occurred_on: '2026-12-06',
      note: '=test',
      created_by: 'u1',
      creator_name: 'สมชาย',
    },
  ]

  const txCsv = transactionsToCsv(txs, books, categories)
  assert.ok(txCsv.startsWith('\uFEFF'))
  assert.ok(txCsv.includes('"ส่วนตัว"'))
  assert.ok(txCsv.includes('"120.50"'))
  assert.ok(txCsv.includes('"\'=test"'))

  const plans: InstallmentPlan[] = [
    { id: 'p1', user_id: 'u1', title: 'ประกัน', total_amount: 1000, months: 2, first_due: '2026-12-01' },
  ]
  const paymentsByPlan: Record<string, InstallmentPayment[]> = {
    p1: [
      { id: 'pay2', plan_id: 'p1', seq: 2, due_date: '2027-01-01', amount: 500, transaction_id: null, paid_on: '2026-12-02' },
      { id: 'pay1', plan_id: 'p1', seq: 1, due_date: '2026-12-01', amount: 500, transaction_id: 'tx1' },
      { id: 'pay3', plan_id: 'p1', seq: 3, due_date: '2027-02-01', amount: 500, transaction_id: null },
    ],
  }
  const instCsv = installmentsToCsv(plans, paymentsByPlan)
  assert.ok(instCsv.includes('"ประกัน"'))
  assert.ok(instCsv.includes('"จ่ายแล้ว"'))
  assert.ok(instCsv.includes('"จ่ายแล้ว (ย้อนหลัง)"'))
  assert.ok(instCsv.includes('"รอชำระ"'))
  assert.ok(instCsv.indexOf('2026-12-01') < instCsv.indexOf('2027-01-01'))

  const csv = buildCsv(['A'], [['ok']])
  assert.equal(csv, '\uFEFF"A"\r\n"ok"')
})

test('formatBackupJson แปลงข้อมูลทั้งหมดเป็น JSON ที่อ่านได้', () => {
  const json = formatBackupJson({
    version: 1,
    exportedAt: '2026-12-07T00:00:00.000Z',
    user: { id: 'u1', email: 'u@gmail.com', display_name: 'Tester' },
    books: [],
    categories: [],
    transactions: [],
    ot_settings: null,
    salary_history: [],
    ot_entries: [],
    work_days: [],
    installment_plans: [],
    installment_payments: [],
  })
  const parsed = JSON.parse(json)
  assert.equal(parsed.version, 1)
  assert.equal(parsed.user.email, 'u@gmail.com')
})

test('topExpenseCategories จัดอันดับหมวดรายจ่ายสูงสุดด้วยสตางค์', () => {
  const cats: Pick<Category, 'id' | 'name'>[] = [
    { id: 'c1', name: 'อาหาร' },
    { id: 'c2', name: 'เดินทาง' },
  ]
  const rows: Pick<Transaction, 'kind' | 'category_id' | 'amount'>[] = [
    { kind: 'income', category_id: 'c1', amount: 10000 },
    { kind: 'expense', category_id: 'c1', amount: 300 },
    { kind: 'expense', category_id: 'c2', amount: 100 },
    { kind: 'expense', category_id: null, amount: 100 },
  ]
  const top = topExpenseCategories(rows, cats, 4)
  assert.equal(top.length, 3)
  assert.equal(top[0].name, 'อาหาร')
  assert.equal(top[0].amount, 300)
  assert.equal(top[0].pct, 60)
  assert.equal(top[2].name, 'ไม่ระบุหมวด')
})
