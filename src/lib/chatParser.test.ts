import test from 'node:test'
import assert from 'node:assert/strict'
import { parseMessage, type ParseContext } from '../../supabase/functions/_shared/chatParser.ts'

function baseContext(overrides: Partial<ParseContext> = {}): ParseContext {
  return {
    today: '2026-12-07',
    defaultBook: { id: 'b1', name: 'ส่วนตัว', role: 'owner' },
    editableBooks: [
      { id: 'b1', name: 'ส่วนตัว', role: 'owner' },
      { id: 'b2', name: 'ทริป', role: 'editor' },
    ],
    categories: [
      { id: 'c-food', name: 'อาหาร', kind: 'expense' },
      { id: 'c-card', name: 'บัตร', kind: 'expense' },
      { id: 'c-salary', name: 'เงินเดือน', kind: 'income' },
    ],
    otSettings: {
      monthly_salary: 18304,
      hours_per_day: 8,
      divisor_days: 30,
      cutoff_day: 20,
      workday_ot_rate: 1.5,
      holiday_work_rate: 1,
      holiday_ot_rate: 3,
      round_minutes: 0,
      ot_meal_threshold_hours: 2,
      meal_normal_per_day: 40,
      meal_ot_per_day: 30,
      fuel_per_day: 55,
    },
    effectiveSalary: 18304,
    existingAllowanceDates: [],
    existingOtMealDates: [],
    workDayDates: [],
    installmentPlans: [
      {
        id: 'p1',
        title: 'ประกันรถ civic',
        months: 10,
        nextDue: { id: 'pay1', seq: 1, due_date: '2026-12-31', amount: 2045.53 },
      },
      {
        id: 'p2',
        title: 'มือถือ',
        months: 12,
        nextDue: null,
      },
    ],
    recurringPlans: [
      {
        id: 'rec1',
        title: 'ค่างวดบ้าน',
        monthly_amount: 15500,
        due_day: 25,
        nextDue: { cycle_month: '2026-12', due_date: '2026-12-25' },
      },
      {
        id: 'rec2',
        title: 'ค่าไฟฟ้า',
        monthly_amount: 1500,
        due_day: 15,
        nextDue: { cycle_month: '2026-12', due_date: '2026-12-15' },
      },
    ],
    ...overrides,
  }
}

test('parseMessage รองรับรายรับ/รายจ่าย ตัวเลขไทย คอมม่า วันที่ เมื่อวาน และ dd/mm', () => {
  const ctx = baseContext()

  const cardSwipe = parseMessage('จ่าย 5,000 บัตร', ctx)
  assert.equal(cardSwipe.kind, 'draft')
  assert.equal(cardSwipe.payload.type, 'transaction')
  assert.equal(cardSwipe.payload.kind, 'expense')
  assert.equal(cardSwipe.payload.amount, 5000)
  assert.equal(cardSwipe.payload.category_id, 'c-card')
  assert.equal(cardSwipe.payload.occurred_on, '2026-12-07')

  const swipeAlt = parseMessage('รูดบัตร 5,000', ctx)
  assert.equal(swipeAlt.kind, 'draft')
  assert.equal(swipeAlt.payload.type, 'transaction')
  assert.equal(swipeAlt.payload.kind, 'expense')
  assert.equal(swipeAlt.payload.amount, 5000)
  assert.equal(swipeAlt.payload.note, 'บัตร')

  const income = parseMessage('รับ 30,000 เงินเดือน', ctx)
  assert.equal(income.kind, 'draft')
  assert.equal(income.payload.type, 'transaction')
  assert.equal(income.payload.kind, 'income')
  assert.equal(income.payload.amount, 30000)
  assert.equal(income.payload.category_id, 'c-salary')

  const yesterday = parseMessage('จ่าย ๑๒๐ ข้าว เมื่อวาน', ctx)
  assert.equal(yesterday.kind, 'draft')
  assert.equal(yesterday.payload.type, 'transaction')
  assert.equal(yesterday.payload.amount, 120)
  assert.equal(yesterday.payload.occurred_on, '2026-12-06')
  assert.equal(yesterday.payload.note, 'ข้าว')

  const slashDate = parseMessage('จ่าย 120 ข้าว 3/12', ctx)
  assert.equal(slashDate.kind, 'draft')
  assert.equal(slashDate.payload.type, 'transaction')
  assert.equal(slashDate.payload.occurred_on, '2026-12-03')
})

test('parseMessage รองรับ OT ชั่วโมง, ช่วงเวลา และแยกกะวันหยุดเกิน 8 ชม.', () => {
  const ctx = baseContext()

  const hoursOt = parseMessage('โอที 2.5 ชม', ctx)
  assert.equal(hoursOt.kind, 'draft')
  assert.equal(hoursOt.payload.type, 'ot_entry')
  assert.equal(hoursOt.payload.items.length, 1)
  assert.equal(hoursOt.payload.items[0].ot_type, 'workday_ot')
  assert.equal(hoursOt.payload.items[0].allowance_amount, 95)
  assert.equal(hoursOt.payload.items[0].ot_meal_amount, 30)
  assert.equal(hoursOt.payload.items[0].total_amount, 411)

  const rangeOt = parseMessage('โอที 18:00-20:30 เมื่อวาน', ctx)
  assert.equal(rangeOt.kind, 'draft')
  assert.equal(rangeOt.payload.type, 'ot_entry')
  assert.equal(rangeOt.payload.items[0].entry_mode, 'time')
  assert.equal(rangeOt.payload.items[0].date, '2026-12-06')
  assert.equal(rangeOt.payload.items[0].hours, 2.5)

  const hol8 = parseMessage('โอที หยุด 8', ctx)
  assert.equal(hol8.kind, 'draft')
  assert.equal(hol8.payload.type, 'ot_entry')
  assert.equal(hol8.payload.items.length, 1)
  assert.equal(hol8.payload.items[0].ot_type, 'holiday_work')
  assert.equal(hol8.payload.items[0].allowance_amount, 95)
  assert.equal(hol8.payload.items[0].ot_meal_amount, 0)
  assert.equal(hol8.payload.items[0].total_amount, 705.13)

  const hol10 = parseMessage('โอที หยุด 10', ctx)
  assert.equal(hol10.kind, 'draft')
  assert.equal(hol10.payload.type, 'ot_entry')
  assert.equal(hol10.payload.items.length, 2)
  assert.equal(hol10.payload.items[0].ot_type, 'holiday_work')
  assert.equal(hol10.payload.items[0].hours, 8)
  assert.equal(hol10.payload.items[0].allowance_amount, 95)
  assert.equal(hol10.payload.items[1].ot_type, 'holiday_ot')
  assert.equal(hol10.payload.items[1].hours, 2)
  assert.equal(hol10.payload.items[1].allowance_amount, 0)
  assert.equal(hol10.payload.items[1].ot_meal_amount, 30)

  const missingSalary = parseMessage('โอที 2 ชม', baseContext({ otSettings: null }))
  assert.equal(missingSalary.kind, 'error')
})

test('parseMessage รองรับ จ่ายงวด คำสั่งบอท และถามกลับเมื่อข้อมูลไม่ครบ', () => {
  const ctx = baseContext()

  const pay = parseMessage('จ่ายงวด civic', ctx)
  assert.equal(pay.kind, 'draft')
  assert.equal(pay.payload.type, 'installment_payment')
  assert.equal(pay.payload.payment_id, 'pay1')
  assert.equal(pay.payload.seq, 1)
  assert.equal(pay.payload.amount, 2045.53)

  const completedPlan = parseMessage('จ่ายงวด มือถือ', ctx)
  assert.equal(completedPlan.kind, 'error')

  const unknownPlan = parseMessage('จ่ายงวด รถไฟ', ctx)
  assert.equal(unknownPlan.kind, 'question')

  const payHouse = parseMessage('จ่ายงวด ค่างวดบ้าน', ctx)
  assert.equal(payHouse.kind, 'draft')
  assert.equal(payHouse.payload.type, 'recurring_payment')
  assert.equal(payHouse.payload.recurring_id, 'rec1')
  assert.equal(payHouse.payload.cycle_month, '2026-12')
  assert.equal(payHouse.payload.amount, 15500)

  const payBillCustom = parseMessage('จ่ายบิล ค่าไฟฟ้า 1620.50', ctx)
  assert.equal(payBillCustom.kind, 'draft')
  assert.equal(payBillCustom.payload.type, 'recurring_payment')
  assert.equal(payBillCustom.payload.recurring_id, 'rec2')
  assert.equal(payBillCustom.payload.amount, 1620.5)

  const missingAmt = parseMessage('จ่าย ข้าว', ctx)
  assert.equal(missingAmt.kind, 'question')

  assert.deepEqual(parseMessage('/link abcd12', ctx), { kind: 'command', command: 'link', code: 'ABCD12' })
  assert.deepEqual(parseMessage('/undo', ctx), { kind: 'command', command: 'undo' })
  assert.deepEqual(parseMessage('ยกเลิกล่าสุด', ctx), { kind: 'command', command: 'undo' })
  assert.deepEqual(parseMessage('/today', ctx), { kind: 'command', command: 'today' })
  assert.deepEqual(parseMessage('/book ทริป', ctx), { kind: 'command', command: 'book', query: 'ทริป' })
})
