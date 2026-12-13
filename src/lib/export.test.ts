import test from 'node:test'
import assert from 'node:assert/strict'
import {
  summarizeMonthInstallments,
  summarizeMonthlyCashflow,
  topExpenseCategories,
} from './dashboard.ts'
import { summarizePlan } from './installments.ts'
import {
  buildCsv,
  csvCell,
  formatBackupJson,
  installmentsToCsv,
  recurringToCsv,
  transactionsToCsv,
} from './export.ts'
import type {
  BookOption,
  Category,
  InstallmentPayment,
  InstallmentPlan,
  RecurringObligation,
  RecurringSettlement,
  Transaction,
} from './types.ts'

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

  const recPlans: RecurringObligation[] = [
    {
      id: 'rec1',
      user_id: 'u1',
      title: 'ค่างวดบ้าน',
      monthly_amount: 15500,
      due_day: 25,
      start_month: '2026-12',
      principal_remaining: 2850000,
      mrr_rate: 6.8,
      rate_formula: 'MRR - 1.50%',
      is_active: true,
    },
  ]
  const recSettlements: Record<string, RecurringSettlement[]> = {
    rec1: [
      { id: 'rs1', recurring_id: 'rec1', cycle_month: '2026-12', amount: 15500, transaction_id: 'tx1', paid_on: null },
    ],
  }
  const recCsv = recurringToCsv(recPlans, recSettlements)
  assert.ok(recCsv.startsWith('\uFEFF'))
  assert.ok(recCsv.includes('"ค่างวดบ้าน"'))
  assert.ok(recCsv.includes('"2026-12-25"'))
  assert.ok(recCsv.includes('"2850000.00"'))
  assert.ok(recCsv.includes('"MRR - 1.50%"'))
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

test('summarizeMonthInstallments และ summarizeMonthlyCashflow คำนวณเงินเดือนอัตโนมัติและยอดติดลบที่ต้องหาเพิ่ม', () => {
  const carPlan: InstallmentPlan = {
    id: 'car',
    user_id: 'u1',
    title: 'กสิกรไทย ลีสซิ่ง',
    total_amount: 1026480,
    months: 84,
    first_due: '2024-01-20',
  }
  const insPlan: InstallmentPlan = {
    id: 'ins',
    user_id: 'u1',
    title: 'ประกันรถ civic',
    total_amount: 20455.3,
    months: 10,
    first_due: '2026-12-31',
  }

  const sCar = summarizePlan(
    carPlan,
    [
      { id: 'c35', plan_id: 'car', seq: 35, due_date: '2026-11-20', amount: 12220, transaction_id: null, paid_on: '2026-11-20' },
      { id: 'c36', plan_id: 'car', seq: 36, due_date: '2026-12-20', amount: 12220, transaction_id: null },
      { id: 'c37', plan_id: 'car', seq: 37, due_date: '2027-01-20', amount: 12220, transaction_id: null },
    ],
    '2026-12-08',
  )
  const sIns = summarizePlan(
    insPlan,
    [
      { id: 'i1', plan_id: 'ins', seq: 1, due_date: '2026-12-31', amount: 2045.53, transaction_id: null },
    ],
    '2026-12-08',
  )

  const monthInst = summarizeMonthInstallments([sCar, sIns], '2026-12', '2026-12-08')
  assert.equal(monthInst.dueInMonthCount, 2)
  assert.equal(monthInst.totalPendingAmount, 14265.53)

  // รายได้พอจ่าย (18,785.13 - 14,265.53 = +4,519.60)
  const surplus = summarizeMonthlyCashflow({
    ledgerIncome: 0,
    ledgerExpense: 0,
    autoSalaryNet: 18785.13,
    unpaidInstallments: monthInst.totalPendingAmount,
    includeAutoSalary: true,
    includeInstallments: true,
  })
  assert.equal(surplus.totalIncome, 18785.13)
  assert.equal(surplus.totalOutflow, 14265.53)
  assert.equal(surplus.netBalance, 4519.6)
  assert.equal(surplus.shortfallAmount, 0)
  assert.equal(surplus.rawExpenseRatio, 76)
  assert.equal(surplus.incomeBarPct, 100)
  assert.equal(surplus.outflowBarPct, 76)

  // รายจ่าย + ค่างวด เกินรายได้สุทธิ -> ติดลบเป็นยอดที่ต้องหาเพิ่ม
  const deficit = summarizeMonthlyCashflow({
    ledgerIncome: 0,
    ledgerExpense: 6000,
    autoSalaryNet: 18785.13,
    unpaidInstallments: monthInst.totalPendingAmount,
    includeAutoSalary: true,
    includeInstallments: true,
  })
  assert.equal(deficit.netBalance, -1480.4)
  assert.equal(deficit.shortfallAmount, 1480.4)
  assert.equal(deficit.rawExpenseRatio, 108)
  assert.equal(deficit.barWidth, 100)
  assert.equal(deficit.incomeBarPct, 93)
  assert.equal(deficit.outflowBarPct, 100)
  assert.equal(deficit.isExpenseHigh, true)

  // กรณี Net ประมาณการเองติดลบ
  const negNet = summarizeMonthlyCashflow({
    ledgerIncome: 0,
    ledgerExpense: 500,
    autoSalaryNet: -200,
    unpaidInstallments: 0,
    includeAutoSalary: true,
    includeInstallments: true,
  })
  assert.equal(negNet.totalIncome, -200)
  assert.equal(negNet.netBalance, -700)
  assert.equal(negNet.shortfallAmount, 700)
  assert.equal(negNet.incomeBarPct, 0)
  assert.equal(negNet.outflowBarPct, 100)

  // เดือนว่างทั้งคู่ -> 0% ทั้งสองแท่ง
  const empty = summarizeMonthlyCashflow({
    ledgerIncome: 0,
    ledgerExpense: 0,
    autoSalaryNet: 0,
    unpaidInstallments: 0,
    includeAutoSalary: false,
    includeInstallments: false,
  })
  assert.equal(empty.incomeBarPct, 0)
  assert.equal(empty.outflowBarPct, 0)
})
