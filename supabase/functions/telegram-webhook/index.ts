import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import {
  addYmdDays,
  type OtItemDraft,
  type ParserBook,
  type ParserCategory,
  type ParserInstallmentPlan,
  type ParserOtSettings,
  type ParserRecurringPlan,
} from '../_shared/chatParser.ts'
import {
  handleTelegramRequest,
  type BotStore,
  type ChatBotLogRow,
  type ChatDraftRow,
  type ChatLinkRow,
  type TelegramReplyOptions,
} from './handler.ts'

function recurringDueDateForMonth(month: string, dueDay: number): string {
  const [y, m] = month.split('-').map(Number)
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const clamped = Math.min(Math.max(1, Math.trunc(dueDay)), lastDay)
  return `${y}-${String(m).padStart(2, '0')}-${String(clamped).padStart(2, '0')}`
}

function addMonthsYm(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number)
  const total = y * 12 + (m - 1) + delta
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`
}

async function callTelegram(botToken: string, method: string, body: Record<string, unknown>) {
  const res = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const txt = await res.text().catch(() => '')
    console.error(`Telegram ${method} failed: ${res.status} ${txt}`)
  }
}

function createSupabaseStore(admin: SupabaseClient, botToken: string): BotStore {
  return {
    now: () => new Date(),

    async findChatLink(providerUserId) {
      const { data, error } = await admin
        .from('chat_links')
        .select('user_id,provider,provider_user_id,default_book_id')
        .eq('provider', 'telegram')
        .eq('provider_user_id', providerUserId)
        .maybeSingle()
      if (error) throw new Error(error.message)
      return data as ChatLinkRow | null
    },

    async consumeLinkCode(code, nowIso) {
      const { data, error } = await admin
        .from('link_codes')
        .update({ used_at: nowIso })
        .eq('code', code)
        .eq('provider', 'telegram')
        .is('used_at', null)
        .gt('expires_at', nowIso)
        .select('user_id')
        .maybeSingle()
      if (error) throw new Error(error.message)
      return data as { user_id: string } | null
    },

    async upsertChatLink(userId, providerUserId, defaultBookId) {
      // One chat id can belong to only one user_id at a time
      await admin
        .from('chat_links')
        .delete()
        .eq('provider', 'telegram')
        .eq('provider_user_id', providerUserId)
        .neq('user_id', userId)

      const { error } = await admin
        .from('chat_links')
        .upsert(
          {
            user_id: userId,
            provider: 'telegram',
            provider_user_id: providerUserId,
            default_book_id: defaultBookId,
          },
          { onConflict: 'user_id,provider' },
        )
      if (error) throw new Error(error.message)
    },

    async updateDefaultBook(userId, bookId) {
      const { error } = await admin
        .from('chat_links')
        .update({ default_book_id: bookId })
        .eq('user_id', userId)
        .eq('provider', 'telegram')
      if (error) throw new Error(error.message)
    },

    async recordEventOnce(eventId, userId) {
      const { error } = await admin
        .from('chat_events')
        .insert({ provider: 'telegram', event_id: eventId, user_id: userId })
      if (!error) return true
      if (error.code === '23505') return false
      throw new Error(error.message)
    },

    async listEditableBooks(userId) {
      const { data, error } = await admin
        .from('book_members')
        .select('role, books(id, name, created_at)')
        .eq('user_id', userId)
        .in('role', ['owner', 'editor'])
      if (error) throw new Error(error.message)
      const list: (ParserBook & { createdAt: string })[] = []
      for (const r of (data ?? []) as { role: 'owner' | 'editor'; books: { id: string; name: string; created_at: string } | null }[]) {
        if (!r.books) continue
        list.push({ id: r.books.id, name: r.books.name, role: r.role, createdAt: r.books.created_at ?? '' })
      }
      return list
        .sort((a, b) => (a.role === b.role ? a.createdAt.localeCompare(b.createdAt) : a.role === 'owner' ? -1 : 1))
        .map(({ id, name, role }) => ({ id, name, role }))
    },

    async listCategories(bookId) {
      const { data, error } = await admin
        .from('categories')
        .select('id,name,kind')
        .eq('book_id', bookId)
        .order('name')
      if (error) throw new Error(error.message)
      return (data ?? []) as ParserCategory[]
    },

    async getOtSettings(userId) {
      const { data, error } = await admin
        .from('ot_settings')
        .select(
          'monthly_salary,hours_per_day,divisor_days,cutoff_day,workday_ot_rate,holiday_work_rate,holiday_ot_rate,round_minutes,ot_meal_threshold_hours,meal_normal_per_day,meal_ot_per_day,fuel_per_day',
        )
        .eq('user_id', userId)
        .maybeSingle()
      if (error) throw new Error(error.message)
      return data as ParserOtSettings | null
    },

    async getEffectiveSalary(userId, fallback, asOfDate) {
      const { data, error } = await admin
        .from('salary_history')
        .select('monthly_salary')
        .eq('user_id', userId)
        .lte('effective_date', asOfDate)
        .order('effective_date', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (error) throw new Error(error.message)
      return data ? Number((data as { monthly_salary: number }).monthly_salary) : fallback
    },

    async getTodayAndCycleOtDates(userId, todayYmd) {
      const fromWindow = new Date(Date.parse(`${todayYmd}T00:00:00+07:00`) - 40 * 86_400_000).toISOString()
      const [{ data: otRows }, { data: wdRows }] = await Promise.all([
        admin
          .from('ot_entries')
          .select('start_at,allowance_amount,ot_meal_amount')
          .eq('user_id', userId)
          .gte('start_at', fromWindow),
        admin
          .from('work_days')
          .select('work_date')
          .eq('user_id', userId)
          .gte('work_date', fromWindow.slice(0, 10)),
      ])
      const fmt = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Bangkok',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      })
      const allowanceDates: string[] = []
      const otMealDates: string[] = []
      for (const r of (otRows ?? []) as { start_at: string; allowance_amount: number; ot_meal_amount: number }[]) {
        const d = fmt.format(new Date(r.start_at))
        if (Number(r.allowance_amount) > 0) allowanceDates.push(d)
        if (Number(r.ot_meal_amount) > 0) otMealDates.push(d)
      }
      const workDayDates = ((wdRows ?? []) as { work_date: string }[]).map((w) => w.work_date)
      return { allowanceDates, otMealDates, workDayDates }
    },

    async listInstallmentsForParser(userId) {
      const { data: plans, error } = await admin
        .from('installment_plans')
        .select('id,title,months')
        .eq('user_id', userId)
        .order('first_due')
      if (error) throw new Error(error.message)
      const list = (plans ?? []) as { id: string; title: string; months: number }[]
      if (list.length === 0) return []

      const { data: pays, error: pErr } = await admin
        .from('installment_payments')
        .select('id,plan_id,seq,due_date,amount')
        .in('plan_id', list.map((p) => p.id))
        .is('transaction_id', null)
        .is('paid_on', null)
        .order('seq')
      if (pErr) throw new Error(pErr.message)

      const firstByPlan = new Map<string, { id: string; seq: number; due_date: string; amount: number }>()
      for (const row of (pays ?? []) as { id: string; plan_id: string; seq: number; due_date: string; amount: number }[]) {
        if (!firstByPlan.has(row.plan_id)) {
          firstByPlan.set(row.plan_id, {
            id: row.id,
            seq: row.seq,
            due_date: row.due_date,
            amount: Number(row.amount),
          })
        }
      }
      return list.map((p) => ({
        id: p.id,
        title: p.title,
        months: p.months,
        nextDue: firstByPlan.get(p.id) ?? null,
      }))
    },

    async listRecurringForParser(userId): Promise<ParserRecurringPlan[]> {
      const { data: plans, error } = await admin
        .from('recurring_obligations')
        .select('id,title,monthly_amount,due_day,start_month')
        .eq('user_id', userId)
        .eq('is_active', true)
        .order('created_at')
      if (error) throw new Error(error.message)
      const list = (plans ?? []) as {
        id: string
        title: string
        monthly_amount: number
        due_day: number
        start_month: string
      }[]
      if (list.length === 0) return []

      const { data: rows, error: sErr } = await admin
        .from('recurring_settlements')
        .select('recurring_id,cycle_month,transaction_id,paid_on')
        .in('recurring_id', list.map((p) => p.id))
      if (sErr) throw new Error(sErr.message)

      const settledByPlan = new Map<string, Set<string>>()
      for (const r of (rows ?? []) as {
        recurring_id: string
        cycle_month: string
        transaction_id: string | null
        paid_on: string | null
      }[]) {
        if (r.transaction_id === null && r.paid_on === null) continue
        if (!settledByPlan.has(r.recurring_id)) settledByPlan.set(r.recurring_id, new Set())
        settledByPlan.get(r.recurring_id)!.add(r.cycle_month)
      }

      return list.map((p) => {
        const settled = settledByPlan.get(p.id) ?? new Set<string>()
        let cursor = p.start_month
        for (let guard = 0; guard < 1200; guard++) {
          if (!settled.has(cursor)) break
          cursor = addMonthsYm(cursor, 1)
        }
        return {
          id: p.id,
          title: p.title,
          monthly_amount: Number(p.monthly_amount),
          due_day: p.due_day,
          nextDue: {
            cycle_month: cursor,
            due_date: recurringDueDateForMonth(cursor, p.due_day),
          },
        }
      })
    },

    async createDraft(userId, payload, expiresAtIso) {
      const { data, error } = await admin
        .from('chat_drafts')
        .insert({ user_id: userId, payload, expires_at: expiresAtIso })
        .select('id')
        .single()
      if (error) throw new Error(error.message)
      return (data as { id: string }).id
    },

    async getDraft(draftId) {
      const { data, error } = await admin
        .from('chat_drafts')
        .select('id,user_id,payload,expires_at')
        .eq('id', draftId)
        .maybeSingle()
      if (error) throw new Error(error.message)
      return data as ChatDraftRow | null
    },

    async consumeDraft(draftId, userId) {
      const { data, error } = await admin
        .from('chat_drafts')
        .delete()
        .eq('id', draftId)
        .eq('user_id', userId)
        .select('id,user_id,payload,expires_at')
        .maybeSingle()
      if (error) throw new Error(error.message)
      return data as ChatDraftRow | null
    },

    async deleteDraft(draftId, userId) {
      await admin.from('chat_drafts').delete().eq('id', draftId).eq('user_id', userId)
    },

    async insertTransaction(userId, input) {
      const { data, error } = await admin
        .from('transactions')
        .insert({
          book_id: input.book_id,
          created_by: userId,
          kind: input.kind,
          category_id: input.category_id,
          amount: input.amount,
          occurred_on: input.occurred_on,
          note: input.note,
        })
        .select('id')
        .single()
      if (error) throw new Error(error.message)
      return (data as { id: string }).id
    },

    async insertOtEntries(userId, items: OtItemDraft[]) {
      const payload = items.map((it) => ({
        user_id: userId,
        entry_mode: it.entry_mode,
        start_at: it.start_at,
        end_at: it.end_at,
        break_minutes: it.break_minutes,
        ot_type: it.ot_type,
        multiplier: it.multiplier,
        hourly_rate: it.hourly_rate,
        round_minutes: it.round_minutes,
        allowance_amount: it.allowance_amount,
        ot_meal_amount: it.ot_meal_amount,
        note: it.note,
      }))
      const { data, error } = await admin.from('ot_entries').insert(payload).select('id')
      if (error) throw new Error(error.message)
      return ((data ?? []) as { id: string }[]).map((r) => r.id)
    },

    async payInstallmentForUser(userId, input) {
      const { data: payRow, error } = await admin
        .from('installment_payments')
        .select('id,seq,amount,transaction_id,paid_on,installment_plans!inner(user_id,title,months)')
        .eq('id', input.payment_id)
        .maybeSingle()
      if (error) throw new Error(error.message)
      if (!payRow) return 'not_found'
      const r = payRow as {
        id: string
        seq: number
        amount: number
        transaction_id: string | null
        paid_on: string | null
        installment_plans: { user_id: string; title: string; months: number } | { user_id: string; title: string; months: number }[]
      }
      const plan = Array.isArray(r.installment_plans) ? r.installment_plans[0] : r.installment_plans
      if (!plan || plan.user_id !== userId) return 'not_found'
      if (r.transaction_id !== null || r.paid_on !== null) return 'already_paid'

      const note = `${plan.title} งวด ${r.seq}/${plan.months}`
      const { data: tx, error: txErr } = await admin
        .from('transactions')
        .insert({
          book_id: input.book_id,
          created_by: userId,
          kind: 'expense',
          category_id: null,
          amount: r.amount,
          occurred_on: input.paid_on,
          note,
        })
        .select('id')
        .single()
      if (txErr) throw new Error(txErr.message)
      const txId = (tx as { id: string }).id

      // Atomic conditional update so two parallel requests cannot pay the same installment twice
      const { data: linked, error: linkErr } = await admin
        .from('installment_payments')
        .update({ transaction_id: txId })
        .eq('id', r.id)
        .is('transaction_id', null)
        .is('paid_on', null)
        .select('id')
        .maybeSingle()
      if (linkErr) throw new Error(linkErr.message)
      if (!linked) {
        await admin.from('transactions').delete().eq('id', txId)
        return 'already_paid'
      }
      return { txId, summary: `${note} (฿${Number(r.amount).toFixed(2)})` }
    },

    async payRecurringForUser(userId, input) {
      const { data: planRow, error } = await admin
        .from('recurring_obligations')
        .select('id,user_id,title,start_month')
        .eq('id', input.recurring_id)
        .eq('user_id', userId)
        .maybeSingle()
      if (error) throw new Error(error.message)
      if (!planRow) return 'not_found'
      const plan = planRow as { id: string; user_id: string; title: string; start_month: string }
      if (input.cycle_month < plan.start_month) return 'not_found'

      const { data: existing, error: exErr } = await admin
        .from('recurring_settlements')
        .select('id,transaction_id,paid_on')
        .eq('recurring_id', plan.id)
        .eq('cycle_month', input.cycle_month)
        .maybeSingle()
      if (exErr) throw new Error(exErr.message)
      const ex = existing as { id: string; transaction_id: string | null; paid_on: string | null } | null
      if (ex && (ex.transaction_id !== null || ex.paid_on !== null)) return 'already_paid'

      const note = `${plan.title} (${input.cycle_month})`
      const { data: tx, error: txErr } = await admin
        .from('transactions')
        .insert({
          book_id: input.book_id,
          created_by: userId,
          kind: 'expense',
          category_id: null,
          amount: input.amount,
          occurred_on: input.paid_on,
          note,
        })
        .select('id')
        .single()
      if (txErr) throw new Error(txErr.message)
      const txId = (tx as { id: string }).id

      if (ex) {
        const { data: linked, error: upErr } = await admin
          .from('recurring_settlements')
          .update({ amount: input.amount, transaction_id: txId, paid_on: null })
          .eq('id', ex.id)
          .is('transaction_id', null)
          .is('paid_on', null)
          .select('id')
          .maybeSingle()
        if (upErr || !linked) {
          await admin.from('transactions').delete().eq('id', txId)
          if (upErr) throw new Error(upErr.message)
          return 'already_paid'
        }
      } else {
        const { error: insErr } = await admin
          .from('recurring_settlements')
          .insert({
            recurring_id: plan.id,
            cycle_month: input.cycle_month,
            amount: input.amount,
            transaction_id: txId,
          })
        if (insErr) {
          await admin.from('transactions').delete().eq('id', txId)
          if (insErr.code === '23505') return 'already_paid'
          throw new Error(insErr.message)
        }
      }

      return { txId, summary: `${note} (฿${Number(input.amount).toFixed(2)})` }
    },

    async createBotLog(userId, kind, targetIds, summary) {
      const { error } = await admin
        .from('chat_bot_logs')
        .insert({ user_id: userId, kind, target_ids: targetIds, summary })
      if (error) throw new Error(error.message)
    },

    async getLatestBotLogWithin24h(userId, sinceIso) {
      const { data, error } = await admin
        .from('chat_bot_logs')
        .select('id,user_id,kind,target_ids,summary,created_at')
        .eq('user_id', userId)
        .gte('created_at', sinceIso)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (error) throw new Error(error.message)
      return data as ChatBotLogRow | null
    },

    async undoBotLog(userId, log) {
      let deletedCount = 0
      if (log.kind === 'transaction' || log.kind === 'installment_payment') {
        const { data } = await admin
          .from('transactions')
          .delete()
          .in('id', log.target_ids)
          .eq('created_by', userId)
          .select('id')
        deletedCount = data?.length ?? 0
      } else {
        const { data } = await admin
          .from('ot_entries')
          .delete()
          .in('id', log.target_ids)
          .eq('user_id', userId)
          .select('id')
        deletedCount = data?.length ?? 0
      }
      await admin.from('chat_bot_logs').delete().eq('id', log.id).eq('user_id', userId)
      return deletedCount > 0
    },

    async getTodaySummary(userId, bookId, todayYmd) {
      const [txRes, otRes] = await Promise.all([
        bookId
          ? admin
              .from('transactions')
              .select('kind,amount')
              .eq('book_id', bookId)
              .eq('occurred_on', todayYmd)
          : Promise.resolve({ data: [], error: null }),
        admin
          .from('ot_entries')
          .select('start_at,end_at,break_minutes,round_minutes,amount')
          .eq('user_id', userId)
          .gte('start_at', `${todayYmd}T00:00:00+07:00`)
          .lt('start_at', `${addYmdDays(todayYmd, 1)}T00:00:00+07:00`),
      ])

      let incomeSatang = 0
      let expenseSatang = 0
      for (const t of (txRes.data ?? []) as { kind: 'income' | 'expense'; amount: number }[]) {
        const s = Math.round(Number(t.amount) * 100)
        if (t.kind === 'income') incomeSatang += s
        else expenseSatang += s
      }

      let otMins = 0
      let otAmtSatang = 0
      for (const e of (otRes.data ?? []) as { start_at: string; end_at: string; break_minutes: number; round_minutes: number; amount: number }[]) {
        const net = Math.round((Date.parse(e.end_at) - Date.parse(e.start_at)) / 60000) - e.break_minutes
        const paid = e.round_minutes > 0 ? Math.floor(net / e.round_minutes) * e.round_minutes : Math.max(0, net)
        otMins += Math.max(0, paid)
        otAmtSatang += Math.round(Number(e.amount) * 100)
      }

      return {
        income: incomeSatang / 100,
        expense: expenseSatang / 100,
        otHours: otMins / 60,
        otAmount: otAmtSatang / 100,
      }
    },

    async sendMessage(chatId, text, opts?: TelegramReplyOptions) {
      if (!botToken) return
      const payload: Record<string, unknown> = { chat_id: chatId, text }
      if (opts?.inlineKeyboard) {
        payload.reply_markup = { inline_keyboard: opts.inlineKeyboard }
      }
      await callTelegram(botToken, 'sendMessage', payload)
    },

    async answerCallback(callbackQueryId, text) {
      if (!botToken) return
      await callTelegram(botToken, 'answerCallbackQuery', {
        callback_query_id: callbackQueryId,
        ...(text ? { text } : {}),
      })
    },
  }
}

Deno.serve(async (req: Request) => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  const botToken = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? ''
  const webhookSecret = Deno.env.get('TELEGRAM_WEBHOOK_SECRET')

  if (!supabaseUrl || !serviceKey || !botToken) {
    return new Response('Missing server configuration', { status: 500 })
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const store = createSupabaseStore(admin, botToken)
  return handleTelegramRequest(req, webhookSecret, store)
})
