import test from 'node:test'
import assert from 'node:assert/strict'
import {
  constantTimeEqual,
  handleTelegramRequest,
  type BotStore,
  type ChatBotLogRow,
  type ChatDraftRow,
  type ChatLinkRow,
  type TelegramUpdate,
} from '../../supabase/functions/telegram-webhook/handler.ts'
import type { ChatDraftPayload, OtItemDraft } from '../../supabase/functions/_shared/chatParser.ts'

function makeMockStore(fixedNowIso = '2026-12-07T05:00:00.000Z') {
  let nowMs = Date.parse(fixedNowIso)
  let seq = 1
  const nextUuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

  const state = {
    links: [] as ChatLinkRow[],
    codes: [] as { code: string; user_id: string; expires_at: string; used_at: string | null }[],
    events: new Set<string>(),
    drafts: [] as ChatDraftRow[],
    transactions: [] as { id: string; user_id: string; book_id: string; amount: number; note: string | null }[],
    otEntries: [] as { id: string; user_id: string; hours: number }[],
    paidPayments: new Map<string, string>(),
    paidRecurring: new Map<string, string>(),
    botLogs: [] as ChatBotLogRow[],
    messages: [] as { chatId: string; text: string; hasKeyboard: boolean }[],
    callbacks: [] as string[],
  }

  const store: BotStore = {
    now: () => new Date(nowMs),
    async findChatLink(providerUserId) {
      return state.links.find((l) => l.provider_user_id === providerUserId) ?? null
    },
    async consumeLinkCode(code, nowIso) {
      const row = state.codes.find((c) => c.code === code && c.used_at === null && c.expires_at > nowIso)
      if (!row) return null
      row.used_at = nowIso
      return { user_id: row.user_id }
    },
    async upsertChatLink(userId, providerUserId, defaultBookId) {
      const idx = state.links.findIndex((l) => l.user_id === userId)
      const row: ChatLinkRow = {
        user_id: userId,
        provider: 'telegram',
        provider_user_id: providerUserId,
        default_book_id: defaultBookId,
      }
      if (idx >= 0) state.links[idx] = row
      else state.links.push(row)
    },
    async updateDefaultBook(userId, bookId) {
      const row = state.links.find((l) => l.user_id === userId)
      if (row) row.default_book_id = bookId
    },
    async recordEventOnce(eventId) {
      if (state.events.has(eventId)) return false
      state.events.add(eventId)
      return true
    },
    async listEditableBooks(userId) {
      if (userId === 'user-a') return [{ id: 'book-a', name: 'ส่วนตัว A', role: 'owner' }]
      if (userId === 'user-b') return [{ id: 'book-b', name: 'ส่วนตัว B', role: 'owner' }]
      return []
    },
    async listCategories() {
      return [{ id: 'cat-card', name: 'บัตร', kind: 'expense' }]
    },
    async getOtSettings() {
      return null
    },
    async getEffectiveSalary(_u, fallback) {
      return fallback
    },
    async getTodayAndCycleOtDates() {
      return { allowanceDates: [], otMealDates: [], workDayDates: [] }
    },
    async listInstallmentsForParser() {
      return []
    },
    async listRecurringForParser() {
      return [
        {
          id: 'rec-a',
          title: 'ค่างวดบ้าน',
          monthly_amount: 15500,
          due_day: 25,
          nextDue: { cycle_month: '2026-12', due_date: '2026-12-25' },
        },
      ]
    },
    async createDraft(userId, payload: ChatDraftPayload, expiresAtIso: string) {
      const id = nextUuid(seq++)
      state.drafts.push({ id, user_id: userId, payload, expires_at: expiresAtIso })
      return id
    },
    async getDraft(draftId) {
      return state.drafts.find((d) => d.id === draftId) ?? null
    },
    async consumeDraft(draftId, userId) {
      const idx = state.drafts.findIndex((d) => d.id === draftId && d.user_id === userId)
      if (idx < 0) return null
      const [row] = state.drafts.splice(idx, 1)
      return row
    },
    async deleteDraft(draftId, userId) {
      const idx = state.drafts.findIndex((d) => d.id === draftId && d.user_id === userId)
      if (idx >= 0) state.drafts.splice(idx, 1)
    },
    async insertTransaction(userId, input) {
      const id = nextUuid(seq++)
      state.transactions.push({ id, user_id: userId, book_id: input.book_id, amount: input.amount, note: input.note })
      return id
    },
    async insertOtEntries(userId, items: OtItemDraft[]) {
      return items.map((it) => {
        const id = nextUuid(seq++)
        state.otEntries.push({ id, user_id: userId, hours: it.hours })
        return id
      })
    },
    async payInstallmentForUser(_userId, input) {
      if (state.paidPayments.has(input.payment_id)) return 'already_paid'
      const txId = nextUuid(seq++)
      state.paidPayments.set(input.payment_id, txId)
      return { txId, summary: 'จ่ายงวด' }
    },
    async payRecurringForUser(userId, input) {
      const key = `${input.recurring_id}:${input.cycle_month}`
      if (state.paidRecurring.has(key)) return 'already_paid'
      const id = nextUuid(seq++)
      state.transactions.push({
        id,
        user_id: userId,
        book_id: input.book_id,
        amount: input.amount,
        note: `${key}`,
      })
      state.paidRecurring.set(key, id)
      return { txId: id, summary: `บิล ${input.cycle_month}` }
    },
    async createBotLog(userId, kind, targetIds, summary) {
      state.botLogs.push({
        id: nextUuid(seq++),
        user_id: userId,
        kind,
        target_ids: targetIds,
        summary,
        created_at: new Date(nowMs).toISOString(),
      })
    },
    async getLatestBotLogWithin24h(userId, sinceIso) {
      return (
        [...state.botLogs]
          .reverse()
          .find((l) => l.user_id === userId && l.created_at >= sinceIso) ?? null
      )
    },
    async undoBotLog(userId, log) {
      let deleted = 0
      if (log.kind === 'transaction' || log.kind === 'installment_payment') {
        const before = state.transactions.length
        state.transactions = state.transactions.filter(
          (t) => !(t.user_id === userId && log.target_ids.includes(t.id)),
        )
        deleted = before - state.transactions.length
      }
      state.botLogs = state.botLogs.filter((l) => l.id !== log.id)
      return deleted > 0
    },
    async getTodaySummary() {
      return { income: 0, expense: 0, otHours: 0, otAmount: 0 }
    },
    async sendMessage(chatId, text, opts) {
      state.messages.push({ chatId, text, hasKeyboard: Boolean(opts?.inlineKeyboard) })
    },
    async answerCallback(id) {
      state.callbacks.push(id)
    },
  }

  return {
    state,
    store,
    advanceMinutes(min: number) {
      nowMs += min * 60_000
    },
  }
}

function webhookReq(update: TelegramUpdate, secret = 'top-secret') {
  return new Request('https://example.supabase.co/functions/v1/telegram-webhook', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(secret ? { 'x-telegram-bot-api-secret-token': secret } : {}),
    },
    body: JSON.stringify(update),
  })
}

test('constantTimeEqual ตรวจความยาวต่างกันและค่าตรงกันอย่างถูกต้อง', () => {
  assert.equal(constantTimeEqual('abc', 'abc'), true)
  assert.equal(constantTimeEqual('abc', 'abd'), false)
  assert.equal(constantTimeEqual('abc', 'abcd'), false)
  assert.equal(constantTimeEqual(null, 'abc'), false)
})

test('Telegram webhook: wrong secret -> 401 and no writes; unlinked chat -> silent and no writes', async () => {
  const { state, store } = makeMockStore()

  // Wrong secret -> 401
  const badRes = await handleTelegramRequest(
    webhookReq({ update_id: 1, message: { message_id: 1, chat: { id: 999 }, text: 'จ่าย 100 ข้าว' } }, 'wrong'),
    'top-secret',
    store,
  )
  assert.equal(badRes.status, 401)
  assert.equal(state.events.size, 0)
  assert.equal(state.messages.length, 0)

  // Unlinked chat -> 200 silent, no writes, no replies
  const unlinkedRes = await handleTelegramRequest(
    webhookReq({ update_id: 2, message: { message_id: 2, chat: { id: 999 }, text: 'จ่าย 100 ข้าว' } }),
    'top-secret',
    store,
  )
  assert.equal(unlinkedRes.status, 200)
  assert.equal(state.events.size, 0)
  assert.equal(state.drafts.length, 0)
  assert.equal(state.messages.length, 0)
})

test('Telegram webhook: /link, duplicate update_id, expired draft, cross-user confirm, and /undo 24h', async () => {
  const { state, store, advanceMinutes } = makeMockStore()

  state.codes.push({
    code: '123456',
    user_id: 'user-a',
    expires_at: '2026-12-07T05:10:00.000Z',
    used_at: null,
  })
  state.links.push({
    user_id: 'user-b',
    provider: 'telegram',
    provider_user_id: '2002',
    default_book_id: 'book-b',
  })

  // 1. User A links with /link 123456
  await handleTelegramRequest(
    webhookReq({ update_id: 10, message: { message_id: 1, chat: { id: 1001 }, text: '/link 123456' } }),
    'top-secret',
    store,
  )
  assert.equal(state.links.some((l) => l.user_id === 'user-a' && l.provider_user_id === '1001'), true)

  // 2. Duplicate update_id ignored (saved once)
  await handleTelegramRequest(
    webhookReq({ update_id: 11, message: { message_id: 2, chat: { id: 1001 }, text: 'จ่าย 5000 บัตร' } }),
    'top-secret',
    store,
  )
  await handleTelegramRequest(
    webhookReq({ update_id: 11, message: { message_id: 2, chat: { id: 1001 }, text: 'จ่าย 5000 บัตร' } }),
    'top-secret',
    store,
  )
  assert.equal(state.drafts.length, 1)
  assert.equal(state.transactions.length, 0) // ยังไม่บันทึกก่อนกดยืนยัน!
  const draftId = state.drafts[0].id

  // 3. Cross-user confirm: User B tries to confirm User A's draft -> rejected, no writes
  await handleTelegramRequest(
    webhookReq({
      update_id: 12,
      callback_query: { id: 'cb-b', message: { message_id: 2, chat: { id: 2002 } }, data: `confirm:${draftId}` },
    }),
    'top-secret',
    store,
  )
  assert.equal(state.drafts.length, 1)
  assert.equal(state.transactions.length, 0)

  // 4. User A confirms valid draft -> saved + logged
  await handleTelegramRequest(
    webhookReq({
      update_id: 13,
      callback_query: { id: 'cb-a', message: { message_id: 2, chat: { id: 1001 } }, data: `confirm:${draftId}` },
    }),
    'top-secret',
    store,
  )
  assert.equal(state.drafts.length, 0)
  assert.equal(state.transactions.length, 1)
  assert.equal(state.transactions[0].amount, 5000)

  // 5. Expired draft rejected
  await handleTelegramRequest(
    webhookReq({ update_id: 14, message: { message_id: 3, chat: { id: 1001 }, text: 'จ่าย 99 น้ำ' } }),
    'top-secret',
    store,
  )
  const expDraftId = state.drafts[0].id
  advanceMinutes(11)
  await handleTelegramRequest(
    webhookReq({
      update_id: 15,
      callback_query: { id: 'cb-exp', message: { message_id: 3, chat: { id: 1001 } }, data: `confirm:${expDraftId}` },
    }),
    'top-secret',
    store,
  )
  assert.equal(state.transactions.length, 1) // 99 must not be written!

  // Web-created transaction (not in botLogs) must never be deleted by /undo
  state.transactions.push({ id: 'web-tx-1', user_id: 'user-a', book_id: 'book-a', amount: 777, note: 'web' })

  // 6. /undo deletes ONLY the bot's own last row within 24h
  await handleTelegramRequest(
    webhookReq({ update_id: 16, message: { message_id: 4, chat: { id: 1001 }, text: '/undo' } }),
    'top-secret',
    store,
  )
  assert.equal(state.transactions.length, 1)
  assert.equal(state.transactions[0].id, 'web-tx-1')

  // Bot row older than 24h must not be deleted
  state.botLogs.push({
    id: 'old-log',
    user_id: 'user-a',
    kind: 'transaction',
    target_ids: ['web-tx-1'],
    summary: 'too old',
    created_at: '2026-12-05T00:00:00.000Z',
  })
  await handleTelegramRequest(
    webhookReq({ update_id: 17, message: { message_id: 5, chat: { id: 1001 }, text: '/undo' } }),
    'top-secret',
    store,
  )
  assert.equal(state.transactions.length, 1)

  // 7. Recurring monthly bill with custom amount -> confirm -> /undo within 24h
  await handleTelegramRequest(
    webhookReq({ update_id: 18, message: { message_id: 6, chat: { id: 1001 }, text: 'จ่ายบิล ค่างวดบ้าน 15800' } }),
    'top-secret',
    store,
  )
  assert.equal(state.drafts.length, 1)
  const recDraftId = state.drafts[0].id
  await handleTelegramRequest(
    webhookReq({
      update_id: 19,
      callback_query: { id: 'cb-rec', message: { message_id: 6, chat: { id: 1001 } }, data: `confirm:${recDraftId}` },
    }),
    'top-secret',
    store,
  )
  assert.equal(state.transactions.length, 2)
  assert.equal(state.transactions[1].amount, 15800)

  await handleTelegramRequest(
    webhookReq({ update_id: 20, message: { message_id: 7, chat: { id: 1001 }, text: '/undo' } }),
    'top-secret',
    store,
  )
  assert.equal(state.transactions.length, 1)
  assert.equal(state.transactions[0].id, 'web-tx-1')
})
