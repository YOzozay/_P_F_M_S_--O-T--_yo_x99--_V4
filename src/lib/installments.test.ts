import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CHANNEL_FILTER_NONE,
  collectBatchPayCandidates,
  collectDuePayments,
  collectPaymentChannels,
  computePaymentDueDate,
  countChannelUsage,
  countInitialPaidMonthsBefore,
  countUnpaidInRange,
  diffYmdDays,
  isInstallmentPaid,
  matchesChannelFilter,
  normalizePaymentChannel,
  parseInterestRate,
  parseNonNegativeAmount,
  previewInstallmentSchedule,
  summarizeAllPlans,
  summarizeBatchSelection,
  summarizeChannelSelection,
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

test('บันทึกงวดย้อนหลัง (paid_on) และ countInitialPaidMonthsBefore คำนวณตรงกับรอบวันที่', () => {
  assert.equal(computePaymentDueDate('2024-01-20', 1), '2024-01-20')
  assert.equal(computePaymentDueDate('2024-01-20', 35), '2026-11-20')
  assert.equal(computePaymentDueDate('2024-01-20', 36), '2026-12-20')
  // วันสิ้นเดือน 31 ม.ค. -> ก.พ. (ปีอธิกสุรทินและปีปกติ)
  assert.equal(computePaymentDueDate('2024-01-31', 2), '2024-02-29')
  assert.equal(computePaymentDueDate('2025-01-31', 2), '2025-02-28')

  assert.equal(countInitialPaidMonthsBefore('2024-01-20', 84, '2026-12-07'), 35)
  assert.equal(countInitialPaidMonthsBefore('2026-12-31', 10, '2026-12-07'), 0)

  assert.equal(
    isInstallmentPaid({ transaction_id: null, paid_on: '2024-01-20' }),
    true,
  )
  assert.equal(
    isInstallmentPaid({ transaction_id: null, paid_on: null }),
    false,
  )

  const plan: InstallmentPlan = {
    id: 'car',
    user_id: 'u1',
    title: 'กสิกรไทย ลีสซิ่ง',
    total_amount: 1026480,
    months: 84,
    first_due: '2024-01-20',
    initial_paid_months: 35,
  }
  const payments: InstallmentPayment[] = Array.from({ length: 84 }, (_, idx) => {
    const seq = idx + 1
    const due_date = computePaymentDueDate('2024-01-20', seq)
    return {
      id: `p-${seq}`,
      plan_id: 'car',
      seq,
      due_date,
      amount: 12220,
      transaction_id: null,
      paid_on: seq <= 35 ? due_date : null,
    }
  })

  const s = summarizePlan(plan, payments, '2026-12-07')
  assert.equal(s.paidCount, 35)
  assert.equal(s.retroactiveCount, 35)
  assert.equal(s.remainingCount, 49)
  assert.equal(s.paidAmount, 427700)
  assert.equal(s.remainingAmount, 598780)
  assert.equal(s.overdueCount, 0)
  assert.equal(s.nextDue?.seq, 36)
  assert.equal(s.nextDue?.due_date, '2026-12-20')
  assert.equal(collectDuePayments([s], '2026-12-07', 14).length, 1)
})

test('แผนค่างวดบ้านแบบปรับตาม MRR ใช้เงินต้นคงเหลือสรุปหนี้ และนับช่วงงวดค้างจ่ายได้ตรง', () => {
  assert.equal(parseNonNegativeAmount('0'), 0)
  assert.equal(parseNonNegativeAmount('2,850,000.50'), 2850000.5)
  assert.equal(parseNonNegativeAmount('-10'), null)
  assert.equal(parseInterestRate('6.80%'), 6.8)
  assert.equal(parseInterestRate('7.055'), 7.055)
  assert.equal(parseInterestRate('101'), null)

  const house: InstallmentPlan = {
    id: 'house',
    user_id: 'u1',
    title: 'สินเชื่อบ้าน ธอส.',
    total_amount: 5400000,
    months: 360,
    first_due: '2024-01-25',
    is_variable: true,
    principal_remaining: 2850000,
    mrr_rate: 6.8,
    rate_formula: 'MRR - 1.50%',
  }
  const housePayments: InstallmentPayment[] = [
    { id: 'h1', plan_id: 'house', seq: 1, due_date: '2024-01-25', amount: 15000, transaction_id: null, paid_on: '2024-01-25' },
    { id: 'h2', plan_id: 'house', seq: 2, due_date: '2026-12-25', amount: 15000, transaction_id: null },
    { id: 'h3', plan_id: 'house', seq: 3, due_date: '2027-01-25', amount: 15000, transaction_id: null },
  ]
  const car: InstallmentPlan = {
    id: 'car',
    user_id: 'u1',
    title: 'ค่างวดรถ',
    total_amount: 24440,
    months: 2,
    first_due: '2026-12-20',
  }
  const carPayments: InstallmentPayment[] = [
    { id: 'c1', plan_id: 'car', seq: 1, due_date: '2026-12-20', amount: 12220, transaction_id: null },
    { id: 'c2', plan_id: 'car', seq: 2, due_date: '2027-01-20', amount: 12220, transaction_id: null },
  ]

  const sHouse = summarizePlan(house, housePayments, '2026-12-08')
  const sCar = summarizePlan(car, carPayments, '2026-12-08')

  assert.equal(sHouse.remainingAmount, 30000)
  assert.equal(sHouse.effectiveRemainingDebt, 2850000)
  assert.equal(sHouse.hasPrincipalOverride, true)
  assert.equal(countUnpaidInRange(housePayments, 1, 3), 2)
  assert.equal(countUnpaidInRange(housePayments, 3, 3), 1)

  const all = summarizeAllPlans([sHouse, sCar], '2026-12-08', 7)
  assert.equal(all.principalOverrideCount, 1)
  assert.equal(all.totalRemainingAmount, 2874440)
})

test('ประเภท/บัตรที่ใช้ผ่อน: ทำความสะอาด รวบรวม กรอง และสรุปยอดต่อบัตรได้ถูกต้อง', () => {
  assert.equal(normalizePaymentChannel('  บัตร   1  '), 'บัตร 1')
  assert.equal(normalizePaymentChannel('   '), null)
  assert.equal(normalizePaymentChannel(null), null)

  const channels = collectPaymentChannels(
    [
      { payment_channel: 'บัตร 2' },
      { payment_channel: 'บัตร 1' },
      { payment_channel: 'บัตร 10' },
      { payment_channel: null },
    ],
    [{ payment_channel: 'บัตร 1' }, { payment_channel: 'หักบัญชี' }],
    [{ name: 'KTC Platinum' }, { name: 'บัตร 1' }],
  )
  assert.deepEqual(channels, ['บัตร 1', 'บัตร 2', 'บัตร 10', 'หักบัญชี', 'KTC Platinum'])

  const usage = countChannelUsage(
    [{ payment_channel: 'KTC Platinum' }, { payment_channel: null }],
    [{ payment_channel: 'ktc platinum' }, { payment_channel: 'บัตร 1' }],
  )
  assert.equal(usage.counts.get('ktc platinum'), 2)
  assert.equal(usage.counts.get('บัตร 1'), 1)
  assert.equal(usage.untagged, 1)

  assert.equal(matchesChannelFilter('บัตร 1', 'all'), true)
  assert.equal(matchesChannelFilter('KTC', 'ktc'), true)
  assert.equal(matchesChannelFilter('บัตร 2', 'บัตร 1'), false)
  assert.equal(matchesChannelFilter(null, CHANNEL_FILTER_NONE), true)
  assert.equal(matchesChannelFilter('บัตร 1', CHANNEL_FILTER_NONE), false)

  const plan1: InstallmentPlan = {
    id: 'c1',
    user_id: 'u1',
    title: 'มือถือ',
    total_amount: 12000,
    months: 6,
    first_due: '2026-12-15',
    payment_channel: 'บัตร 1',
  }
  const s1 = summarizePlan(
    plan1,
    [
      { id: 'p1', plan_id: 'c1', seq: 1, due_date: '2026-12-15', amount: 2000, transaction_id: null },
      { id: 'p2', plan_id: 'c1', seq: 2, due_date: '2027-01-15', amount: 2000, transaction_id: null },
    ],
    '2026-12-15',
  )
  const summary = summarizeChannelSelection([s1], [
    {
      plan: { is_active: true, monthly_amount: 534.47, payment_channel: 'บัตร 1' },
      effectiveDebt: 0,
      nextDue: { amount: 534.47 },
    },
  ])
  assert.equal(summary.count, 2)
  assert.equal(summary.remainingDebt, 4000)
  assert.equal(summary.monthlyOutflow, 2534.47)
})

test('collectBatchPayCandidates และ summarizeBatchSelection แยกรายการยกเว้นอัตโนมัติและคำนวณยอดสตางค์ตรง', () => {
  const carPlan: InstallmentPlan = {
    id: 'car',
    user_id: 'u1',
    title: 'กสิกรไทย ลีสซิ่ง',
    total_amount: 1026480,
    months: 84,
    first_due: '2024-01-20',
    exclude_from_batch_pay: true,
  }
  const phonePlan: InstallmentPlan = {
    id: 'phone',
    user_id: 'u1',
    title: 'หูฟัง',
    total_amount: 4087.98,
    months: 6,
    first_due: '2026-12-31',
    payment_channel: 'บัตร 1',
  }
  const donePlan: InstallmentPlan = {
    id: 'done',
    user_id: 'u1',
    title: 'ปิดแล้ว',
    total_amount: 1000,
    months: 1,
    first_due: '2026-11-30',
  }

  const sCar = summarizePlan(
    carPlan,
    [
      { id: 'car-36', plan_id: 'car', seq: 36, due_date: '2026-12-20', amount: 12220, transaction_id: null },
      { id: 'car-37', plan_id: 'car', seq: 37, due_date: '2027-01-20', amount: 12220, transaction_id: null },
    ],
    '2026-12-16',
  )
  const sPhone = summarizePlan(
    phonePlan,
    [
      { id: 'ph-1', plan_id: 'phone', seq: 1, due_date: '2026-12-31', amount: 681.33, transaction_id: null },
      { id: 'ph-2', plan_id: 'phone', seq: 2, due_date: '2027-01-31', amount: 681.33, transaction_id: null },
    ],
    '2026-12-16',
  )
  const sDone = summarizePlan(
    donePlan,
    [{ id: 'd-1', plan_id: 'done', seq: 1, due_date: '2026-11-30', amount: 1000, transaction_id: 'tx-1' }],
    '2026-12-16',
  )

  const recurring = [
    {
      plan: { id: 'net', title: 'เน็ตบ้าน', is_active: true, payment_channel: null, exclude_from_batch_pay: false },
      unpaidDueItems: [
        { cycleMonth: '2026-12', dueDate: '2026-12-31', amount: 534.47, daysDelta: 15 },
      ],
      nextDue: { cycleMonth: '2026-12', dueDate: '2026-12-31', amount: 534.47, daysDelta: 15 },
    },
    {
      plan: { id: 'paid-this-month', title: 'ค่าไฟ', is_active: true, payment_channel: null, exclude_from_batch_pay: false },
      unpaidDueItems: [],
      nextDue: { cycleMonth: '2027-01', dueDate: '2027-01-31', amount: 1200, daysDelta: 46 },
    },
    {
      plan: { id: 'paused', title: 'พักไว้', is_active: false, payment_channel: null, exclude_from_batch_pay: false },
      unpaidDueItems: [],
      nextDue: null,
    },
  ]

  const monthItems = collectBatchPayCandidates([sCar, sPhone, sDone], recurring, '2026-12-16', 'current_month')
  // ไม่รวมแผนปิดแล้ว/พักไว้/เดือน 2027-01 และจัด car (excludedByDefault) ไว้ท้ายสุด
  assert.deepEqual(
    monthItems.map((i) => i.key),
    ['rec:net:2026-12', 'inst:ph-1', 'inst:car-36'],
  )
  assert.equal(monthItems[2].excludedByDefault, true)

  const defaultSelected = new Set(monthItems.filter((i) => !i.excludedByDefault).map((i) => i.key))
  const sel = summarizeBatchSelection(monthItems, defaultSelected, { 'rec:net:2026-12': 600.0 })
  assert.equal(sel.selectedCount, 2)
  assert.equal(sel.excludedDefaultCount, 1)
  assert.equal(sel.totalAmount, 1281.33)

  // โหมด next_each ต้องรวมงวดถัดไป 2027-01 ของ "ค่าไฟ" ด้วย
  const nextEach = collectBatchPayCandidates([sCar, sPhone, sDone], recurring, '2026-12-16', 'next_each')
  assert.equal(nextEach.length, 4)
  assert.ok(nextEach.some((i) => i.key === 'rec:paid-this-month:2027-01'))
})
