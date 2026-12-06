import test from 'node:test'
import assert from 'node:assert/strict'
import {
  collectDuePayments,
  diffYmdDays,
  previewInstallmentSchedule,
  summarizeAllPlans,
  summarizePlan,
} from './installments.ts'
import type { InstallmentPayment, InstallmentPlan } from './types.ts'

test('previewInstallmentSchedule แบ่งงวดเท่ากันและลงเศษสตางค์ในงวดสุดท้ายตรงกับ Postgres', () => {
  const split = previewInstallmentSchedule(1000, 3)
  assert.ok(split)
  assert.equal(split.perMonth, 333.33)
  assert.equal(split.lastMonth, 333.34)
  assert.equal(split.hasRemainderAdjustment, true)

  const even = previewInstallmentSchedule(12000, 12)
  assert.ok(even)
  assert.equal(even.perMonth, 1000)
  assert.equal(even.lastMonth, 1000)
  assert.equal(even.hasRemainderAdjustment, false)

  // น้อยกว่า 0.01 บาท/งวด หรือเดือนเกิน 600 ต้องไม่ผ่าน
  assert.equal(previewInstallmentSchedule(1, 200), null)
  assert.equal(previewInstallmentSchedule(5000, 0), null)
  assert.equal(previewInstallmentSchedule(5000, 601), null)
  assert.equal(previewInstallmentSchedule(5000, 2.5), null)
})

test('summarizePlan คำนวณยอดคงเหลือ งวดที่เหลือ และวันครบกำหนดถัดไปเป็นสตางค์ไม่เพี้ยน', () => {
  const plan: InstallmentPlan = {
    id: 'p1',
    user_id: 'u1',
    title: 'โน้ตบุ๊ก',
    total_amount: 1000.00,
    months: 3,
    first_due: '2026-11-01',
  }
  const payments: InstallmentPayment[] = [
    { id: 'i3', plan_id: 'p1', seq: 3, due_date: '2027-01-01', amount: 333.34, transaction_id: null },
    { id: 'i1', plan_id: 'p1', seq: 1, due_date: '2026-11-01', amount: 333.33, transaction_id: 'tx-1' },
    { id: 'i2', plan_id: 'p1', seq: 2, due_date: '2026-12-01', amount: 333.33, transaction_id: null },
  ]

  const summary = summarizePlan(plan, payments, '2026-12-06')
  assert.equal(summary.paidCount, 1)
  assert.equal(summary.remainingCount, 2)
  assert.equal(summary.paidAmount, 333.33)
  assert.equal(summary.remainingAmount, 666.67)
  assert.equal(summary.nextDue?.id, 'i2')
  assert.equal(summary.overdueCount, 1)
  assert.equal(summary.overdueAmount, 333.33)
  assert.equal(summary.progressPct, 33)
  assert.equal(summary.isCompleted, false)

  const paidAll = summarizePlan(
    plan,
    payments.map((p) => ({ ...p, transaction_id: p.transaction_id ?? `tx-${p.seq}` })),
    '2026-12-06',
  )
  assert.equal(paidAll.isCompleted, true)
  assert.equal(paidAll.remainingAmount, 0)
  assert.equal(paidAll.nextDue, null)
  assert.equal(paidAll.progressPct, 100)
})

test('collectDuePayments และ summarizeAllPlans แยกงวดค้างชำระกับงวดใกล้ครบกำหนด 7 วัน', () => {
  const planA: InstallmentPlan = {
    id: 'pA',
    user_id: 'u1',
    title: 'มือถือ',
    total_amount: 3000,
    months: 3,
    first_due: '2026-11-05',
  }
  const planB: InstallmentPlan = {
    id: 'pB',
    user_id: 'u1',
    title: 'ประกัน',
    total_amount: 4000,
    months: 2,
    first_due: '2026-12-10',
  }
  const sA = summarizePlan(
    planA,
    [
      { id: 'a1', plan_id: 'pA', seq: 1, due_date: '2026-11-05', amount: 1000, transaction_id: 'tx1' },
      { id: 'a2', plan_id: 'pA', seq: 2, due_date: '2026-12-05', amount: 1000, transaction_id: null }, // overdue -1 วัน
      { id: 'a3', plan_id: 'pA', seq: 3, due_date: '2027-01-05', amount: 1000, transaction_id: null }, // ยังไม่ถึง 7 วัน
    ],
    '2026-12-06',
  )
  const sB = summarizePlan(
    planB,
    [
      { id: 'b1', plan_id: 'pB', seq: 1, due_date: '2026-12-10', amount: 2000, transaction_id: null }, // อีก 4 วัน
      { id: 'b2', plan_id: 'pB', seq: 2, due_date: '2027-01-10', amount: 2000, transaction_id: null },
    ],
    '2026-12-06',
  )

  const due = collectDuePayments([sA, sB], '2026-12-06', 7)
  assert.equal(due.length, 2)
  assert.equal(due[0].payment.id, 'a2')
  assert.equal(due[0].status, 'overdue')
  assert.equal(due[0].daysDelta, -1)
  assert.equal(due[1].payment.id, 'b1')
  assert.equal(due[1].status, 'due_soon')
  assert.equal(due[1].daysDelta, 4)

  const all = summarizeAllPlans([sA, sB], '2026-12-06', 7)
  assert.equal(all.totalRemainingAmount, 6000)
  assert.equal(all.activeCount, 2)
  assert.equal(all.completedCount, 0)
  assert.equal(all.overdueCount, 1)
  assert.equal(all.overdueAmount, 1000)
  assert.equal(all.dueSoonCount, 1)
  assert.equal(all.dueSoonAmount, 2000)
  assert.equal(diffYmdDays('2026-12-06', '2026-12-06'), 0)
})
