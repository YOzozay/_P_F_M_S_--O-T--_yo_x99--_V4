// Platform-independent Thai message parser for Telegram (and future LINE) chat logging.
// Pure functions only — safe for Deno Edge Functions, Node tests, and browser bundles.

export type BookRole = 'owner' | 'editor' | 'viewer'

export interface ParserCategory {
  id: string
  name: string
  kind: 'income' | 'expense'
}

export interface ParserBook {
  id: string
  name: string
  role: BookRole
}

export interface ParserOtSettings {
  monthly_salary: number
  hours_per_day: number
  divisor_days: number
  cutoff_day: number
  workday_ot_rate: number
  holiday_work_rate: number
  holiday_ot_rate: number
  round_minutes: number
  ot_meal_threshold_hours: number
  meal_normal_per_day: number
  meal_ot_per_day: number
  fuel_per_day: number
}

export interface ParserInstallmentNextDue {
  id: string
  seq: number
  due_date: string
  amount: number
}

export interface ParserInstallmentPlan {
  id: string
  title: string
  months: number
  nextDue: ParserInstallmentNextDue | null
}

export interface ParserRecurringPlan {
  id: string
  title: string
  monthly_amount: number
  due_day: number
  nextDue: { cycle_month: string; due_date: string } | null
}

export interface ParseContext {
  today: string // YYYY-MM-DD (Asia/Bangkok)
  defaultBook: ParserBook | null
  editableBooks: ParserBook[]
  categories: ParserCategory[]
  otSettings: ParserOtSettings | null
  effectiveSalary?: number
  existingAllowanceDates?: string[]
  existingOtMealDates?: string[]
  workDayDates?: string[]
  installmentPlans: ParserInstallmentPlan[]
  recurringPlans?: ParserRecurringPlan[]
}

export interface TransactionDraftPayload {
  type: 'transaction'
  book_id: string
  book_name: string
  kind: 'income' | 'expense'
  category_id: string | null
  category_name: string | null
  amount: number
  occurred_on: string
  note: string | null
}

export interface OtItemDraft {
  entry_mode: 'hours' | 'time'
  start_at: string
  end_at: string
  break_minutes: number
  ot_type: 'workday_ot' | 'holiday_work' | 'holiday_ot'
  multiplier: number
  hourly_rate: number
  round_minutes: number
  allowance_amount: number
  ot_meal_amount: number
  hours: number
  base_amount: number
  total_amount: number
  date: string
  note: string | null
}

export interface OtDraftPayload {
  type: 'ot_entry'
  items: OtItemDraft[]
}

export interface InstallmentDraftPayload {
  type: 'installment_payment'
  payment_id: string
  plan_title: string
  seq: number
  months: number
  due_date: string
  amount: number
  book_id: string
  book_name: string
  paid_on: string
}

export interface RecurringDraftPayload {
  type: 'recurring_payment'
  recurring_id: string
  plan_title: string
  cycle_month: string
  due_date: string
  amount: number
  book_id: string
  book_name: string
  paid_on: string
}

export type ChatDraftPayload =
  | TransactionDraftPayload
  | OtDraftPayload
  | InstallmentDraftPayload
  | RecurringDraftPayload

export type ParseResult =
  | { kind: 'command'; command: 'link'; code?: string }
  | { kind: 'command'; command: 'help' }
  | { kind: 'command'; command: 'undo' }
  | { kind: 'command'; command: 'today' }
  | { kind: 'command'; command: 'book'; query?: string }
  | { kind: 'draft'; payload: ChatDraftPayload; summaryText: string }
  | { kind: 'question'; message: string }
  | { kind: 'error'; message: string }

const THAI_DIGITS = '๐๑๒๓๔๕๖๗๘๙'

export function normalizeDigits(input: string): string {
  return input.replace(/[๐-๙]/g, (ch) => String(THAI_DIGITS.indexOf(ch)))
}

function roundSatang(n: number): number {
  return Math.round(n * 100)
}

function formatMoney(n: number): string {
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function isValidYmd(y: number, m: number, d: number): boolean {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false
  if (y < 1970 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) return false
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

export function addYmdDays(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays))
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`
}

function extractDateFromText(
  raw: string,
  todayYmd: string,
): { date: string; rest: string } | { invalidDate: true } {
  const todayYear = Number(todayYmd.slice(0, 4))
  let text = raw.trim()

  if (/(?:^|\s)(เมื่อวานซืน|วันก่อน)(?=$|\s)/.test(text)) {
    text = text.replace(/(?:^|\s)(เมื่อวานซืน|วันก่อน)(?=$|\s)/, ' ').trim()
    return { date: addYmdDays(todayYmd, -2), rest: text }
  }
  if (/(?:^|\s)เมื่อวาน(?=$|\s)/.test(text)) {
    text = text.replace(/(?:^|\s)เมื่อวาน(?=$|\s)/, ' ').trim()
    return { date: addYmdDays(todayYmd, -1), rest: text }
  }
  if (/(?:^|\s)วันนี้(?=$|\s)/.test(text)) {
    text = text.replace(/(?:^|\s)วันนี้(?=$|\s)/, ' ').trim()
    return { date: todayYmd, rest: text }
  }

  const isoMatch = /(?:^|\s)(\d{4})-(\d{1,2})-(\d{1,2})(?=$|\s)/.exec(text)
  if (isoMatch) {
    const y = Number(isoMatch[1])
    const m = Number(isoMatch[2])
    const d = Number(isoMatch[3])
    if (!isValidYmd(y, m, d)) return { invalidDate: true }
    return {
      date: `${y}-${pad2(m)}-${pad2(d)}`,
      rest: text.replace(isoMatch[0], ' ').replace(/\s+/g, ' ').trim(),
    }
  }

  const fullSlash = /(?:^|\s)(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?=$|\s)/.exec(text)
  if (fullSlash) {
    const d = Number(fullSlash[1])
    const m = Number(fullSlash[2])
    let y = Number(fullSlash[3])
    if (y > 2400) y -= 543
    if (!isValidYmd(y, m, d)) return { invalidDate: true }
    return {
      date: `${y}-${pad2(m)}-${pad2(d)}`,
      rest: text.replace(fullSlash[0], ' ').replace(/\s+/g, ' ').trim(),
    }
  }

  const shortSlash = /(?:^|\s)(\d{1,2})\/(\d{1,2})(?=$|\s)/.exec(text)
  if (shortSlash) {
    const d = Number(shortSlash[1])
    const m = Number(shortSlash[2])
    if (!isValidYmd(todayYear, m, d)) return { invalidDate: true }
    return {
      date: `${todayYear}-${pad2(m)}-${pad2(d)}`,
      rest: text.replace(shortSlash[0], ' ').replace(/\s+/g, ' ').trim(),
    }
  }

  return { date: todayYmd, rest: text }
}

function parsePositiveNumber(token: string): number | null {
  const cleaned = token.replace(/,/g, '').trim()
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(cleaned)) return null
  const val = Number(cleaned)
  return Number.isFinite(val) && val > 0 ? val : null
}

function computeRate(salary: number, hoursPerDay: number, divisorDays = 30): number {
  if (!(salary > 0) || !(hoursPerDay > 0) || !(divisorDays > 0)) return 0
  return Math.round((salary / divisorDays / hoursPerDay) * 10000) / 10000
}

function buildOtItem(input: {
  date: string
  entryMode: 'hours' | 'time'
  startAt: string
  endAt: string
  minutes: number
  otType: 'workday_ot' | 'holiday_work' | 'holiday_ot'
  settings: ParserOtSettings
  effectiveSalary: number
  includeNormalAllowance: boolean
  includeOtMeal: boolean
  note: string | null
}): OtItemDraft {
  const mult =
    input.otType === 'workday_ot'
      ? Number(input.settings.workday_ot_rate)
      : input.otType === 'holiday_work'
        ? Number(input.settings.holiday_work_rate)
        : Number(input.settings.holiday_ot_rate)
  const roundMin = input.entryMode === 'hours' ? 0 : Math.max(0, Math.trunc(Number(input.settings.round_minutes) || 0))
  const paidMin = roundMin > 0 ? Math.floor(input.minutes / roundMin) * roundMin : input.minutes
  const hours = paidMin / 60
  const rate = computeRate(input.effectiveSalary, Number(input.settings.hours_per_day), Number(input.settings.divisor_days))
  const baseSatang = roundSatang((paidMin / 60) * rate * mult)
  const allowanceSatang = input.includeNormalAllowance
    ? roundSatang(Number(input.settings.meal_normal_per_day)) + roundSatang(Number(input.settings.fuel_per_day))
    : 0
  const otMealSatang = input.includeOtMeal ? roundSatang(Number(input.settings.meal_ot_per_day)) : 0

  return {
    entry_mode: input.entryMode,
    start_at: input.startAt,
    end_at: input.endAt,
    break_minutes: 0,
    ot_type: input.otType,
    multiplier: mult,
    hourly_rate: rate,
    round_minutes: roundMin,
    allowance_amount: allowanceSatang / 100,
    ot_meal_amount: otMealSatang / 100,
    hours,
    base_amount: baseSatang / 100,
    total_amount: (baseSatang + allowanceSatang + otMealSatang) / 100,
    date: input.date,
    note: input.note,
  }
}

const OT_TYPE_THAI: Record<OtItemDraft['ot_type'], string> = {
  workday_ot: 'OT วันทำงาน',
  holiday_work: 'ทำงานวันหยุด (เวลาปกติ)',
  holiday_ot: 'OT วันหยุด',
}

function parseOtCommand(text: string, ctx: ParseContext): ParseResult {
  if (!ctx.otSettings) {
    return {
      kind: 'error',
      message: 'ยังไม่ได้ตั้งค่าเงินเดือนและสูตร OT กรุณาไปตั้งค่าในหน้าเว็บ "ตั้งค่า & แชร์" ก่อนบันทึก OT ครับ',
    }
  }
  const settings = ctx.otSettings
  const salary = ctx.effectiveSalary ?? Number(settings.monthly_salary)
  if (!(salary > 0)) {
    return {
      kind: 'error',
      message: 'กรุณาตั้งค่าเงินเดือนฐานบนหน้าเว็บก่อนบันทึก OT ครับ',
    }
  }

  const dateRes = extractDateFromText(text, ctx.today)
  if ('invalidDate' in dateRes) {
    return { kind: 'question', message: 'รูปแบบวันที่ไม่ถูกต้อง ลองพิมพ์เช่น "เมื่อวาน" หรือ "3/12" ครับ' }
  }
  const targetDate = dateRes.date
  let body = dateRes.rest
    .replace(/^(?:โอที|ot|ทำงานวันหยุด|วันหยุด)/i, (m) => (m === 'วันหยุด' || m === 'ทำงานวันหยุด' ? m : ''))
    .trim()

  const isHoliday = /ทำงานวันหยุด|วันหยุด|หยุด/i.test(dateRes.rest)
  const hasExplicit3x = /\b3\s*x\b|\bx\s*3\b/i.test(body)
  const hasExplicit1x = /\b1\s*x\b|\bx\s*1\b/i.test(body)

  // Clean keyword/multiplier markers before extracting time range or hours
  body = body
    .replace(/ทำงานวันหยุด|วันหยุด|หยุด|(?:\b3\s*x\b|\bx\s*3\b)|(?:\b1\.?5\s*x\b|\bx\s*1\.?5\b)|(?:\b1\s*x\b|\bx\s*1\b)/gi, ' ')
    .replace(/ชั่วโมง|ชม\.?/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  const allowanceUsed =
    (ctx.existingAllowanceDates ?? []).includes(targetDate) ||
    (ctx.workDayDates ?? []).includes(targetDate)
  const otMealUsed = (ctx.existingOtMealDates ?? []).includes(targetDate)
  const thresholdMin = Math.round(Math.max(0, Number(settings.ot_meal_threshold_hours)) * 60)

  let entryMode: 'hours' | 'time' = 'hours'
  let startAt = ''
  let endAt = ''
  let minutes = 0
  let hoursValue = 0

  const timeRangeMatch = /(\d{1,2})[:.](\d{2})\s*[-–ถึง]+\s*(\d{1,2})[:.](\d{2})/.exec(body)
  if (timeRangeMatch) {
    const sh = Number(timeRangeMatch[1])
    const sm = Number(timeRangeMatch[2])
    const eh = Number(timeRangeMatch[3])
    const em = Number(timeRangeMatch[4])
    if (sh > 23 || sm > 59 || eh > 23 || em > 59) {
      return { kind: 'question', message: 'เวลาไม่ถูกต้อง ตัวอย่างที่ใช้ได้: "โอที 18:00-20:30"' }
    }
    entryMode = 'time'
    const startTime = `${pad2(sh)}:${pad2(sm)}`
    const endTime = `${pad2(eh)}:${pad2(em)}`
    const endDate = endTime <= startTime ? addYmdDays(targetDate, 1) : targetDate
    startAt = new Date(`${targetDate}T${startTime}:00+07:00`).toISOString()
    endAt = new Date(`${endDate}T${endTime}:00+07:00`).toISOString()
    minutes = Math.round((Date.parse(endAt) - Date.parse(startAt)) / 60000)
    hoursValue = minutes / 60
  } else {
    const hrMatch = /^(\d{1,2}(?:[.,]\d{1,2})?)/.exec(body) || /\b(\d{1,2}(?:\.\d{1,2})?)\b/.exec(body)
    if (!hrMatch) {
      return {
        kind: 'question',
        message: 'กรุณาระบุจำนวนชั่วโมงหรือช่วงเวลา เช่น "โอที 2 ชม", "โอที 18:00-20:30" หรือ "โอที หยุด 8"',
      }
    }
    const parsedH = parsePositiveNumber(hrMatch[1])
    if (parsedH === null || parsedH > 24) {
      return {
        kind: 'question',
        message: 'จำนวนชั่วโมง OT ต้องมากกว่า 0 และไม่เกิน 24 ชั่วโมง (เช่น "โอที 2.5 ชม")',
      }
    }
    hoursValue = parsedH
    minutes = Math.round(parsedH * 60)
    const startHour = isHoliday && !hasExplicit3x ? '08:00' : '18:00'
    const sMs = Date.parse(`${targetDate}T${startHour}:00+07:00`)
    startAt = new Date(sMs).toISOString()
    endAt = new Date(sMs + Math.round(parsedH * 3600) * 1000).toISOString()
  }

  const hoursPerDay = Number(settings.hours_per_day) || 8
  const normalMin = Math.round(hoursPerDay * 60)
  const canNormalAllow = !allowanceUsed && Number(settings.meal_normal_per_day) + Number(settings.fuel_per_day) > 0

  const items: OtItemDraft[] = []
  if (isHoliday && !hasExplicit3x && !hasExplicit1x && minutes > normalMin) {
    // แยกกะวันหยุดเกิน 8 ชม.: 8 ชม. แรกเป็น holiday_work (1x), ที่เหลือเป็น holiday_ot (3x)
    const sMs = Date.parse(startAt)
    const splitIso = new Date(sMs + normalMin * 60000).toISOString()
    const otMin = minutes - normalMin
    const includeOtMeal2 = !otMealUsed && Number(settings.meal_ot_per_day) > 0 && (thresholdMin <= 0 || otMin >= thresholdMin)

    items.push(
      buildOtItem({
        date: targetDate,
        entryMode,
        startAt,
        endAt: splitIso,
        minutes: normalMin,
        otType: 'holiday_work',
        settings,
        effectiveSalary: salary,
        includeNormalAllowance: canNormalAllow,
        includeOtMeal: false,
        note: 'ทำงานวันหยุดในเวลาปกติ',
      }),
      buildOtItem({
        date: targetDate,
        entryMode,
        startAt: splitIso,
        endAt,
        minutes: otMin,
        otType: 'holiday_ot',
        settings,
        effectiveSalary: salary,
        includeNormalAllowance: false,
        includeOtMeal: includeOtMeal2,
        note: 'OT วันหยุดเกินเวลาปกติ',
      }),
    )
  } else {
    const otType: OtItemDraft['ot_type'] = isHoliday
      ? hasExplicit3x
        ? 'holiday_ot'
        : 'holiday_work'
      : 'workday_ot'
    const otMealEligible = otType === 'workday_ot' || otType === 'holiday_ot'
    const includeOtMeal =
      otMealEligible &&
      !otMealUsed &&
      Number(settings.meal_ot_per_day) > 0 &&
      (thresholdMin <= 0 || minutes >= thresholdMin)

    items.push(
      buildOtItem({
        date: targetDate,
        entryMode,
        startAt,
        endAt,
        minutes,
        otType,
        settings,
        effectiveSalary: salary,
        includeNormalAllowance: canNormalAllow,
        includeOtMeal,
        note: null,
      }),
    )
  }

  const totalAmount = items.reduce((s, it) => s + it.total_amount, 0)
  const lines = items.map((it) => {
    const parts = [`• ${OT_TYPE_THAI[it.ot_type]} ${it.hours.toFixed(2)} ชม. (${it.multiplier}x) = ฿${formatMoney(it.total_amount)}`]
    if (it.allowance_amount > 0 || it.ot_meal_amount > 0) {
      const sub: string[] = [`ค่าแรง ฿${formatMoney(it.base_amount)}`]
      if (it.allowance_amount > 0) sub.push(`อาหาร/น้ำมัน ฿${formatMoney(it.allowance_amount)}`)
      if (it.ot_meal_amount > 0) sub.push(`อาหาร OT ฿${formatMoney(it.ot_meal_amount)}`)
      parts.push(`  (${sub.join(' + ')})`)
    }
    return parts.join('\n')
  })

  return {
    kind: 'draft',
    payload: { type: 'ot_entry', items },
    summaryText: [
      `🕒 บันทึก OT วันที่ ${targetDate}${items.length > 1 ? ` (แยก ${items.length} รายการ เกิน ${hoursPerDay} ชม.)` : ''}`,
      ...lines,
      items.length > 1 ? `รวมทั้งหมด: ฿${formatMoney(totalAmount)}` : '',
    ].filter(Boolean).join('\n'),
  }
}

type InstallmentOrRecurringMatch =
  | { kind: 'installment'; plan: ParserInstallmentPlan }
  | { kind: 'recurring'; plan: ParserRecurringPlan }

function matchPayablePlans(
  query: string,
  installments: ParserInstallmentPlan[],
  recurring: ParserRecurringPlan[],
): InstallmentOrRecurringMatch[] {
  const lowerQ = query.toLowerCase()
  const all: InstallmentOrRecurringMatch[] = [
    ...installments.map((plan) => ({ kind: 'installment' as const, plan })),
    ...recurring.map((plan) => ({ kind: 'recurring' as const, plan })),
  ]
  const exact = all.filter((item) => item.plan.title.toLowerCase() === lowerQ)
  if (exact.length > 0) return exact
  return all.filter((item) => item.plan.title.toLowerCase().includes(lowerQ))
}

function parseInstallmentCommand(text: string, ctx: ParseContext): ParseResult {
  const q = text.replace(/^(?:จ่ายงวด|จ่ายบิล)/i, '').trim()
  const recurringPlans = ctx.recurringPlans ?? []
  const activeInstallments = ctx.installmentPlans.filter((p) => p.nextDue !== null)
  const activeRecurring = recurringPlans.filter((p) => p.nextDue !== null)

  if (!q) {
    if (activeInstallments.length === 0 && activeRecurring.length === 0) {
      return { kind: 'error', message: 'ยังไม่มีงวดผ่อนชำระหรือบิลประจำที่ค้างจ่ายอยู่ในขณะนี้ครับ' }
    }
    const choices = [
      ...activeInstallments.map((p) => `• ${p.title} (งวด ${p.nextDue!.seq}/${p.months}: ฿${formatMoney(p.nextDue!.amount)})`),
      ...activeRecurring.map((p) => `• ${p.title} (รอบ ${p.nextDue!.cycle_month}: ฿${formatMoney(p.monthly_amount)})`),
    ]
      .slice(0, 6)
      .join('\n')
    return { kind: 'question', message: `ต้องการจ่ายรายการไหนครับ พิมพ์เช่น "จ่ายงวด ชื่อรายการ" หรือ "จ่ายบิล ค่าไฟ 1600"\n${choices}` }
  }

  let matches = matchPayablePlans(q, ctx.installmentPlans, recurringPlans)
  let customAmount: number | null = null

  // รองรับรูปแบบ "จ่ายบิล ค่าไฟ 1620" หรือ "จ่ายงวด บ้าน 15800" เมื่อชื่อเต็มไม่ตรงตรงตัว
  if (matches.length === 0) {
    const amtTail = /^(.+?)\s+([0-9]+(?:,[0-9]{3})*(?:\.[0-9]{1,2})?)(?:\s*(?:บาท|฿))?$/.exec(q)
    if (amtTail) {
      const parsedAmt = parsePositiveNumber(amtTail[2])
      if (parsedAmt !== null) {
        const recOnly = matchPayablePlans(amtTail[1].trim(), [], recurringPlans)
        if (recOnly.length > 0) {
          matches = recOnly
          customAmount = parsedAmt
        }
      }
    }
  }

  if (matches.length === 0) {
    const names = [
      ...activeInstallments.map((p) => `• ${p.title}`),
      ...activeRecurring.map((p) => `• ${p.title}`),
    ]
      .slice(0, 6)
      .join('\n')
    return {
      kind: 'question',
      message: names
        ? `ไม่พบรายการ "${q}" รายการที่ค้างจ่ายอยู่:\n${names}`
        : `ไม่พบรายการ "${q}" และคุณยังไม่มีงวดผ่อนหรือบิลประจำที่ค้างจ่าย`,
    }
  }

  if (matches.length > 1) {
    const list = matches.slice(0, 5).map((m) => `• ${m.plan.title}`).join('\n')
    return { kind: 'question', message: `พบหลายรายการที่ตรงกับ "${q}" กรุณาพิมพ์ชื่อให้เจาะจงขึ้น:\n${list}` }
  }

  const chosen = matches[0]
  if (!ctx.defaultBook) {
    return { kind: 'error', message: 'ไม่พบสมุดบัญชีที่แก้ไขได้สำหรับบันทึกรายจ่ายครับ' }
  }

  if (chosen.kind === 'recurring') {
    const plan = chosen.plan
    if (!plan.nextDue) {
      return { kind: 'error', message: `รายการ "${plan.title}" ชำระรอบปัจจุบันครบแล้วครับ` }
    }
    const payAmt = customAmount ?? plan.monthly_amount
    const payload: RecurringDraftPayload = {
      type: 'recurring_payment',
      recurring_id: plan.id,
      plan_title: plan.title,
      cycle_month: plan.nextDue.cycle_month,
      due_date: plan.nextDue.due_date,
      amount: payAmt,
      book_id: ctx.defaultBook.id,
      book_name: ctx.defaultBook.name,
      paid_on: ctx.today,
    }

    return {
      kind: 'draft',
      payload,
      summaryText: [
        `🏠 จ่ายบิล / รายการประจำ`,
        `รายการ: ${plan.title} (รอบ ${plan.nextDue.cycle_month})`,
        `ยอดชำระ: ฿${formatMoney(payAmt)}`,
        `ครบกำหนด: ${plan.nextDue.due_date} · จ่ายวันที่: ${ctx.today}`,
        `ลงสมุด: ${ctx.defaultBook.name}`,
      ].join('\n'),
    }
  }

  const plan = chosen.plan
  if (!plan.nextDue) {
    return { kind: 'error', message: `แผน "${plan.title}" ชำระครบทั้ง ${plan.months} งวดแล้วครับ` }
  }

  const payload: InstallmentDraftPayload = {
    type: 'installment_payment',
    payment_id: plan.nextDue.id,
    plan_title: plan.title,
    seq: plan.nextDue.seq,
    months: plan.months,
    due_date: plan.nextDue.due_date,
    amount: plan.nextDue.amount,
    book_id: ctx.defaultBook.id,
    book_name: ctx.defaultBook.name,
    paid_on: ctx.today,
  }

  return {
    kind: 'draft',
    payload,
    summaryText: [
      `💳 จ่ายงวดผ่อนชำระ`,
      `รายการ: ${plan.title} (งวด ${plan.nextDue.seq}/${plan.months})`,
      `ยอดชำระ: ฿${formatMoney(plan.nextDue.amount)}`,
      `ครบกำหนดเดิม: ${plan.nextDue.due_date} · จ่ายวันที่: ${ctx.today}`,
      `ลงสมุด: ${ctx.defaultBook.name}`,
    ].join('\n'),
  }
}

function matchCategory(
  noteText: string,
  kind: 'income' | 'expense',
  categories: ParserCategory[],
): ParserCategory | null {
  const clean = noteText.trim().toLowerCase()
  if (!clean) return null
  const scoped = categories.filter((c) => c.kind === kind)
  const exact = scoped.find((c) => c.name.toLowerCase() === clean)
  if (exact) return exact
  const partial = scoped.find(
    (c) => clean.includes(c.name.toLowerCase()) || c.name.toLowerCase().includes(clean),
  )
  return partial ?? null
}

function parseTransactionCommand(text: string, ctx: ParseContext): ParseResult {
  const dateRes = extractDateFromText(text, ctx.today)
  if ('invalidDate' in dateRes) {
    return { kind: 'question', message: 'รูปแบบวันที่ไม่ถูกต้อง ลองพิมพ์เช่น "เมื่อวาน" หรือ "3/12" ครับ' }
  }

  let body = dateRes.rest
  let kind: 'income' | 'expense' | null = null
  let defaultSwipeNote = ''

  if (/^(?:รูดบัตร|รูด|จ่าย|ซื้อ|โอนจ่าย|โอน|ค่า)(?=$|\s|\d)/i.test(body)) {
    kind = 'expense'
    if (/^รูดบัตร(?=$|\s|\d)/i.test(body)) defaultSwipeNote = 'บัตร'
    body = body.replace(/^(?:รูดบัตร|รูด|จ่าย|ซื้อ|โอนจ่าย|โอน|ค่า)/i, '').trim()
  } else if (/^(?:รับ|ได้|เงินเข้า)(?=$|\s|\d)/i.test(body)) {
    kind = 'income'
    body = body.replace(/^(?:รับ|ได้|เงินเข้า)/i, '').trim()
  }

  if (!kind) {
    return {
      kind: 'question',
      message:
        'ไม่เข้าใจคำสั่ง ลองพิมพ์ เช่น:\n• จ่าย 120 ข้าว\n• รูดบัตร 5000\n• รับ 30000 เงินเดือน\n• โอที 2 ชม หรือ โอที หยุด 8\n• จ่ายงวด มือถือ\nหรือพิมพ์ /help',
    }
  }

  const tokens = body ? body.split(/\s+/) : []
  let amount: number | null = null
  const noteTokens: string[] = []

  for (const tok of tokens) {
    const cleanTok = tok.replace(/[฿บาท]/g, '')
    if (amount === null && cleanTok) {
      const parsed = parsePositiveNumber(cleanTok)
      if (parsed !== null) {
        amount = parsed
        continue
      }
    }
    noteTokens.push(tok)
  }

  if (amount === null) {
    return {
      kind: 'question',
      message: `กรุณาระบุจำนวนเงิน เช่น ${kind === 'income' ? 'รับ 30000 เงินเดือน' : 'จ่าย 120 ข้าว'}`,
    }
  }

  if (!ctx.defaultBook) {
    return { kind: 'error', message: 'ไม่พบสมุดบัญชีที่แก้ไขได้ กรุณาตรวจสอบสิทธิ์สมุดในหน้าเว็บครับ' }
  }

  const rawNote = noteTokens.join(' ').trim() || defaultSwipeNote
  const note = rawNote ? rawNote.slice(0, 200) : null
  const cat = note ? matchCategory(note, kind, ctx.categories) : null

  const payload: TransactionDraftPayload = {
    type: 'transaction',
    book_id: ctx.defaultBook.id,
    book_name: ctx.defaultBook.name,
    kind,
    category_id: cat?.id ?? null,
    category_name: cat?.name ?? null,
    amount,
    occurred_on: dateRes.date,
    note,
  }

  return {
    kind: 'draft',
    payload,
    summaryText: [
      `${kind === 'income' ? '💰 รายรับ' : '💸 รายจ่าย'}: ฿${formatMoney(amount)}`,
      `วันที่: ${dateRes.date} · สมุด: ${ctx.defaultBook.name}`,
      cat ? `หมวด: ${cat.name}` : null,
      note ? `บันทึก: ${note}` : null,
    ].filter(Boolean).join('\n'),
  }
}

/** ฟังก์ชันหลักแปลงข้อความเป็น Command / Draft / Question / Error */
export function parseMessage(rawText: string, ctx: ParseContext): ParseResult {
  const text = normalizeDigits(rawText).trim().replace(/\s+/g, ' ')
  if (!text) {
    return { kind: 'question', message: 'พิมพ์คำสั่ง เช่น "จ่าย 120 ข้าว" หรือ /help' }
  }

  const linkMatch = /^\/link(?:@\w+)?(?:\s+([a-z0-9]{4,16}))?$/i.exec(text)
  if (linkMatch) {
    return { kind: 'command', command: 'link', code: linkMatch[1]?.toUpperCase() }
  }
  if (/^\/help(?:@\w+)?$/i.test(text) || /^ช่วยเหลือ$|^คำสั่ง$/i.test(text)) {
    return { kind: 'command', command: 'help' }
  }
  if (/^\/undo(?:@\w+)?$/i.test(text) || /^ยกเลิกล่าสุด$/i.test(text)) {
    return { kind: 'command', command: 'undo' }
  }
  if (/^\/today(?:@\w+)?$/i.test(text) || /^สรุปวันนี้$/i.test(text)) {
    return { kind: 'command', command: 'today' }
  }
  const bookMatch = /^\/book(?:@\w+)?(?:\s+(.+))?$/i.exec(text)
  if (bookMatch) {
    return { kind: 'command', command: 'book', query: bookMatch[1]?.trim() }
  }

  if (/^(?:จ่ายงวด|จ่ายบิล)(?=$|\s)/i.test(text)) {
    return parseInstallmentCommand(text, ctx)
  }

  if (/^(?:โอที|ot|ทำงานวันหยุด|วันหยุด)(?=$|\s|\d)/i.test(text)) {
    return parseOtCommand(text, ctx)
  }

  return parseTransactionCommand(text, ctx)
}
