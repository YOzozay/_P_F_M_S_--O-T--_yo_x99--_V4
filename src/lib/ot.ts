import { todayBangkok } from './date.ts'
import type { OtEntry, OtSettings, OtType, SalaryHistoryItem, WorkDay } from './types.ts'

export const OT_TYPE_LABEL: Record<OtType, string> = {
  workday_ot: 'OT วันทำงาน',
  holiday_work: 'ทำงานวันหยุด (เวลาปกติ)',
  holiday_ot: 'OT วันหยุด',
}

export const DEFAULT_OT_DEFAULTS = {
  hours_per_day: 8,
  divisor_days: 30,
  cutoff_day: 20,
  workday_ot_rate: 1.5,
  holiday_work_rate: 1.0,
  holiday_ot_rate: 3.0,
  round_minutes: 0,
  working_days_per_cycle: 22,
  ot_meal_threshold_hours: 2,
  meal_normal_per_day: 0,
  meal_ot_per_day: 0,
  fuel_per_day: 0,
  diligence_allowance: 0,
  social_security_max_base: 17500,
  social_security_rate: 0.05,
  student_loan_fixed: 0,
} as const

export const ROUND_MINUTE_OPTIONS = [0, 5, 10, 15, 30, 60] as const

const pad2 = (n: number) => String(n).padStart(2, '0')
const roundSatang = (val: number) => Math.round((val + Number.EPSILON) * 100)

export function daysInMonth(year: number, month1to12: number): number {
  return new Date(Date.UTC(year, month1to12, 0)).getUTCDate()
}

export function shiftMonth(monthStr: string, delta: number): string {
  const [y, m] = monthStr.split('-').map(Number)
  const total = y * 12 + (m - 1) + delta
  const ny = Math.floor(total / 12)
  const nm = ((total % 12) + 12) % 12 + 1
  return `${ny}-${pad2(nm)}`
}

export function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + days))
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`
}

/** คำนวณค่าจ้างต่อชั่วโมง (ปัด 4 ตำแหน่งให้ตรง numeric(10,4) ในฐานข้อมูล) */
export function hourlyRate(monthlySalary: number, hoursPerDay = 8, divisorDays = 30): number {
  if (!(monthlySalary > 0) || !(hoursPerDay > 0) || !(divisorDays > 0)) return 0
  return Math.round(((monthlySalary / divisorDays / hoursPerDay) + Number.EPSILON) * 10000) / 10000
}

export function multiplierForType(
  settings: Pick<OtSettings, 'workday_ot_rate' | 'holiday_work_rate' | 'holiday_ot_rate'>,
  otType: OtType,
): number {
  switch (otType) {
    case 'workday_ot':
      return Number(settings.workday_ot_rate)
    case 'holiday_work':
      return Number(settings.holiday_work_rate)
    case 'holiday_ot':
      return Number(settings.holiday_ot_rate)
  }
}

/**
 * คำนวณช่วงวัน [from, to] (รวมทั้งสองวันตามเวลาไทย) และช่วง [fromAt, toAt) สำหรับ query timestamptz
 * เช่น cycleMonth='2026-12', cutoffDay=20 -> 2026-11-21 ถึง 2026-12-20
 * cutoffDay=31 จะปรับตามวันสิ้นเดือนของแต่ละเดือน (28/29/30/31)
 */
export function cycleDateRange(cycleMonth: string, cutoffDay = 20) {
  const cut = Math.min(31, Math.max(1, Math.trunc(cutoffDay)))
  const prevMonth = shiftMonth(cycleMonth, -1)
  const [py, pm] = prevMonth.split('-').map(Number)
  const [y, m] = cycleMonth.split('-').map(Number)

  const prevEndDay = Math.min(cut, daysInMonth(py, pm))
  const from = addDays(`${prevMonth}-${pad2(prevEndDay)}`, 1)

  const endDay = Math.min(cut, daysInMonth(y, m))
  const to = `${cycleMonth}-${pad2(endDay)}`
  const nextDay = addDays(to, 1)

  return {
    from,
    to,
    fromAt: `${from}T00:00:00+07:00`,
    toAt: `${nextDay}T00:00:00+07:00`,
  }
}

/** แปลงวันที่ YYYY-MM-DD (เวลาไทย) เป็นรอบเงินเดือน YYYY-MM */
export function cycleOfDate(dateStr: string, cutoffDay = 20): string {
  const cut = Math.min(31, Math.max(1, Math.trunc(cutoffDay)))
  const [y, m, d] = dateStr.split('-').map(Number)
  const endDay = Math.min(cut, daysInMonth(y, m))
  const base = `${y}-${pad2(m)}`
  return d > endDay ? shiftMonth(base, 1) : base
}

/** แยกวันที่และเวลา HH:mm ตามเวลาไทย Asia/Bangkok */
export function bangkokParts(iso: string): { date: string; time: string } {
  const dt = new Date(iso)
  if (Number.isNaN(dt.getTime())) return { date: '', time: '00:00' }
  const date = todayBangkok(dt)
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Bangkok',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(dt)
  return { date, time: time === '24:00' ? '00:00' : time }
}

export function cycleOfTimestamp(iso: string, cutoffDay = 20): string {
  return cycleOfDate(todayBangkok(new Date(iso)), cutoffDay)
}

/** สร้าง timestamp ISO จากวันที่ + จำนวนชั่วโมง (รองรับ max ทศนิยม 2 ตำแหน่ง, ไม่เกิน 24 ชม.) */
export function parseHoursInput(raw: string): number | null {
  const s = raw.trim()
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(s)) return null
  const n = Number(s)
  return n > 0 && n <= 24 ? n : null
}

export function buildHoursShift(dateStr: string, hours: number, otType: OtType = 'workday_ot') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || !Number.isFinite(hours) || hours <= 0 || hours > 24) {
    return null
  }
  const cleanHours = Math.round(hours * 100) / 100
  const anchor = otType === 'holiday_work' ? '08:00' : otType === 'holiday_ot' ? '17:00' : '18:00'
  const startDt = new Date(`${dateStr}T${anchor}:00+07:00`)
  if (Number.isNaN(startDt.getTime())) return null
  const endDt = new Date(startDt.getTime() + Math.round(cleanHours * 3600) * 1000)
  return {
    startAt: startDt.toISOString(),
    endAt: endDt.toISOString(),
    hours: cleanHours,
  }
}

/** สร้าง timestamp ISO จากวันที่เริ่ม + เวลาเริ่ม + เวลาเลิก (ถ้าเวลาเลิก <= เวลาเริ่ม ถือว่าข้ามเที่ยงคืน +1 วัน) */
export function buildShiftTimestamps(startDate: string, startTime: string, endTime: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{2}:\d{2}/.test(startTime) || !/^\d{2}:\d{2}/.test(endTime)) {
    return null
  }
  const crossesMidnight = endTime <= startTime
  const endDate = crossesMidnight ? addDays(startDate, 1) : startDate
  const startDt = new Date(`${startDate}T${startTime}:00+07:00`)
  const endDt = new Date(`${endDate}T${endTime}:00+07:00`)
  if (Number.isNaN(startDt.getTime()) || Number.isNaN(endDt.getTime())) return null
  return { startAt: startDt.toISOString(), endAt: endDt.toISOString(), endDate, crossesMidnight }
}

export interface OtCalcInput {
  startAt: string
  endAt: string
  breakMinutes: number
  hourlyRate: number
  multiplier: number
  roundMinutes: number
  allowanceAmount?: number
  otMealAmount?: number
}

export interface OtCalcResult {
  valid: boolean
  rawMinutes: number
  netMinutes: number
  paidMinutes: number
  hours: number
  baseAmount: number
  allowanceAmount: number
  otMealAmount: number
  amount: number
}

/** ค่าสวัสดิการรายวัน (ค่าอาหาร Normal + ค่าน้ำมัน) */
export function holidayDailyAllowance(
  settings: Pick<OtSettings, 'meal_normal_per_day' | 'fuel_per_day'>,
): number {
  const satang =
    roundSatang(Number(settings.meal_normal_per_day)) +
    roundSatang(Number(settings.fuel_per_day))
  return Math.max(0, satang) / 100
}

/** คำนวณเวลาทำงานสุทธิและค่า OT (รองรับปัดลงทุก N นาที + ค่าอาหาร Normal/น้ำมัน + ค่าอาหาร OT) */
export function computeOtPay(input: OtCalcInput): OtCalcResult {
  const startMs = Date.parse(input.startAt)
  const endMs = Date.parse(input.endAt)
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return {
      valid: false,
      rawMinutes: 0,
      netMinutes: 0,
      paidMinutes: 0,
      hours: 0,
      baseAmount: 0,
      allowanceAmount: 0,
      otMealAmount: 0,
      amount: 0,
    }
  }
  const rawMinutes = Math.round((endMs - startMs) / 60000)
  const netMinutes = rawMinutes - Math.max(0, Math.trunc(input.breakMinutes))
  if (netMinutes <= 0) {
    return {
      valid: false,
      rawMinutes,
      netMinutes,
      paidMinutes: 0,
      hours: 0,
      baseAmount: 0,
      allowanceAmount: 0,
      otMealAmount: 0,
      amount: 0,
    }
  }
  const round = Math.max(0, Math.trunc(input.roundMinutes))
  const paidMinutes = round > 0 ? Math.floor(netMinutes / round) * round : netMinutes
  const hours = paidMinutes / 60
  const baseSatang = roundSatang((paidMinutes / 60) * input.hourlyRate * input.multiplier)
  const allowanceSatang = roundSatang(Math.max(0, input.allowanceAmount ?? 0))
  const otMealSatang = roundSatang(Math.max(0, input.otMealAmount ?? 0))
  return {
    valid: true,
    rawMinutes,
    netMinutes,
    paidMinutes,
    hours,
    baseAmount: baseSatang / 100,
    allowanceAmount: allowanceSatang / 100,
    otMealAmount: otMealSatang / 100,
    amount: (baseSatang + allowanceSatang + otMealSatang) / 100,
  }
}

/**
 * แยกกะวันหยุดที่เกินชั่วโมงทำงานปกติ (เช่น เกิน 8 ชม.) ออกเป็น 2 รายการ:
 * 1) holiday_work เท่ากับ hoursPerDay (รับ breakMinutes ไปด้วย)
 * 2) holiday_ot สำหรับชั่วโมงส่วนเกิน (breakMinutes = 0)
 */
export function splitHolidayShift(input: {
  startAt: string
  endAt: string
  breakMinutes: number
  hoursPerDay: number
}) {
  const startMs = Date.parse(input.startAt)
  const endMs = Date.parse(input.endAt)
  const breakMin = Math.max(0, Math.trunc(input.breakMinutes))
  const normalMin = Math.round(input.hoursPerDay * 60)
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || normalMin <= 0) return null

  const netMin = Math.round((endMs - startMs) / 60000) - breakMin
  if (netMin <= normalMin) return null

  const splitIso = new Date(startMs + (normalMin + breakMin) * 60000).toISOString()
  return {
    holidayWork: {
      startAt: input.startAt,
      endAt: splitIso,
      breakMinutes: breakMin,
      otType: 'holiday_work' as const,
      minutes: normalMin,
    },
    holidayOt: {
      startAt: splitIso,
      endAt: input.endAt,
      breakMinutes: 0,
      otType: 'holiday_ot' as const,
      minutes: netMin - normalMin,
    },
  }
}

export function entryPaidMinutes(entry: Pick<OtEntry, 'start_at' | 'end_at' | 'break_minutes' | 'round_minutes'>): number {
  const startMs = Date.parse(entry.start_at)
  const endMs = Date.parse(entry.end_at)
  const net = Math.round((endMs - startMs) / 60000) - entry.break_minutes
  if (net <= 0) return 0
  return entry.round_minutes > 0 ? Math.floor(net / entry.round_minutes) * entry.round_minutes : net
}

export function summarizeOt(
  entries: (Pick<OtEntry, 'amount' | 'start_at' | 'end_at' | 'break_minutes' | 'round_minutes' | 'ot_type'> & {
    allowance_amount?: number
    ot_meal_amount?: number
  })[],
) {
  let satang = 0
  let allowanceSatang = 0
  let otMealSatang = 0
  let minutes = 0
  const byTypeMinutes: Record<OtType, number> = { workday_ot: 0, holiday_work: 0, holiday_ot: 0 }

  for (const e of entries) {
    satang += Math.round(Number(e.amount) * 100)
    allowanceSatang += roundSatang(Number(e.allowance_amount ?? 0))
    otMealSatang += roundSatang(Number(e.ot_meal_amount ?? 0))
    const mins = entryPaidMinutes(e)
    minutes += mins
    byTypeMinutes[e.ot_type] += mins
  }
  return {
    totalAmount: satang / 100,
    totalAllowanceAmount: allowanceSatang / 100,
    totalOtMealAmount: otMealSatang / 100,
    totalMinutes: minutes,
    totalHours: minutes / 60,
    byTypeMinutes,
  }
}

/**
 * นับจำนวนวันทำงานไม่ซ้ำสำหรับคำนวณค่าอาหาร Normal + ค่าน้ำมันในสรุปรอบ
 * โดยหักวันที่ได้รับค่าอาหาร Normal + ค่าน้ำมันรวมอยู่ในยอดรายการ OT วันหยุดแล้ว เพื่อกันนับซ้ำ
 */
export function countWorkedDays(
  entries: (Pick<OtEntry, 'start_at'> & { allowance_amount?: number })[],
  workDays: Pick<WorkDay, 'work_date'>[],
): number {
  const allowanceDates = new Set<string>()
  const dates = new Set<string>()
  for (const e of entries) {
    const d = bangkokParts(e.start_at).date
    if (!d) continue
    if (Number(e.allowance_amount ?? 0) > 0) allowanceDates.add(d)
    else dates.add(d)
  }
  for (const w of workDays) {
    if (w.work_date) dates.add(w.work_date)
  }
  for (const d of allowanceDates) dates.delete(d)
  return dates.size
}

/** นับจำนวนวันทำงานทั้งหมดที่ไม่ซ้ำในรอบ (รวมทั้งปุ่มวันทำงานปกติและวันที่ทำ OT ทุกประเภท) */
export function countTotalWorkedDays(
  entries: Pick<OtEntry, 'start_at'>[],
  workDays: Pick<WorkDay, 'work_date'>[],
): number {
  const dates = new Set<string>()
  for (const w of workDays) {
    if (w.work_date) dates.add(w.work_date)
  }
  for (const e of entries) {
    const d = bangkokParts(e.start_at).date
    if (d) dates.add(d)
  }
  return dates.size
}

/** หาฐานเงินเดือนที่มีผล ณ วันสิ้นรอบ (ถ้าไม่มีประวัติก่อนวันนั้น ใช้ค่าจาก ot_settings) */
export function effectiveSalaryForDate(
  settings: Pick<OtSettings, 'monthly_salary'>,
  history: Pick<SalaryHistoryItem, 'effective_date' | 'monthly_salary'>[],
  asOfDate: string,
): number {
  const matching = history
    .filter((h) => h.effective_date <= asOfDate)
    .sort((a, b) => a.effective_date.localeCompare(b.effective_date))
  if (matching.length > 0) return Number(matching[matching.length - 1].monthly_salary)
  return Number(settings.monthly_salary)
}

/** นับจำนวนวันที่มีชั่วโมง OT (workday_ot + holiday_ot) ถึงเกณฑ์ได้ค่าอาหาร OT ที่ยังไม่รวมในยอดรายการ OT */
export function countOtMealDays(
  entries: (Pick<OtEntry, 'start_at' | 'end_at' | 'break_minutes' | 'round_minutes' | 'ot_type'> & {
    ot_meal_amount?: number
  })[],
  thresholdHours: number,
): number {
  if (!(thresholdHours > 0)) return 0
  const thresholdMinutes = Math.round(thresholdHours * 60)
  const perDay = new Map<string, number>()
  const bakedDates = new Set<string>()
  for (const e of entries) {
    const date = bangkokParts(e.start_at).date
    if (!date) continue
    if (Number(e.ot_meal_amount ?? 0) > 0) bakedDates.add(date)
    if (e.ot_type === 'holiday_work') continue
    perDay.set(date, (perDay.get(date) ?? 0) + entryPaidMinutes(e))
  }
  let days = 0
  for (const [date, mins] of perDay.entries()) {
    if (!bakedDates.has(date) && mins >= thresholdMinutes) days++
  }
  return days
}

export interface PayrollSummary {
  baseSalary: number
  otPay: number
  workingDays: number
  otMealDays: number
  mealNormal: number
  mealOt: number
  fuel: number
  diligence: number
  totalAllowances: number
  grossIncome: number
  socialSecurity: number
  studentLoan: number
  totalDeductions: number
  netIncome: number
}

/** สรุปรายได้–รายการหักประจำรอบเงินเดือน (คำนวณเป็นสตางค์เพื่อลดความคลาดเคลื่อนทศนิยม) */
export function calculatePayrollSummary(input: {
  settings: OtSettings
  entries: OtEntry[]
  cycleEndDate: string
  salaryHistory?: SalaryHistoryItem[]
  workingDaysOverride?: number
  workDays?: Pick<WorkDay, 'work_date'>[]
  daysMode?: 'logged' | 'custom'
}): PayrollSummary {
  const {
    settings,
    entries,
    cycleEndDate,
    salaryHistory = [],
    workingDaysOverride,
    workDays = [],
    daysMode = 'custom',
  } = input
  const baseSalary = effectiveSalaryForDate(settings, salaryHistory, cycleEndDate)
  const otSum = summarizeOt(entries)
  const otTotalSatang = roundSatang(otSum.totalAmount)
  const bakedAllowanceSatang = roundSatang(otSum.totalAllowanceAmount)
  const bakedOtMealSatang = roundSatang(otSum.totalOtMealAmount)
  const otWageSatang = Math.max(0, otTotalSatang - bakedAllowanceSatang - bakedOtMealSatang)

  const bakedOtMealDates = new Set<string>()
  for (const e of entries) {
    if (Number(e.ot_meal_amount ?? 0) > 0) {
      const d = bangkokParts(e.start_at).date
      if (d) bakedOtMealDates.add(d)
    }
  }
  const legacyOtMealDays = countOtMealDays(entries, Number(settings.ot_meal_threshold_hours))
  const otMealDays = bakedOtMealDates.size + legacyOtMealDays
  const mealOtSatang = bakedOtMealSatang + roundSatang(legacyOtMealDays * Number(settings.meal_ot_per_day))

  let workingDays: number
  let mealNormalSatang: number
  let fuelSatang: number

  if (daysMode === 'logged') {
    workingDays = countTotalWorkedDays(entries, workDays)
    const extraUnbakedDays = countWorkedDays(entries, workDays)
    const unitMeal = roundSatang(Number(settings.meal_normal_per_day))
    const unitFuel = roundSatang(Number(settings.fuel_per_day))
    const unitTotal = unitMeal + unitFuel
    const bakedMealSatang =
      bakedAllowanceSatang <= 0
        ? 0
        : unitTotal > 0
          ? Math.round((bakedAllowanceSatang * unitMeal) / unitTotal)
          : bakedAllowanceSatang
    const bakedFuelSatang = bakedAllowanceSatang - bakedMealSatang

    mealNormalSatang = bakedMealSatang + roundSatang(extraUnbakedDays * Number(settings.meal_normal_per_day))
    fuelSatang = bakedFuelSatang + roundSatang(extraUnbakedDays * Number(settings.fuel_per_day))
  } else {
    workingDays = Math.max(0, workingDaysOverride ?? Number(settings.working_days_per_cycle))
    mealNormalSatang = roundSatang(workingDays * Number(settings.meal_normal_per_day))
    fuelSatang = roundSatang(workingDays * Number(settings.fuel_per_day))
  }

  const baseSatang = roundSatang(baseSalary)
  const diligenceSatang = roundSatang(Number(settings.diligence_allowance))
  const allowancesSatang = mealNormalSatang + mealOtSatang + fuelSatang + diligenceSatang
  const grossSatang = baseSatang + otWageSatang + allowancesSatang

  const ssMaxBase = Math.max(0, Number(settings.social_security_max_base))
  const ssRate = Math.max(0, Number(settings.social_security_rate))
  const ssBase = ssMaxBase > 0 ? Math.min(baseSalary, ssMaxBase) : baseSalary
  const ssoSatang = roundSatang(ssBase * ssRate)
  const studentLoanSatang = roundSatang(Math.max(0, Number(settings.student_loan_fixed)))
  const deductionsSatang = ssoSatang + studentLoanSatang
  const netSatang = grossSatang - deductionsSatang

  return {
    baseSalary: baseSatang / 100,
    otPay: otWageSatang / 100,
    workingDays,
    otMealDays,
    mealNormal: mealNormalSatang / 100,
    mealOt: mealOtSatang / 100,
    fuel: fuelSatang / 100,
    diligence: diligenceSatang / 100,
    totalAllowances: allowancesSatang / 100,
    grossIncome: grossSatang / 100,
    socialSecurity: ssoSatang / 100,
    studentLoan: studentLoanSatang / 100,
    totalDeductions: deductionsSatang / 100,
    netIncome: netSatang / 100,
  }
}

export interface OtCycleGroup {
  cycle: string
  range: ReturnType<typeof cycleDateRange>
  entries: OtEntry[]
  totalAmount: number
  totalMinutes: number
}

export function groupEntriesByCycle(entries: OtEntry[], cutoffDay = 20): OtCycleGroup[] {
  const map = new Map<string, OtEntry[]>()
  for (const entry of entries) {
    const cycle = cycleOfTimestamp(entry.start_at, cutoffDay)
    const bucket = map.get(cycle)
    if (bucket) bucket.push(entry)
    else map.set(cycle, [entry])
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([cycle, list]) => {
      const sum = summarizeOt(list)
      return {
        cycle,
        range: cycleDateRange(cycle, cutoffDay),
        entries: list,
        totalAmount: sum.totalAmount,
        totalMinutes: sum.totalMinutes,
      }
    })
}

function csvCell(value: string | number | null | undefined): string {
  const raw = value == null ? '' : String(value)
  // ป้องกัน Excel formula injection สำหรับข้อความที่ขึ้นต้นด้วย =, +, -, @
  const safe = /^[=+\-@]/.test(raw) && typeof value === 'string' ? `'${raw}` : raw
  return `"${safe.replace(/"/g, '""')}"`
}

export function otEntriesToCsv(entries: OtEntry[], cutoffDay = 20): string {
  const header = [
    'รอบเงินเดือน',
    'วันที่เริ่ม',
    'เวลาเริ่ม',
    'วันที่เลิก',
    'เวลาเลิก',
    'พัก(นาที)',
    'ชั่วโมงสุทธิ',
    'ประเภท',
    'ตัวคูณ',
    'ค่าจ้าง/ชม.',
    'อาหารปกติ+น้ำมัน(บาท)',
    'อาหาร OT(บาท)',
    'ยอดเงิน(บาท)',
    'หมายเหตุ',
  ]
  const rows = entries.map((e) => {
    const s = bangkokParts(e.start_at)
    const end = bangkokParts(e.end_at)
    const hours = (entryPaidMinutes(e) / 60).toFixed(2)
    return [
      cycleOfTimestamp(e.start_at, cutoffDay),
      s.date,
      e.entry_mode === 'hours' ? 'กรอกชั่วโมง' : s.time,
      e.entry_mode === 'hours' ? s.date : end.date,
      e.entry_mode === 'hours' ? '-' : end.time,
      e.break_minutes,
      hours,
      OT_TYPE_LABEL[e.ot_type],
      Number(e.multiplier).toFixed(2),
      Number(e.hourly_rate).toFixed(4),
      Number(e.allowance_amount ?? 0).toFixed(2),
      Number(e.ot_meal_amount ?? 0).toFixed(2),
      Number(e.amount).toFixed(2),
      e.note ?? '',
    ].map(csvCell).join(',')
  })
  return `\uFEFF${[header.map(csvCell).join(','), ...rows].join('\r\n')}`
}
