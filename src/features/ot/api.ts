import {
  calculatePayrollSummary,
  countTotalWorkedDays,
  cycleDateRange,
  summarizeOt,
  type PayrollSummary,
} from '../../lib/ot'
import { supabase, unwrap } from '../../lib/supabase'
import type { OtEntry, OtSettings, OtType, SalaryHistoryItem, WorkDay } from '../../lib/types'

const SETTINGS_COLS = [
  'user_id',
  'monthly_salary',
  'hours_per_day',
  'divisor_days',
  'cutoff_day',
  'workday_ot_rate',
  'holiday_work_rate',
  'holiday_ot_rate',
  'round_minutes',
  'working_days_per_cycle',
  'ot_meal_threshold_hours',
  'meal_normal_per_day',
  'meal_ot_per_day',
  'fuel_per_day',
  'diligence_allowance',
  'social_security_max_base',
  'social_security_rate',
  'student_loan_fixed',
].join(',')

const ENTRY_COLS =
  'id,entry_mode,start_at,end_at,break_minutes,ot_type,multiplier,hourly_rate,round_minutes,allowance_amount,ot_meal_amount,amount,note'

const SALARY_HISTORY_COLS = 'id,effective_date,monthly_salary,note'
const WORK_DAY_COLS = 'id,work_date,note'

export type OtSettingsInput = Omit<OtSettings, 'user_id'>

export interface OtEntryInput {
  entry_mode: 'hours' | 'time'
  start_at: string
  end_at: string
  break_minutes: number
  ot_type: OtType
  multiplier: number
  hourly_rate: number
  round_minutes: number
  allowance_amount: number
  ot_meal_amount: number
  note: string | null
}

export async function getOtSettings(userId: string): Promise<OtSettings | null> {
  return unwrap(
    await supabase
      .from('ot_settings')
      .select(SETTINGS_COLS)
      .eq('user_id', userId)
      .maybeSingle(),
  )
}

export async function saveOtSettings(userId: string, input: OtSettingsInput): Promise<OtSettings> {
  return unwrap(
    await supabase
      .from('ot_settings')
      .upsert({ user_id: userId, ...input }, { onConflict: 'user_id' })
      .select(SETTINGS_COLS)
      .single(),
  )
}

export async function listSalaryHistory(userId: string): Promise<SalaryHistoryItem[]> {
  return unwrap(
    await supabase
      .from('salary_history')
      .select(SALARY_HISTORY_COLS)
      .eq('user_id', userId)
      .order('effective_date', { ascending: false }),
  ) as SalaryHistoryItem[]
}

export async function saveSalaryHistory(
  userId: string,
  input: { effective_date: string; monthly_salary: number; note: string | null },
): Promise<SalaryHistoryItem> {
  return unwrap(
    await supabase
      .from('salary_history')
      .upsert({ user_id: userId, ...input }, { onConflict: 'user_id,effective_date' })
      .select(SALARY_HISTORY_COLS)
      .single(),
  )
}

export async function deleteSalaryHistory(id: string): Promise<void> {
  unwrap(await supabase.from('salary_history').delete().eq('id', id).select('id').single())
}

export interface CyclePayrollSnapshot {
  settings: OtSettings | null
  cycle: string
  range: { from: string; to: string } | null
  entries: OtEntry[]
  otSummary: ReturnType<typeof summarizeOt> | null
  workedDays: number
  payroll: PayrollSummary | null
}

/** โหลดการตั้งค่าเงินเดือน + OT + วันทำงาน และสรุปรายได้สุทธิของรอบที่ระบุ (ใช้ร่วมกันใน Dashboard & Ledger) */
export async function loadCyclePayrollSnapshot(
  userId: string,
  cycleMonth: string,
): Promise<CyclePayrollSnapshot> {
  const [settings, salaryHistory] = await Promise.all([
    getOtSettings(userId),
    listSalaryHistory(userId),
  ])
  if (!settings) {
    return {
      settings: null,
      cycle: cycleMonth,
      range: null,
      entries: [],
      otSummary: null,
      workedDays: 0,
      payroll: null,
    }
  }

  const range = cycleDateRange(cycleMonth, settings.cutoff_day)
  const [entries, workDays] = await Promise.all([
    listOtEntries(userId, range),
    listWorkDays(userId, { from: range.from, to: range.to }),
  ])
  return {
    settings,
    cycle: cycleMonth,
    range: { from: range.from, to: range.to },
    entries,
    otSummary: summarizeOt(entries),
    workedDays: countTotalWorkedDays(entries, workDays),
    payroll: calculatePayrollSummary({
      settings,
      entries,
      cycleEndDate: range.to,
      salaryHistory,
      workDays,
      daysMode: 'logged',
    }),
  }
}

export interface AnnualPayrollData extends CyclePayrollSnapshot {
  salaryHistory: SalaryHistoryItem[]
  yearEntries: OtEntry[]
  yearWorkDays: WorkDay[]
  earliestOtStartAt: string | null
  earliestWorkDate: string | null
}

async function getEarliestOtStartAt(userId: string): Promise<string | null> {
  const row = unwrap(
    await supabase
      .from('ot_entries')
      .select('start_at')
      .eq('user_id', userId)
      .order('start_at', { ascending: true })
      .limit(1)
      .maybeSingle(),
  ) as { start_at: string } | null
  return row?.start_at ?? null
}

async function getEarliestWorkDate(userId: string): Promise<string | null> {
  const row = unwrap(
    await supabase
      .from('work_days')
      .select('work_date')
      .eq('user_id', userId)
      .order('work_date', { ascending: true })
      .limit(1)
      .maybeSingle(),
  ) as { work_date: string } | null
  return row?.work_date ?? null
}

/** โหลดข้อมูล OT + วันทำงานตามช่วงเดือนในรอบเดียว แล้วแยกสรุปรอบเดือนที่เลือกในหน่วยความจำ */
export async function loadRangePayrollData(
  userId: string,
  fromMonth: string,
  toMonth: string,
  selectedCycleMonth: string,
): Promise<AnnualPayrollData> {
  const [settings, salaryHistory, earliestOtStartAt, earliestWorkDate] = await Promise.all([
    getOtSettings(userId),
    listSalaryHistory(userId),
    getEarliestOtStartAt(userId),
    getEarliestWorkDate(userId),
  ])
  if (!settings) {
    return {
      settings: null,
      cycle: selectedCycleMonth,
      range: null,
      entries: [],
      otSummary: null,
      workedDays: 0,
      payroll: null,
      salaryHistory,
      yearEntries: [],
      yearWorkDays: [],
      earliestOtStartAt,
      earliestWorkDate,
    }
  }

  const startRange = cycleDateRange(fromMonth, settings.cutoff_day)
  const endRange = cycleDateRange(toMonth, settings.cutoff_day)
  const [yearEntries, yearWorkDays] = await Promise.all([
    listOtEntries(userId, { fromAt: startRange.fromAt, toAt: endRange.toAt }),
    listWorkDays(userId, { from: startRange.from, to: endRange.to }),
  ])

  const selectedRange = cycleDateRange(selectedCycleMonth, settings.cutoff_day)
  const fromMs = Date.parse(selectedRange.fromAt)
  const toMs = Date.parse(selectedRange.toAt)
  const entries = yearEntries.filter((e) => {
    const ms = Date.parse(e.start_at)
    return ms >= fromMs && ms < toMs
  })
  const workDays = yearWorkDays.filter(
    (w) => w.work_date >= selectedRange.from && w.work_date <= selectedRange.to,
  )

  return {
    settings,
    cycle: selectedCycleMonth,
    range: { from: selectedRange.from, to: selectedRange.to },
    entries,
    otSummary: summarizeOt(entries),
    workedDays: countTotalWorkedDays(entries, workDays),
    payroll: calculatePayrollSummary({
      settings,
      entries,
      cycleEndDate: selectedRange.to,
      salaryHistory,
      workDays,
      daysMode: 'logged',
    }),
    salaryHistory,
    yearEntries,
    yearWorkDays,
    earliestOtStartAt,
    earliestWorkDate,
  }
}

export async function listOtEntries(
  userId: string,
  range?: { fromAt: string; toAt: string },
): Promise<OtEntry[]> {
  const all: OtEntry[] = []
  for (;;) {
    let query = supabase
      .from('ot_entries')
      .select(ENTRY_COLS)
      .eq('user_id', userId)
      .order('start_at', { ascending: false })
      .order('id')
      .range(all.length, all.length + 499)

    if (range) {
      query = query.gte('start_at', range.fromAt).lt('start_at', range.toAt)
    }
    const page = unwrap(await query) as OtEntry[]
    all.push(...page)
    if (page.length === 0) return all
  }
}

/** มี id = แก้ไข, ไม่มี = เพิ่มใหม่ */
export async function saveOtEntry(input: OtEntryInput, id?: string): Promise<void> {
  const query = id
    ? supabase.from('ot_entries').update(input).eq('id', id)
    : supabase.from('ot_entries').insert(input)
  unwrap(await query.select('id').single())
}

/** บันทึกหลายรายการพร้อมกันในคำสั่งเดียว (ใช้กับตัวช่วยแยกกะวันหยุด 8 ชม.) */
export async function insertOtEntries(inputs: OtEntryInput[]): Promise<void> {
  unwrap(await supabase.from('ot_entries').insert(inputs).select('id'))
}

export async function deleteOtEntry(id: string): Promise<void> {
  unwrap(await supabase.from('ot_entries').delete().eq('id', id).select('id').single())
}

export async function listWorkDays(
  userId: string,
  range?: { from: string; to: string },
): Promise<WorkDay[]> {
  let query = supabase
    .from('work_days')
    .select(WORK_DAY_COLS)
    .eq('user_id', userId)
    .order('work_date', { ascending: false })

  if (range) {
    query = query.gte('work_date', range.from).lte('work_date', range.to)
  }
  return unwrap(await query) as WorkDay[]
}

export async function logWorkDay(userId: string, workDate: string, note: string | null = null): Promise<WorkDay> {
  return unwrap(
    await supabase
      .from('work_days')
      .upsert({ user_id: userId, work_date: workDate, note }, { onConflict: 'user_id,work_date' })
      .select(WORK_DAY_COLS)
      .single(),
  )
}

export async function deleteWorkDay(id: string): Promise<void> {
  unwrap(await supabase.from('work_days').delete().eq('id', id).select('id').single())
}
