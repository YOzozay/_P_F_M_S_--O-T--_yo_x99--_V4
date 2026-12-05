import test from 'node:test'
import assert from 'node:assert/strict'
import { parseAmount, summarize } from './money.ts'
import { monthRange, todayBangkok } from './date.ts'

test('parseAmount', () => {
  assert.equal(parseAmount('1,250.50'), 1250.5)
  for (const bad of ['', '0', '-5', '1.234', 'abc', '1e5', '12345678901']) assert.equal(parseAmount(bad), null, bad)
})
test('summarize ไม่เพี้ยนจาก floating point', () => {
  assert.deepEqual(
    summarize([{ kind: 'income', amount: 0.3 }, { kind: 'expense', amount: 0.1 }, { kind: 'expense', amount: 0.2 }]),
    { income: 0.3, expense: 0.3, balance: 0 })
})
test('monthRange ข้ามปี', () => {
  assert.deepEqual(monthRange('2026-12'), { from: '2026-12-01', to: '2027-01-01' })
  assert.deepEqual(monthRange('2026-02'), { from: '2026-02-01', to: '2026-03-01' })
})
test('todayBangkok ใช้เวลาไทย', () => {
  assert.equal(todayBangkok(new Date('2026-11-30T18:00:00Z')), '2026-12-01')
})
