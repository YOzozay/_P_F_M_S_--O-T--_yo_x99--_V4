export type Kind = 'income' | 'expense'

export interface Category {
  id: string
  name: string
  kind: Kind
}

export interface Transaction {
  id: string
  kind: Kind
  category_id: string | null
  amount: number
  occurred_on: string // YYYY-MM-DD
  note: string | null
  created_by?: string | null
  creator_name?: string | null
}

export type OtType = 'workday_ot' | 'holiday_work' | 'holiday_ot'
export type OtEntryMode = 'hours' | 'time'

export interface OtSettings {
  user_id: string
  monthly_salary: number
  hours_per_day: number
  divisor_days: number
  cutoff_day: number
  workday_ot_rate: number
  holiday_work_rate: number
  holiday_ot_rate: number
  round_minutes: number
  working_days_per_cycle: number
  ot_meal_threshold_hours: number
  meal_normal_per_day: number
  meal_ot_per_day: number
  fuel_per_day: number
  diligence_allowance: number
  social_security_max_base: number
  social_security_rate: number
  student_loan_fixed: number
}

export interface SalaryHistoryItem {
  id: string
  effective_date: string // YYYY-MM-DD
  monthly_salary: number
  note: string | null
}

export interface OtEntry {
  id: string
  entry_mode: OtEntryMode
  start_at: string
  end_at: string
  break_minutes: number
  ot_type: OtType
  multiplier: number
  hourly_rate: number
  round_minutes: number
  allowance_amount: number
  ot_meal_amount: number
  amount: number
  note: string | null
}

export interface WorkDay {
  id: string
  work_date: string // YYYY-MM-DD
  note: string | null
}

export type BookRole = 'owner' | 'editor' | 'viewer'

export interface BookOption {
  id: string
  name: string
  role: BookRole
  owner_id?: string
}

export interface BookMember {
  book_id: string
  user_id: string
  role: BookRole
  display_name: string | null
  avatar_url: string | null
}

export interface BookInvite {
  id: string
  book_id: string
  email: string
  role: Exclude<BookRole, 'owner'>
  expires_at: string
}

export interface PaymentChannel {
  id: string
  user_id: string
  name: string
}

export interface InstallmentPlan {
  id: string
  user_id: string
  title: string
  total_amount: number
  months: number
  first_due: string // YYYY-MM-DD
  initial_paid_months?: number
  is_variable?: boolean
  principal_remaining?: number | null
  mrr_rate?: number | null
  rate_formula?: string | null
  payment_channel?: string | null
  exclude_from_batch_pay?: boolean
}

export interface InstallmentPayment {
  id: string
  plan_id: string
  seq: number
  due_date: string // YYYY-MM-DD
  amount: number
  transaction_id: string | null
  paid_on?: string | null // YYYY-MM-DD เมื่อบันทึกจ่ายย้อนหลัง (ไม่ได้ลงรายจ่ายในสมุด)
}

export interface RecurringObligation {
  id: string
  user_id: string
  title: string
  monthly_amount: number
  due_day: number // 1..31
  start_month: string // YYYY-MM
  principal_remaining: number | null
  mrr_rate: number | null
  rate_formula: string | null
  payment_channel?: string | null
  exclude_from_batch_pay?: boolean
  is_active: boolean
}

export interface RecurringSettlement {
  id: string
  recurring_id: string
  cycle_month: string // YYYY-MM
  amount: number
  transaction_id: string | null
  paid_on?: string | null // YYYY-MM-DD
}
