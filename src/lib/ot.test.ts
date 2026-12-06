import test from 'node:test'
import assert from 'node:assert/strict'
import {
  bangkokParts,
  buildHoursShift,
  buildShiftTimestamps,
  calculatePayrollSummary,
  computeOtPay,
  countOtMealDays,
  countTotalWorkedDays,
  countWorkedDays,
  cycleDateRange,
  cycleOfDate,
  effectiveSalaryForDate,
  groupEntriesByCycle,
  holidayDailyAllowance,
  hourlyRate,
  otEntriesToCsv,
  parseHoursInput,
  splitHolidayShift,
  summarizeOt,
} from './ot.ts'
import type { OtEntry, OtSettings, SalaryHistoryItem, WorkDay } from './types.ts'

test('hourlyRate คำนวณ เงินเดือน / วันทำงานต่อเดือน / ชม.', () => {
  assert.equal(hourlyRate(24000, 8), 100)
  assert.equal(hourlyRate(25000, 8), 104.1667)
  assert.equal(hourlyRate(18304, 8, 30), 76.2667)
  assert.equal(hourlyRate(26000, 8, 26), 125)
  assert.equal(hourlyRate(0, 8), 0)
})

test('cycleDateRange รอบ 21-20 รวมถึงข้ามปี ธ.ค. -> ม.ค.', () => {
  const dec = cycleDateRange('2026-12', 20)
  assert.equal(dec.from, '2026-11-21')
  assert.equal(dec.to, '2026-12-20')

  const jan = cycleDateRange('2027-01', 20)
  assert.equal(jan.from, '2026-12-21')
  assert.equal(jan.to, '2027-01-20')
})

test('cycleDateRange วันสิ้นเดือน ก.พ. ปกติ / อธิกสุรทิน และวันที่ 29 ไร้ช่องว่าง', () => {
  const feb = cycleDateRange('2026-02', 31)
  assert.equal(feb.from, '2026-02-01')
  assert.equal(feb.to, '2026-02-28')

  const marAfterFeb = cycleDateRange('2026-03', 31)
  assert.equal(marAfterFeb.from, '2026-03-01')
  assert.equal(marAfterFeb.to, '2026-03-31')

  const leapFeb = cycleDateRange('2024-02', 31)
  assert.equal(leapFeb.from, '2024-02-01')
  assert.equal(leapFeb.to, '2024-02-29')

  // cut-off วันที่ 29: รอบ ก.พ. 2026 จบ 28 ก.พ., รอบ มี.ค. 2026 ต้องเริ่ม 1 มี.ค.
  const feb29 = cycleDateRange('2026-02', 29)
  const mar29 = cycleDateRange('2026-03', 29)
  assert.equal(feb29.to, '2026-02-28')
  assert.equal(mar29.from, '2026-03-01')
  assert.equal(mar29.to, '2026-03-29')
})

test('cycleOfDate แปลงวันที่ตรงกับรอบตัด', () => {
  assert.equal(cycleOfDate('2026-12-20', 20), '2026-12')
  assert.equal(cycleOfDate('2026-12-21', 20), '2027-01')
  assert.equal(cycleOfDate('2026-02-28', 29), '2026-02')
  assert.equal(cycleOfDate('2026-03-01', 29), '2026-03')
})

test('buildShiftTimestamps รองรับกะข้ามเที่ยงคืนและแสดงเวลาไทย', () => {
  const sameDay = buildShiftTimestamps('2026-12-05', '18:00', '20:30')
  assert.ok(sameDay)
  assert.equal(sameDay.crossesMidnight, false)
  assert.equal(sameDay.endDate, '2026-12-05')
  assert.deepEqual(bangkokParts(sameDay.endAt), { date: '2026-12-05', time: '20:30' })

  const midnight = buildShiftTimestamps('2026-12-05', '21:00', '02:00')
  assert.ok(midnight)
  assert.equal(midnight.crossesMidnight, true)
  assert.equal(midnight.endDate, '2026-12-06')
  assert.deepEqual(bangkokParts(midnight.endAt), { date: '2026-12-06', time: '02:00' })

  assert.equal(buildShiftTimestamps('0002-12', '18:00', '20:00'), null)
  assert.deepEqual(bangkokParts('invalid-date'), { date: '', time: '00:00' })
})

test('computeOtPay คำนวณพักเบรก ปัดเศษ และข้ามเที่ยงคืน', () => {
  const shift = buildShiftTimestamps('2026-12-05', '22:00', '01:20')
  assert.ok(shift)
  const { startAt, endAt } = shift
  // 200 นาที - พัก 30 นาที = 170 นาที
  const noRound = computeOtPay({
    startAt,
    endAt,
    breakMinutes: 30,
    hourlyRate: 120,
    multiplier: 1.5,
    roundMinutes: 0,
  })
  assert.equal(noRound.valid, true)
  assert.equal(noRound.netMinutes, 170)
  assert.equal(noRound.paidMinutes, 170)
  assert.equal(noRound.amount, 510)

  // ปัดลงทุก 30 นาที: 170 -> 150 นาที (2.5 ชม.) * 120 * 1.5 = 450
  const round30 = computeOtPay({
    startAt,
    endAt,
    breakMinutes: 30,
    hourlyRate: 120,
    multiplier: 1.5,
    roundMinutes: 30,
  })
  assert.equal(round30.paidMinutes, 150)
  assert.equal(round30.hours, 2.5)
  assert.equal(round30.amount, 450)

  // หักพักมากกว่าเวลาทำงาน -> invalid
  const bad = computeOtPay({
    startAt,
    endAt,
    breakMinutes: 200,
    hourlyRate: 120,
    multiplier: 1.5,
    roundMinutes: 0,
  })
  assert.equal(bad.valid, false)
})

test('splitHolidayShift แยกงานวันหยุดเกิน 8 ชม. เป็น holiday_work + holiday_ot', () => {
  const shift = buildShiftTimestamps('2026-12-06', '08:00', '19:00')
  assert.ok(shift)
  const { startAt, endAt } = shift
  const split = splitHolidayShift({ startAt, endAt, breakMinutes: 60, hoursPerDay: 8 })
  assert.ok(split)
  assert.equal(split.holidayWork.minutes, 480)
  assert.equal(split.holidayWork.breakMinutes, 60)
  assert.deepEqual(bangkokParts(split.holidayWork.endAt), { date: '2026-12-06', time: '17:00' })
  assert.equal(split.holidayOt.minutes, 120)
  assert.equal(split.holidayOt.breakMinutes, 0)
  assert.deepEqual(bangkokParts(split.holidayOt.startAt), { date: '2026-12-06', time: '17:00' })

  const short = buildShiftTimestamps('2026-12-06', '08:00', '17:00')
  assert.ok(short)
  assert.equal(splitHolidayShift({ ...short, breakMinutes: 60, hoursPerDay: 8 }), null)
})

test('summarizeOt และ groupEntriesByCycle รวมยอดเป็นสตางค์ไม่เพี้ยน และ export CSV', () => {
  const entries: OtEntry[] = [
    {
      id: '1',
      entry_mode: 'hours',
      start_at: '2026-12-21T11:00:00.000Z', // 18:00 BKK -> รอบ 2027-01
      end_at: '2026-12-21T13:00:00.000Z',
      break_minutes: 0,
      ot_type: 'workday_ot',
      multiplier: 1.5,
      hourly_rate: 100,
      round_minutes: 0,
      allowance_amount: 0,
      ot_meal_amount: 0,
      amount: 300.1,
      note: 'ต่อกะ',
    },
    {
      id: '2',
      entry_mode: 'time',
      start_at: '2026-12-20T11:00:00.000Z', // 18:00 BKK -> รอบ 2026-12
      end_at: '2026-12-20T13:00:00.000Z',
      break_minutes: 0,
      ot_type: 'holiday_ot',
      multiplier: 3,
      hourly_rate: 100,
      round_minutes: 0,
      allowance_amount: 95,
      ot_meal_amount: 30,
      amount: 725.2,
      note: null,
    },
  ]

  const total = summarizeOt(entries)
  assert.equal(total.totalAmount, 1025.3)
  assert.equal(total.totalAllowanceAmount, 95)
  assert.equal(total.totalOtMealAmount, 30)
  assert.equal(total.totalHours, 4)

  const groups = groupEntriesByCycle(entries, 20)
  assert.equal(groups.length, 2)
  assert.equal(groups[0].cycle, '2027-01')
  assert.equal(groups[0].totalAmount, 300.1)
  assert.equal(groups[1].cycle, '2026-12')
  assert.equal(groups[1].totalAmount, 725.2)

  const csv = otEntriesToCsv(entries, 20)
  assert.ok(csv.startsWith('\uFEFF'))
  assert.ok(csv.includes('2027-01'))
  assert.ok(csv.includes('95.00'))
  assert.ok(csv.includes('30.00'))
  assert.ok(csv.includes('300.10'))
})

test('effectiveSalaryForDate และ calculatePayrollSummary คำนวณสวัสดิการ + หักลบครบถ้วน', () => {
  const settings: OtSettings = {
    user_id: 'u1',
    monthly_salary: 18304,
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
    student_loan_fixed: 678,
  }
  const history: SalaryHistoryItem[] = [
    { id: 'h1', effective_date: '2025-12-20', monthly_salary: 18304, note: null },
    { id: 'h2', effective_date: '2027-01-01', monthly_salary: 20000, note: 'ปรับเงินเดือน' },
  ]
  assert.equal(effectiveSalaryForDate(settings, history, '2026-12-20'), 18304)
  assert.equal(effectiveSalaryForDate(settings, history, '2027-01-20'), 20000)

  const entries: OtEntry[] = [
    {
      id: '1',
      entry_mode: 'hours',
      start_at: '2026-12-05T11:00:00.000Z', // 18:00-20:00 (2 ชม. -> ได้ค่าอาหาร OT)
      end_at: '2026-12-05T13:00:00.000Z',
      break_minutes: 0,
      ot_type: 'workday_ot',
      multiplier: 1.5,
      hourly_rate: 76.2667,
      round_minutes: 0,
      allowance_amount: 0,
      ot_meal_amount: 0, // รายการเก่าที่ยังไม่รวมอาหาร OT -> countOtMealDays ยังนับให้
      amount: 228.8,
      note: null,
    },
    {
      id: '2',
      entry_mode: 'time',
      start_at: '2026-12-06T01:00:00.000Z', // 08:00-17:00 พัก 60 (holiday_work 8 ชม. ไม่นับค่าข้าว OT)
      end_at: '2026-12-06T10:00:00.000Z',
      break_minutes: 60,
      ot_type: 'holiday_work',
      multiplier: 1,
      hourly_rate: 76.2667,
      round_minutes: 0,
      allowance_amount: 95,
      ot_meal_amount: 0,
      amount: 705.13,
      note: null,
    },
    {
      id: '3',
      entry_mode: 'hours',
      start_at: '2026-12-06T10:00:00.000Z', // 17:00-19:30 (รวมอาหาร OT 30 ในยอดรายการนี้แล้ว -> ไม่นับซ้ำ)
      end_at: '2026-12-06T12:30:00.000Z',
      break_minutes: 0,
      ot_type: 'holiday_ot',
      multiplier: 3,
      hourly_rate: 76.2667,
      round_minutes: 0,
      allowance_amount: 0,
      ot_meal_amount: 30,
      amount: 602,
      note: null,
    },
    {
      id: '4',
      entry_mode: 'hours',
      start_at: '2026-12-07T11:00:00.000Z', // 18:00-19:00 (1 ชม. < 2 ชม. ไม่ได้ค่าอาหาร OT)
      end_at: '2026-12-07T12:00:00.000Z',
      break_minutes: 0,
      ot_type: 'workday_ot',
      multiplier: 1.5,
      hourly_rate: 76.2667,
      round_minutes: 0,
      allowance_amount: 0,
      ot_meal_amount: 0,
      amount: 114.4,
      note: null,
    },
  ]

  assert.equal(countOtMealDays(entries, 2), 1) // เฉพาะ 2026-12-05 (ส่วน 2026-12-06 รวมใน ot_meal_amount แล้ว)

  const summary = calculatePayrollSummary({
    settings,
    entries,
    cycleEndDate: '2026-12-20',
    salaryHistory: history,
  })
  assert.equal(summary.baseSalary, 18304)
  assert.equal(summary.otPay, 1525.33)
  assert.equal(summary.mealNormal, 880) // 22 * 40
  assert.equal(summary.mealOt, 60) // 2 * 30 (1 legacy + 1 baked)
  assert.equal(summary.fuel, 1210) // 22 * 55
  assert.equal(summary.diligence, 1000)
  assert.equal(summary.totalAllowances, 3150)
  assert.equal(summary.grossIncome, 22979.33)
  assert.equal(summary.socialSecurity, 875) // min(18304, 17500) * 0.05
  assert.equal(summary.studentLoan, 678)
  assert.equal(summary.totalDeductions, 1553)
  assert.equal(summary.netIncome, 21426.33)

  // โหมดนับที่ลงจริง (daysMode: 'logged'): แยกค่าแรง OT + อาหารปกติ + อาหาร OT + น้ำมัน ลงแต่ละบรรทัดพอดี
  const loggedSummary = calculatePayrollSummary({
    settings,
    entries: [entries[1], entries[2]], // holiday_work 610.13 (+95) กับ holiday_ot 572 (+30) ในวันเดียว (06/12)
    cycleEndDate: '2026-12-20',
    salaryHistory: history,
    daysMode: 'logged',
    workDays: [{ work_date: '2026-12-04' }], // เพิ่มวันทำงานปกติ 1 วัน -> รวม 2 วันทำงาน
  })
  assert.equal(loggedSummary.workingDays, 2)
  assert.equal(loggedSummary.otPay, 1182.13) // 610.13 + 572.00
  assert.equal(loggedSummary.mealNormal, 80) // 2 * 40
  assert.equal(loggedSummary.mealOt, 30) // 1 * 30
  assert.equal(loggedSummary.fuel, 110) // 2 * 55
  assert.equal(loggedSummary.grossIncome, 20706.13) // 18304 + 1182.13 + 80 + 30 + 110 + 1000
})

test('parseHoursInput และ buildHoursShift คำนวณจำนวนชั่วโมงตรงได้แม่นยำ', () => {
  assert.equal(parseHoursInput('2.5'), 2.5)
  assert.equal(parseHoursInput('0'), null)
  assert.equal(parseHoursInput('25'), null)
  assert.equal(parseHoursInput('1.234'), null)

  const shift = buildHoursShift('2026-12-06', 2.35, 'workday_ot')
  assert.ok(shift)
  const calc = computeOtPay({
    startAt: shift.startAt,
    endAt: shift.endAt,
    breakMinutes: 0,
    hourlyRate: 100,
    multiplier: 1.5,
    roundMinutes: 0,
  })
  assert.equal(calc.valid, true)
  assert.equal(calc.hours, 2.35)
  assert.equal(calc.amount, 352.5)
})

test('countWorkedDays นับวันทำงานไม่ซ้ำ และไม่นับซ้ำวันที่รวมอาหาร/น้ำมันใน OT วันหยุดแล้ว', () => {
  const entries: (Pick<OtEntry, 'start_at'> & { allowance_amount?: number })[] = [
    { start_at: '2026-12-05T11:00:00.000Z', allowance_amount: 0 }, // 2026-12-05 (workday_ot ไม่มี allowance)
    { start_at: '2026-12-06T01:00:00.000Z', allowance_amount: 95 }, // 2026-12-06 (รวมในยอด OT แล้ว)
    { start_at: '2026-12-06T10:00:00.000Z', allowance_amount: 0 }, // 2026-12-06
  ]
  const workDays: Pick<WorkDay, 'work_date'>[] = [
    { work_date: '2026-12-05' }, // ซ้ำกับ workday_ot -> นับครั้งเดียว
    { work_date: '2026-12-06' }, // มี holiday OT allowance แล้ว -> ต้องหักออกไม่นับซ้ำ
    { work_date: '2026-12-07' }, // วันทำงานปกติ ไม่มี OT
  ]
  assert.equal(countWorkedDays(entries, workDays), 2) // 2026-12-05 + 2026-12-07
  assert.equal(countTotalWorkedDays(entries, workDays), 3) // 2026-12-05 + 2026-12-06 + 2026-12-07
})

test('computeOtPay และ holidayDailyAllowance รวมค่าอาหาร Normal + ค่าน้ำมัน + อาหาร OT เข้ายอดรายการ OT', () => {
  const daily = holidayDailyAllowance({ meal_normal_per_day: 40, fuel_per_day: 55 })
  assert.equal(daily, 95)

  const shiftHoliday = buildHoursShift('2026-12-05', 8, 'holiday_work')
  assert.ok(shiftHoliday)
  const calcHoliday = computeOtPay({
    startAt: shiftHoliday.startAt,
    endAt: shiftHoliday.endAt,
    breakMinutes: 0,
    hourlyRate: 76.2667,
    multiplier: 1,
    roundMinutes: 0,
    allowanceAmount: daily,
    otMealAmount: 0,
  })
  assert.equal(calcHoliday.baseAmount, 610.13)
  assert.equal(calcHoliday.allowanceAmount, 95)
  assert.equal(calcHoliday.otMealAmount, 0)
  assert.equal(calcHoliday.amount, 705.13)

  const shiftWorkday = buildHoursShift('2026-12-04', 2.5, 'workday_ot')
  assert.ok(shiftWorkday)
  const calcWorkday = computeOtPay({
    startAt: shiftWorkday.startAt,
    endAt: shiftWorkday.endAt,
    breakMinutes: 0,
    hourlyRate: 76.2667,
    multiplier: 1.5,
    roundMinutes: 0,
    allowanceAmount: daily,
    otMealAmount: 30,
  })
  assert.equal(calcWorkday.baseAmount, 286)
  assert.equal(calcWorkday.allowanceAmount, 95)
  assert.equal(calcWorkday.otMealAmount, 30)
  assert.equal(calcWorkday.amount, 411)
})
