import test from 'node:test'
import assert from 'node:assert/strict'
import {
  canEditBook,
  extractInviteIdFromPath,
  formatInviteError,
  normalizeInviteEmail,
} from './sharing.ts'

test('extractInviteIdFromPath แยก UUID จาก /invite/:id และกัน path อื่น', () => {
  assert.equal(
    extractInviteIdFromPath('/invite/123e4567-e89b-12d3-a456-426614174000'),
    '123e4567-e89b-12d3-a456-426614174000',
  )
  assert.equal(
    extractInviteIdFromPath('/invite/123E4567-E89B-12D3-A456-426614174000/'),
    '123e4567-e89b-12d3-a456-426614174000',
  )
  assert.equal(extractInviteIdFromPath('/'), null)
  assert.equal(extractInviteIdFromPath('/invite/not-a-uuid'), null)
  assert.equal(extractInviteIdFromPath('/invite/123e4567-e89b-12d3-a456-426614174000/extra'), null)
})

test('normalizeInviteEmail ทำตัวพิมพ์เล็กและตรวจรูปแบบอีเมล', () => {
  assert.equal(normalizeInviteEmail('  Friend.User@Gmail.COM  '), 'friend.user@gmail.com')
  assert.equal(normalizeInviteEmail(''), null)
  assert.equal(normalizeInviteEmail('invalid-email'), null)
  assert.equal(normalizeInviteEmail('bad email@gmail.com'), null)
})

test('canEditBook อนุญาตเฉพาะ owner และ editor', () => {
  assert.equal(canEditBook('owner'), true)
  assert.equal(canEditBook('editor'), true)
  assert.equal(canEditBook('viewer'), false)
  assert.equal(canEditBook(null), false)
  assert.equal(canEditBook(undefined), false)
})

test('formatInviteError แปลงข้อความ error จาก Postgres เป็นภาษาไทยที่เข้าใจง่าย', () => {
  const expired = formatInviteError('invite not found or expired', 'me@gmail.com')
  assert.ok(expired.includes('หมดอายุ'))
  assert.ok(expired.includes('me@gmail.com'))

  const dup = formatInviteError('duplicate key value violates unique constraint')
  assert.ok(dup.includes('คำเชิญค้างอยู่'))
})
