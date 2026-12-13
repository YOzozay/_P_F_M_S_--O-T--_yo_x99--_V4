import assert from 'node:assert/strict'
import test from 'node:test'
import { buildAreaPath, buildMonotonePath, formatAxisTick, niceAxisScale } from './chart.ts'
import { buildAnnualCashflowSeries } from './dashboard.ts'
import type { InstallmentPayment, InstallmentPlan, OtEntry, OtSettings, RecurringObligation, RecurringSettlement } from './types.ts'

test('niceAxisScale และ formatAxisTick สร้างสเกลแกน Y ที่อ่านง่าย', () => {
  const zero = niceAxisScale(0, 4)
  assert.equal(zero.max, 40000)
  assert.deepEqual(zero.ticks, [0, 10000, 20000, 30000, 40000])

  const mid = niceAxisScale(41200, 4)
  assert.ok(mid.max >= 41200)
  assert.equal(mid.ticks[0], 0)
  assert.equal(mid.ticks[mid.ticks.length - 1], mid.max)

  assert.equal(formatAxisTick(0), '0')
  assert.equal(formatAxisTick(500), '500')
  assert.equal(formatAxisTick(10000), '10k')
  assert.equal(formatAxisTick(12500), '12.5k')
  assert.equal(formatAxisTick(1_500_000), '1.5M')
})

test('buildMonotonePath และ buildAreaPath ไม่เด้งเกินขอบเขตเมื่อเจอค่า 0 ติดกัน', () => {
  assert.equal(buildMonotonePath([]), '')
  assert.equal(buildMonotonePath([{ x: 10, y: 20 }]), 'M 10 20')
  assert.equal(buildMonotonePath([{ x: 0, y: 100 }, { x: 50, y: 40 }]), 'M 0 100 L 50 40')

  const pts = [
    { x: 0, y: 200 },
    { x: 100, y: 200 },
    { x: 200, y: 80 },
    { x: 300, y: 200 },
    { x: 400, y: 200 },
  ]
  const path = buildMonotonePath(pts)
  assert.ok(path.startsWith('M 0 200 C '))
  // ตรวจว่าทุกค่า Y ของจุดควบคุม (control points) อยู่ภายใน [80, 200] ไม่มุดทะลุแกน 0
  const segments = path.split(' C ').slice(1)
  for (const seg of segments) {
    const nums = seg.replace(/,/g, ' ').trim().split(/\s+/).map(Number)
    assert.equal(nums.length, 6)
    const [, y1, , y2, , y3] = nums
    for (const y of [y1, y2, y3]) {
      assert.ok(y >= 80 - 1e-6 && y <= 200 + 1e-6, `control y=${y} out of [80, 200]`)
    }
  }

  const area = buildAreaPath(pts, 200)
  assert.ok(area.endsWith('L 400 200 L 0 200 Z'))
})

test('buildAnnualCashflowSeries สรุปครบ 12 เดือน ไม่นับซ้ำงวดที่จ่ายลงสมุด และคำนวณยอดหาเพิ่มถูกต้อง', () => {
  const settings: OtSettings = {
    user_id: 'u1',
    monthly_salary: 20000,
    hours_per_day: 8,
    divisor_days: 30,
    cutoff_day: 20,
    workday_ot_rate: 1.5,
    holiday_work_rate: 1,
    holiday_ot_rate: 3,
    round_minutes: 0,
    working_days_per_cycle: 22,
    ot_meal_threshold_hours: 2,
    meal_normal_per_day: 40,
    meal_ot_per_day: 30,
    fuel_per_day: 55,
    diligence_allowance: 1000,
    social_security_max_base: 17500,
    social_security_rate: 0.05,
    student_loan_fixed: 760,
  }

  const plan: InstallmentPlan = {
    id: 'p1',
    title: 'ผ่อนรถ',
    total_amount: 120000,
    months: 10,
    first_due: '2026-01-20',
    is_variable: false,
    remaining_principal: null,
    mrr_rate: null,
    mrr_note: null,
  }
  const payments: InstallmentPayment[] = [
    // ม.ค. จ่ายย้อนหลังนอกสมุด -> ต้องนับเข้า commitmentOutflow
    { id: 'pay1', plan_id: 'p1', seq: 1, due_date: '2026-01-20', amount: 12000, transaction_id: null, paid_on: '2026-01-20' },
    // ก.พ. จ่ายลงสมุดแล้ว (transaction_id มีค่า) -> ห้ามนับซ้ำกับรายจ่ายในสมุด
    { id: 'pay2', plan_id: 'p1', seq: 2, due_date: '2026-02-20', amount: 12000, transaction_id: 'tx-pay2', paid_on: '2026-02-20' },
    // มี.ค. ยังไม่จ่าย -> ต้องนับเข้า commitmentOutflow
    { id: 'pay3', plan_id: 'p1', seq: 3, due_date: '2026-03-20', amount: 12000, transaction_id: null, paid_on: null },
  ]

  const recPlan: RecurringObligation = {
    id: 'r1',
    title: 'ค่าบ้าน',
    monthly_amount: 10000,
    due_day: 25,
    start_month: '2026-02',
    is_active: true,
    is_variable: true,
    remaining_principal: null,
    mrr_rate: null,
    mrr_note: null,
  }
  const recSettlements = new Map<string, RecurringSettlement>([
    // ก.พ. จ่ายค่าบ้านนอกสมุด 10,500
    ['2026-02', { id: 'rs1', obligation_id: 'r1', cycle_month: '2026-02', amount: 10500, transaction_id: null, paid_on: '2026-02-25' }],
  ])

  const otEntries: OtEntry[] = [
    // รอบ 2026-03 (2026-02-21..2026-03-20)
    {
      id: 'ot1',
      entry_mode: 'hours',
      start_at: '2026-03-01T17:00:00+07:00',
      end_at: '2026-03-01T21:00:00+07:00',
      break_minutes: 0,
      ot_type: 'workday_ot',
      multiplier: 1.5,
      hourly_rate: 83.33,
      round_minutes: 0,
      allowance_amount: 95,
      ot_meal_amount: 30,
      amount: 625,
      note: null,
    },
  ]

  const series = buildAnnualCashflowSeries({
    year: 2026,
    yearTransactions: [
      { kind: 'expense', amount: 12000, occurred_on: '2026-02-20' },
      { kind: 'expense', amount: 3000, occurred_on: '2026-02-22' },
      { kind: 'income', amount: 500, occurred_on: '2026-01-10' },
    ],
    otSettings: settings,
    salaryHistory: [],
    yearOtEntries: otEntries,
    yearWorkDays: [],
    planSummaries: [{ plan, payments }],
    recurringSummaries: [{ plan: recPlan, settledMap: recSettlements }],
    includePersonalCashflow: true,
  })

  assert.equal(series.length, 12)
  // เงินเดือน 20,000 + เบี้ยขยัน 1,000 - ปกส. 875 - กยศ. 760 = 19,365 (เมื่อไม่มีวันทำงาน/OT)
  const jan = series[0]
  assert.equal(jan.month, '2026-01')
  assert.equal(jan.autoSalaryNet, 19365)
  assert.equal(jan.manualIncome, 500)
  assert.equal(jan.income, 19865)
  assert.equal(jan.commitmentOutflow, 12000)
  assert.equal(jan.outflow, 12000)
  assert.equal(jan.shortfall, 0)

  // ก.พ.: รายจ่ายในสมุด 15,000 (รวมผ่อนรถที่จ่ายลงสมุดแล้ว 12,000) + ค่าบ้านนอกสมุด 10,500 = 25,500
  // รายรับ 19,365 -> หาเพิ่ม 6,135
  const feb = series[1]
  assert.equal(feb.month, '2026-02')
  assert.equal(feb.manualExpense, 15000)
  assert.equal(feb.commitmentOutflow, 10500)
  assert.equal(feb.outflow, 25500)
  assert.equal(feb.shortfall, 6135)

  // มี.ค.: มี OT 625 ในรอบ 2026-03 + ค่าผ่อน 12,000 + ค่าบ้าน 10,000 = 22,000
  const mar = series[2]
  assert.equal(mar.month, '2026-03')
  assert.equal(mar.otAmount, 625)
  assert.equal(mar.income, 19990)
  assert.equal(mar.outflow, 22000)
  assert.equal(mar.shortfall, 2010)

  // โหมดสมุดแชร์ / ปิดรวมเงินเดือน+ค่างวด
  const shared = buildAnnualCashflowSeries({
    year: 2026,
    yearTransactions: [{ kind: 'expense', amount: 3000, occurred_on: '2026-02-22' }],
    otSettings: settings,
    salaryHistory: [],
    yearOtEntries: otEntries,
    yearWorkDays: [],
    planSummaries: [{ plan, payments }],
    recurringSummaries: [{ plan: recPlan, settledMap: recSettlements }],
    includePersonalCashflow: false,
  })
  assert.equal(shared[1].income, 0)
  assert.equal(shared[1].outflow, 3000)
  assert.equal(shared[1].shortfall, 3000)
})
