import test from 'node:test'
import assert from 'node:assert/strict'
import { summarizeMonthRecurring } from './dashboard.ts'
import {
  addMonthsYm,
  collectRecurringDueItems,
  isRecurringSettled,
  recurringDueDateForMonth,
  summarizeRecurringPlan,
} from './recurring.ts'
import type { RecurringObligation, RecurringSettlement } from './types.ts'

test('recurringDueDateForMonth จัดการวันที่ 31 และเดือน ก.พ. ปีอธิกสุรทินถูกต้อง', () => {
  assert.equal(recurringDueDateForMonth('2026-12', 25), '2026-12-25')
  assert.equal(recurringDueDateForMonth('2027-02', 31), '2027-02-28')
  assert.equal(recurringDueDateForMonth('2028-02', 31), '2028-02-29')
  assert.equal(addMonthsYm('2026-12', 1), '2027-01')
  assert.equal(addMonthsYm('2027-01', -1), '2026-12')
})

test('summarizeRecurringPlan คำนวณค่างวดบ้านไม่มีกำหนดจบ (MRR) และการชำระในเดือน/ย้อนหลังได้ถูกต้อง', () => {
  const house: RecurringObligation = {
    id: 'r1',
    user_id: 'u1',
    title: 'ค่างวดบ้าน ธอส.',
    monthly_amount: 15500,
    due_day: 25,
    start_month: '2026-11',
    principal_remaining: 2850000,
    mrr_rate: 6.8,
    rate_formula: 'MRR - 1.50%',
    is_active: true,
  }
  const settlements: RecurringSettlement[] = [
    { id: 's1', recurring_id: 'r1', cycle_month: '2026-11', amount: 15000, transaction_id: 'tx1', paid_on: null },
  ]

  const summary = summarizeRecurringPlan(house, settlements, '2026-12-20', 7)
  assert.equal(summary.settledCount, 1)
  assert.equal(summary.totalSettledAmount, 15000)
  assert.equal(summary.overdueCount, 0)
  assert.equal(summary.effectiveDebt, 2850000)
  assert.equal(summary.nextDue?.cycleMonth, '2026-12')
  assert.equal(summary.nextDue?.dueDate, '2026-12-25')
  assert.equal(summary.nextDue?.status, 'due_soon')
  assert.equal(summary.nextDue?.daysDelta, 5)

  // จ่ายเดือน 2026-12 แล้ว -> nextDue ต้องเลื่อนเป็นเดือนถัดไป (2027-01-25)
  const paidDec = summarizeRecurringPlan(
    house,
    [
      ...settlements,
      { id: 's2', recurring_id: 'r1', cycle_month: '2026-12', amount: 15500, transaction_id: null, paid_on: '2026-12-20' },
    ],
    '2026-12-28',
    7,
  )
  assert.equal(paidDec.settledCount, 2)
  assert.equal(paidDec.totalSettledAmount, 30500)
  assert.equal(paidDec.nextDue?.cycleMonth, '2027-01')
  assert.equal(paidDec.nextDue?.dueDate, '2027-01-25')

  // ถ้าลบ transaction จนทั้ง transaction_id และ paid_on เป็น null ต้องกลับมารอจ่าย
  assert.equal(isRecurringSettled({ transaction_id: null, paid_on: null }), false)

  // ทดสอบข้ามปี: วันนี้ 2026-12-28 หาค่างวดวันที่ 2 ของเดือน 2027-01 ในระยะ 7 วัน ต้องติด due_soon
  const crossYearPlan: RecurringObligation = {
    ...house,
    id: 'r2',
    title: 'ค่าส่วนกลางบ้าน',
    monthly_amount: 1200,
    due_day: 2,
    start_month: '2027-01',
    principal_remaining: null,
  }
  const sCross = summarizeRecurringPlan(crossYearPlan, [], '2026-12-28', 7)
  const dueCross = collectRecurringDueItems([paidDec, sCross], '2026-12-28', 7)
  assert.equal(dueCross.length, 1)
  assert.equal(dueCross[0].cycleMonth, '2027-01')
  assert.equal(dueCross[0].daysDelta, 5)
})

test('summarizeMonthRecurring รองรับทั้งเดือนปัจจุบัน เดือนอนาคต และรายการที่หยุด/ปิดแล้ว', () => {
  const activeHouse: RecurringObligation = {
    id: 'r1',
    user_id: 'u1',
    title: 'ค่างวดบ้าน',
    monthly_amount: 16200,
    due_day: 25,
    start_month: '2026-12',
    principal_remaining: 2800000,
    mrr_rate: 6.8,
    rate_formula: null,
    is_active: true,
  }
  const pausedSub: RecurringObligation = {
    ...activeHouse,
    id: 'r2',
    title: 'รายการปิดแล้ว',
    is_active: false,
  }
  const s1 = summarizeRecurringPlan(activeHouse, [], '2026-12-09')
  const s2 = summarizeRecurringPlan(pausedSub, [], '2026-12-09')

  assert.equal(s2.nextDue, null)
  assert.equal(s2.effectiveDebt, 0)

  const dec = summarizeMonthRecurring([s1, s2], '2026-12', '2026-12-09')
  assert.equal(dec.dueInMonthCount, 1)
  assert.equal(dec.totalPendingAmount, 16200)

  const future = summarizeMonthRecurring([s1, s2], '2027-06', '2026-12-09')
  assert.equal(future.dueInMonthCount, 1)
  assert.equal(future.totalPendingAmount, 16200)
})
