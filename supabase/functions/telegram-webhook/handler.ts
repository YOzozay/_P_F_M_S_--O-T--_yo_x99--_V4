import {
  parseMessage,
  type ChatDraftPayload,
  type OtItemDraft,
  type ParseContext,
  type ParserBook,
  type ParserCategory,
  type ParserInstallmentPlan,
  type ParserOtSettings,
  type ParserRecurringPlan,
} from '../_shared/chatParser.ts'

export interface TelegramButton {
  text: string
  callback_data: string
}

export interface TelegramReplyOptions {
  inlineKeyboard?: TelegramButton[][]
}

export interface TelegramUpdate {
  update_id: number
  message?: {
    message_id: number
    chat?: { id: number | string; type?: string }
    from?: { id: number | string }
    text?: string
  }
  callback_query?: {
    id: string
    from?: { id: number | string }
    message?: { message_id: number; chat?: { id: number | string; type?: string } }
    data?: string
  }
}

export interface ChatLinkRow {
  user_id: string
  provider: 'telegram' | 'line'
  provider_user_id: string
  default_book_id: string | null
}

export interface ChatDraftRow {
  id: string
  user_id: string
  payload: ChatDraftPayload
  expires_at: string
}

export interface ChatBotLogRow {
  id: string
  user_id: string
  kind: 'transaction' | 'ot_entry' | 'ot_split' | 'installment_payment'
  target_ids: string[]
  summary: string
  created_at: string
}

export interface BotStore {
  now: () => Date
  findChatLink: (providerUserId: string) => Promise<ChatLinkRow | null>
  consumeLinkCode: (code: string, nowIso: string) => Promise<{ user_id: string } | null>
  upsertChatLink: (userId: string, providerUserId: string, defaultBookId: string | null) => Promise<void>
  updateDefaultBook: (userId: string, bookId: string) => Promise<void>
  recordEventOnce: (eventId: string, userId: string | null) => Promise<boolean>

  listEditableBooks: (userId: string) => Promise<ParserBook[]>
  listCategories: (bookId: string) => Promise<ParserCategory[]>
  getOtSettings: (userId: string) => Promise<ParserOtSettings | null>
  getEffectiveSalary: (userId: string, fallback: number, asOfDate: string) => Promise<number>
  getTodayAndCycleOtDates: (
    userId: string,
    todayYmd: string,
  ) => Promise<{ allowanceDates: string[]; otMealDates: string[]; workDayDates: string[] }>
  listInstallmentsForParser: (userId: string) => Promise<ParserInstallmentPlan[]>
  listRecurringForParser?: (userId: string) => Promise<ParserRecurringPlan[]>

  createDraft: (userId: string, payload: ChatDraftPayload, expiresAtIso: string) => Promise<string>
  getDraft: (draftId: string) => Promise<ChatDraftRow | null>
  consumeDraft: (draftId: string, userId: string) => Promise<ChatDraftRow | null>
  deleteDraft: (draftId: string, userId: string) => Promise<void>

  insertTransaction: (userId: string, input: {
    book_id: string
    kind: 'income' | 'expense'
    category_id: string | null
    amount: number
    occurred_on: string
    note: string | null
  }) => Promise<string>
  insertOtEntries: (userId: string, items: OtItemDraft[]) => Promise<string[]>
  payInstallmentForUser: (userId: string, input: {
    payment_id: string
    book_id: string
    paid_on: string
  }) => Promise<{ txId: string; summary: string } | 'already_paid' | 'not_found'>
  payRecurringForUser?: (userId: string, input: {
    recurring_id: string
    cycle_month: string
    amount: number
    book_id: string
    paid_on: string
  }) => Promise<{ txId: string; summary: string } | 'already_paid' | 'not_found'>

  createBotLog: (userId: string, kind: ChatBotLogRow['kind'], targetIds: string[], summary: string) => Promise<void>
  getLatestBotLogWithin24h: (userId: string, sinceIso: string) => Promise<ChatBotLogRow | null>
  undoBotLog: (userId: string, log: ChatBotLogRow) => Promise<boolean>
  getTodaySummary: (userId: string, bookId: string | null, todayYmd: string) => Promise<{
    income: number
    expense: number
    otHours: number
    otAmount: number
  }>

  sendMessage: (chatId: string, text: string, opts?: TelegramReplyOptions) => Promise<void>
  answerCallback: (callbackQueryId: string, text?: string) => Promise<void>
}

export function constantTimeEqual(a: string | null, b: string | null): boolean {
  if (!a || !b) return false
  const enc = new TextEncoder()
  const ba = enc.encode(a)
  const bb = enc.encode(b)
  const len = Math.max(ba.length, bb.length)
  let diff = ba.length ^ bb.length
  for (let i = 0; i < len; i++) {
    diff |= (ba[i] ?? 0) ^ (bb[i] ?? 0)
  }
  return diff === 0
}

export function todayBangkokYmd(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

function helpMessage(): string {
  return [
    'คำสั่งที่ใช้ได้:',
    '• จ่าย 120 ข้าว / รูดบัตร 5000',
    '• จ่าย 120 ข้าว เมื่อวาน / จ่าย 120 ข้าว 3/12',
    '• รับ 30000 เงินเดือน',
    '• โอที 2 ชม / โอที 18:00-20:30',
    '• โอที หยุด 8 / โอที หยุด 10 (แยก 8+2 ชม. อัตโนมัติ)',
    '• จ่ายงวด <ชื่อแผน> / จ่ายบิล <ชื่อบิล> [ยอด]',
    '• /today (สรุปวันนี้) · /book (เลือกสมุด) · /undo (ยกเลิกล่าสุดภายใน 24 ชม.)',
  ].join('\n')
}

async function resolveTargetBook(store: BotStore, userId: string, preferredBookId: string | null): Promise<{
  defaultBook: ParserBook | null
  editableBooks: ParserBook[]
}> {
  const editableBooks = await store.listEditableBooks(userId)
  const matched = preferredBookId ? editableBooks.find((b) => b.id === preferredBookId) : null
  return { defaultBook: matched ?? editableBooks[0] ?? null, editableBooks }
}

export async function handleTelegramRequest(
  req: Request,
  webhookSecret: string | undefined,
  store: BotStore,
): Promise<Response> {
  if (req.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405 })
  }
  if (!webhookSecret) {
    return new Response('Webhook secret not configured', { status: 500 })
  }

  const provided = req.headers.get('x-telegram-bot-api-secret-token')
  if (!constantTimeEqual(provided, webhookSecret)) {
    return new Response('Unauthorized', { status: 401 })
  }

  let update: TelegramUpdate
  try {
    update = (await req.json()) as TelegramUpdate
  } catch {
    return new Response('Bad Request', { status: 400 })
  }

  if (typeof update?.update_id !== 'number') {
    return Response.json({ ok: true })
  }

  const now = store.now()
  const nowIso = now.toISOString()
  const today = todayBangkokYmd(now)

  // Callback button flow (confirm:<uuid>, cancel:<uuid>, book:<uuid>)
  if (update.callback_query) {
    const cb = update.callback_query
    const chatId = cb.message?.chat?.id ?? cb.from?.id
    if (chatId == null) return Response.json({ ok: true })
    const providerChatId = String(chatId)
    const link = await store.findChatLink(providerChatId)
    if (!link) {
      // Unlinked chat: ignore silently without writes or feedback
      return Response.json({ ok: true })
    }

    const fresh = await store.recordEventOnce(String(update.update_id), link.user_id)
    if (!fresh) return Response.json({ ok: true, duplicate: true })

    await store.answerCallback(cb.id)
    const m = /^(confirm|cancel|book):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(
      cb.data ?? '',
    )
    if (!m) return Response.json({ ok: true })

    const action = m[1].toLowerCase()
    const targetId = m[2].toLowerCase()

    if (action === 'book') {
      const editableBooks = await store.listEditableBooks(link.user_id)
      const picked = editableBooks.find((b) => b.id === targetId)
      if (!picked) {
        await store.sendMessage(providerChatId, 'ไม่พบสมุดบัญชีที่คุณมีสิทธิ์บันทึกครับ')
        return Response.json({ ok: true })
      }
      await store.updateDefaultBook(link.user_id, picked.id)
      await store.sendMessage(providerChatId, `ตั้งสมุดเริ่มต้นเป็น "${picked.name}" แล้ว ✅`)
      return Response.json({ ok: true })
    }

    const draft = await store.getDraft(targetId)
    if (!draft) {
      await store.sendMessage(providerChatId, 'ไม่พบรายการรอยืนยัน หรือรายการนี้ถูกดำเนินการไปแล้วครับ')
      return Response.json({ ok: true })
    }
    if (draft.user_id !== link.user_id) {
      // Security: never allow confirming/cancelling another user's draft
      return Response.json({ ok: true })
    }
    if (Date.parse(draft.expires_at) <= now.getTime()) {
      await store.deleteDraft(draft.id, link.user_id)
      await store.sendMessage(providerChatId, 'รายการรอยืนยันหมดอายุแล้ว (เกิน 10 นาที) กรุณาส่งข้อความใหม่อีกครั้ง')
      return Response.json({ ok: true })
    }

    if (action === 'cancel') {
      await store.deleteDraft(draft.id, link.user_id)
      await store.sendMessage(providerChatId, 'ยกเลิกรายการแล้ว ❌')
      return Response.json({ ok: true })
    }

    // Confirm action: atomically consume draft so concurrent presses cannot double-save
    const consumed = await store.consumeDraft(draft.id, link.user_id)
    if (!consumed) {
      await store.sendMessage(providerChatId, 'รายการนี้ถูกดำเนินการไปแล้วครับ')
      return Response.json({ ok: true })
    }

    const payload = consumed.payload
    if (payload.type === 'transaction') {
      const editable = await store.listEditableBooks(link.user_id)
      if (!editable.some((b) => b.id === payload.book_id)) {
        await store.sendMessage(providerChatId, 'คุณไม่มีสิทธิ์เขียนลงสมุดบัญชีนี้แล้วครับ')
        return Response.json({ ok: true })
      }
      const txId = await store.insertTransaction(link.user_id, payload)
      const summary = `${payload.kind === 'income' ? 'รับ' : 'จ่าย'} ฿${payload.amount.toFixed(2)}${payload.note ? ` (${payload.note})` : ''}`
      await store.createBotLog(link.user_id, 'transaction', [txId], summary)
      await store.sendMessage(providerChatId, `บันทึกแล้ว ✅ ${summary}\nสมุด: ${payload.book_name} (${payload.occurred_on})`)
      return Response.json({ ok: true })
    }

    if (payload.type === 'ot_entry') {
      const ids = await store.insertOtEntries(link.user_id, payload.items)
      const totalAmt = payload.items.reduce((s, it) => s + it.total_amount, 0)
      const summary = `OT ${payload.items.map((it) => `${it.hours}ชม.(${it.multiplier}x)`).join(' + ')} = ฿${totalAmt.toFixed(2)}`
      await store.createBotLog(link.user_id, ids.length > 1 ? 'ot_split' : 'ot_entry', ids, summary)
      await store.sendMessage(providerChatId, `บันทึก OT แล้ว ✅ ${summary}`)
      return Response.json({ ok: true })
    }

    if (payload.type === 'installment_payment') {
      const editable = await store.listEditableBooks(link.user_id)
      if (!editable.some((b) => b.id === payload.book_id)) {
        await store.sendMessage(providerChatId, 'คุณไม่มีสิทธิ์เขียนลงสมุดบัญชีนี้แล้วครับ')
        return Response.json({ ok: true })
      }
      const paid = await store.payInstallmentForUser(link.user_id, {
        payment_id: payload.payment_id,
        book_id: payload.book_id,
        paid_on: payload.paid_on,
      })
      if (paid === 'already_paid') {
        await store.sendMessage(providerChatId, `งวดที่ ${payload.seq}/${payload.months} ของ "${payload.plan_title}" ชำระไปแล้วก่อนหน้านี้ครับ`)
        return Response.json({ ok: true })
      }
      if (paid === 'not_found') {
        await store.sendMessage(providerChatId, 'ไม่พบงวดผ่อนชำระนี้ในบัญชีของคุณครับ')
        return Response.json({ ok: true })
      }
      await store.createBotLog(link.user_id, 'installment_payment', [paid.txId], paid.summary)
      await store.sendMessage(providerChatId, `ชำระงวดและลงรายจ่ายแล้ว ✅ ${paid.summary}`)
      return Response.json({ ok: true })
    }

    if (payload.type === 'recurring_payment') {
      const editable = await store.listEditableBooks(link.user_id)
      if (!editable.some((b) => b.id === payload.book_id)) {
        await store.sendMessage(providerChatId, 'คุณไม่มีสิทธิ์เขียนลงสมุดบัญชีนี้แล้วครับ')
        return Response.json({ ok: true })
      }
      const paid = store.payRecurringForUser
        ? await store.payRecurringForUser(link.user_id, {
            recurring_id: payload.recurring_id,
            cycle_month: payload.cycle_month,
            amount: payload.amount,
            book_id: payload.book_id,
            paid_on: payload.paid_on,
          })
        : 'not_found'
      if (paid === 'already_paid') {
        await store.sendMessage(providerChatId, `รายการ "${payload.plan_title}" รอบ ${payload.cycle_month} ชำระไปแล้วก่อนหน้านี้ครับ`)
        return Response.json({ ok: true })
      }
      if (paid === 'not_found') {
        await store.sendMessage(providerChatId, 'ไม่พบรายการประจำนี้ในบัญชีของคุณครับ')
        return Response.json({ ok: true })
      }
      await store.createBotLog(link.user_id, 'installment_payment', [paid.txId], paid.summary)
      await store.sendMessage(providerChatId, `ชำระบิล/รอบประจำและลงรายจ่ายแล้ว ✅ ${paid.summary}`)
      return Response.json({ ok: true })
    }

    return Response.json({ ok: true })
  }

  // Regular message flow
  const msg = update.message
  if (!msg?.chat?.id || typeof msg.text !== 'string') {
    return Response.json({ ok: true })
  }
  const providerChatId = String(msg.chat.id)
  const link = await store.findChatLink(providerChatId)

  // Only parse commands without context first if unlinked, to see if this is a valid /link <code>
  if (!link) {
    const preParsed = parseMessage(msg.text, {
      today,
      defaultBook: null,
      editableBooks: [],
      categories: [],
      otSettings: null,
      installmentPlans: [],
    })
    if (preParsed.kind === 'command' && preParsed.command === 'link' && preParsed.code) {
      const linked = await store.consumeLinkCode(preParsed.code, nowIso)
      if (!linked) {
        // Invalid/expired code from an unlinked chat -> stay silent, do not reveal info
        return Response.json({ ok: true })
      }
      const fresh = await store.recordEventOnce(String(update.update_id), linked.user_id)
      if (!fresh) return Response.json({ ok: true, duplicate: true })

      const { defaultBook } = await resolveTargetBook(store, linked.user_id, null)
      await store.upsertChatLink(linked.user_id, providerChatId, defaultBook?.id ?? null)
      await store.sendMessage(
        providerChatId,
        `เชื่อมต่อบัญชี OT & การเงิน สำเร็จ ✅${defaultBook ? `\nสมุดเริ่มต้น: ${defaultBook.name}` : ''}\n\n${helpMessage()}`,
      )
      return Response.json({ ok: true })
    }

    // Security requirement: ignore every message from an unlinked chat_id cleanly
    return Response.json({ ok: true })
  }

  const fresh = await store.recordEventOnce(String(update.update_id), link.user_id)
  if (!fresh) return Response.json({ ok: true, duplicate: true })

  const { defaultBook, editableBooks } = await resolveTargetBook(store, link.user_id, link.default_book_id)
  const [categories, otSettings, otDates, installmentPlans, recurringPlans] = await Promise.all([
    defaultBook ? store.listCategories(defaultBook.id) : Promise.resolve([]),
    store.getOtSettings(link.user_id),
    store.getTodayAndCycleOtDates(link.user_id, today),
    store.listInstallmentsForParser(link.user_id),
    store.listRecurringForParser ? store.listRecurringForParser(link.user_id) : Promise.resolve([]),
  ])
  const effectiveSalary = otSettings
    ? await store.getEffectiveSalary(link.user_id, Number(otSettings.monthly_salary), today)
    : undefined

  const ctx: ParseContext = {
    today,
    defaultBook,
    editableBooks,
    categories,
    otSettings,
    effectiveSalary,
    existingAllowanceDates: otDates.allowanceDates,
    existingOtMealDates: otDates.otMealDates,
    workDayDates: otDates.workDayDates,
    installmentPlans,
    recurringPlans,
  }

  const parsed = parseMessage(msg.text, ctx)

  if (parsed.kind === 'command') {
    if (parsed.command === 'help') {
      await store.sendMessage(providerChatId, helpMessage())
      return Response.json({ ok: true })
    }
    if (parsed.command === 'link') {
      if (!parsed.code) {
        await store.sendMessage(providerChatId, 'บัญชีนี้เชื่อมต่ออยู่แล้วครับ (หากต้องการสลับบัญชี ให้สร้างรหัส 6 หลักในหน้าตั้งค่าแล้วส่ง /link <รหัส>)')
        return Response.json({ ok: true })
      }
      const codeRow = await store.consumeLinkCode(parsed.code, nowIso)
      if (!codeRow) {
        await store.sendMessage(providerChatId, 'รหัสเชื่อมต่อไม่ถูกต้อง หมดอายุ หรือถูกใช้งานไปแล้วครับ')
        return Response.json({ ok: true })
      }
      const nextBook = await resolveTargetBook(store, codeRow.user_id, null)
      await store.upsertChatLink(codeRow.user_id, providerChatId, nextBook.defaultBook?.id ?? null)
      await store.sendMessage(providerChatId, 'สลับการเชื่อมต่อบัญชีเรียบร้อยแล้ว ✅')
      return Response.json({ ok: true })
    }
    if (parsed.command === 'today') {
      const s = await store.getTodaySummary(link.user_id, defaultBook?.id ?? null, today)
      await store.sendMessage(
        providerChatId,
        [
          `📊 สรุปวันนี้ (${today})${defaultBook ? ` · สมุด "${defaultBook.name}"` : ''}`,
          `• รายรับ: ฿${s.income.toFixed(2)}`,
          `• รายจ่าย: ฿${s.expense.toFixed(2)}`,
          `• คงเหลือวันนี้: ฿${(s.income - s.expense).toFixed(2)}`,
          `• OT วันนี้: ${s.otHours.toFixed(2)} ชม. (฿${s.otAmount.toFixed(2)})`,
        ].join('\n'),
      )
      return Response.json({ ok: true })
    }
    if (parsed.command === 'book') {
      if (editableBooks.length === 0) {
        await store.sendMessage(providerChatId, 'ไม่พบสมุดบัญชีที่คุณแก้ไขได้ครับ')
        return Response.json({ ok: true })
      }
      if (parsed.query) {
        const q = parsed.query.toLowerCase()
        const match =
          editableBooks.find((b) => b.name.toLowerCase() === q) ??
          editableBooks.find((b) => b.name.toLowerCase().includes(q))
        if (!match) {
          await store.sendMessage(
            providerChatId,
            `ไม่พบสมุดชื่อ "${parsed.query}" สมุดของคุณคือ:\n${editableBooks.map((b) => `• ${b.name}`).join('\n')}`,
          )
          return Response.json({ ok: true })
        }
        await store.updateDefaultBook(link.user_id, match.id)
        await store.sendMessage(providerChatId, `เปลี่ยนสมุดเริ่มต้นเป็น "${match.name}" แล้ว ✅`)
        return Response.json({ ok: true })
      }
      const keyboard: TelegramButton[][] = editableBooks.map((b) => [
        {
          text: `${b.id === defaultBook?.id ? '✓ ' : ''}${b.name}`,
          callback_data: `book:${b.id}`,
        },
      ])
      await store.sendMessage(providerChatId, 'เลือกสมุดบัญชีเริ่มต้นสำหรับการบันทึกผ่านแชต:', {
        inlineKeyboard: keyboard,
      })
      return Response.json({ ok: true })
    }
    if (parsed.command === 'undo') {
      const sinceIso = new Date(now.getTime() - 24 * 3600 * 1000).toISOString()
      const last = await store.getLatestBotLogWithin24h(link.user_id, sinceIso)
      if (!last) {
        await store.sendMessage(providerChatId, 'ไม่พบรายการที่บอทบันทึกไว้ภายใน 24 ชั่วโมงที่ผ่านมาครับ')
        return Response.json({ ok: true })
      }
      const deleted = await store.undoBotLog(link.user_id, last)
      await store.sendMessage(
        providerChatId,
        deleted
          ? `ยกเลิกรายการล่าสุดแล้ว ✅\n(${last.summary})`
          : 'ไม่พบข้อมูลเดิม (อาจถูกลบจากหน้าเว็บไปแล้วครับ)',
      )
      return Response.json({ ok: true })
    }
  }

  if (parsed.kind === 'error' || parsed.kind === 'question') {
    await store.sendMessage(providerChatId, parsed.message)
    return Response.json({ ok: true })
  }

  // Create draft with 10-minute expiry & confirmation inline keyboard (never save before confirm!)
  const expiresAtIso = new Date(now.getTime() + 10 * 60 * 1000).toISOString()
  const draftId = await store.createDraft(link.user_id, parsed.payload, expiresAtIso)
  await store.sendMessage(providerChatId, parsed.summaryText, {
    inlineKeyboard: [[
      { text: '✅ บันทึก', callback_data: `confirm:${draftId}` },
      { text: '❌ ยกเลิก', callback_data: `cancel:${draftId}` },
    ]],
  })
  return Response.json({ ok: true })
}
