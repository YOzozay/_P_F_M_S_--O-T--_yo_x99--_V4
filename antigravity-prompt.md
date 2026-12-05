# Task: continue the "OT & การเงิน" webapp, starting at Phase 0 (setup) and going through Phase 6

You are continuing an existing project. Read this whole file, then inspect the repo before changing anything.

## Product
A Thai-language webapp (mobile-first) for one user and friends:
1. **OT log**: record overtime, compute pay, summarize per payroll cycle.
2. **Income/expense ledger**: with categories, monthly summary.
3. **Installment (ผ่อนชำระ) tracker**: plans, monthly due list, mark a payment as paid.
4. **Sharing**: share a ledger "book" with friends by Gmail (owner / editor / viewer).
5. Login with Google (Gmail) only.

OT entries and installment plans are always **private to their owner**. Only ledger books are shareable.

## Stack (fixed, do not change)
React 19 + TypeScript + Vite 8, plain CSS (`src/index.css`), `@supabase/supabase-js`. No backend server. Supabase = Postgres + Auth + RLS. Hosting target: Cloudflare Pages. GitHub holds code only, never data.
Tests: `npm test` (node:test, Node 22.6+). Build: `npm run build` (tsc + vite).

## Current state (phase 1, done)
Repo layout:
```
src/lib/{supabase,types,money,date}.ts, lib.test.ts
src/features/auth/Login.tsx
src/features/ledger/{api.ts,Ledger.tsx,TransactionForm.tsx}
src/App.tsx, main.tsx, index.css
supabase/migrations/0001_init.sql   # full schema + RLS + functions
```
Working: Google login, personal-book ledger (add/edit/delete, categories, month + category filter, totals). Verified only with a mocked Supabase in Playwright, **not** against a real Supabase project. If the real project is configured (`.env.local` with `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` = publishable key), verify phase 1 end to end first and fix whatever breaks.

## Database facts you must respect (see 0001_init.sql)
- Tables: `profiles, books, book_members, book_invites, categories, transactions, ot_settings, ot_entries, installment_plans, installment_payments`. RLS is on for all.
- Trigger `handle_new_user` creates the profile and a book named "ส่วนตัว" on signup. `add_book_owner` adds the owner to `book_members`.
- Roles via `has_book_role(book, roles[])` (security definer). `shares_book_with(user)` lets members see each other's profiles.
- `transactions`: `UPDATE` is column-limited to `kind, category_id, amount, occurred_on, note`. `book_id`/`created_by` cannot be changed. Category must belong to the same book and have the same `kind` (composite FK).
- `book_members`: only `role` is updatable, never to/from `owner`.
- `ot_entries.amount` is a **generated column**: `(hours - break_minutes/60) * hourly_rate * multiplier`, rounded to 2. `hourly_rate` and `multiplier` are snapshots taken at entry time. Do not recompute old entries when salary changes.
- `installment_plans` insert triggers `generate_payments()` which creates monthly rows; the last row absorbs rounding.
- `pay_installment(payment, book, paid_on)` creates an expense in a book and links it in one transaction. It runs as `security invoker`, so RLS applies. A payment with `transaction_id` set is paid.
- `accept_invite(invite_id)` consumes an invite that matches `auth.jwt()->>'email'` (lowercase). Invite emails must be stored lowercase.
- Email provider in Supabase Auth must stay **disabled** (invite matching trusts the Google-verified email).
- Never put `service_role` / secret keys in frontend code. (Phase 6 only: the Telegram Edge Function may use it server-side as a secret, with the checks listed in Phase 6.)
- Free-tier Supabase: 500 MB DB, no automatic backups, projects pause after 1 week idle. Provide CSV export so the user can back up.

Put every schema change in a **new** migration file (`0002_*.sql`, ...). Never edit `0001`. Re-test RLS after each migration.

## Business rules for OT (Thai labor law, minimum rates; make rates configurable)
- Hourly wage for a monthly-paid employee = `monthly_salary / 30 / hours_per_day`.
- Multipliers (defaults, editable in settings): workday OT 1.5, holiday work in normal hours 1 (extra pay on top of salary), holiday OT 3.
- Entry types: `workday_ot`, `holiday_work`, `holiday_ot`. A shift crossing the 8-hour line on a holiday should be entered as two entries (offer a helper that splits it).
- Store time as `timestamptz`; display in Asia/Bangkok. Support shifts crossing midnight.
- The source for these rates is a secondary summary of the Labor Protection Act. The user's company rules win, so keep the numbers in settings, not hard-coded.

### Open questions: ask the user, do not guess
- Payroll **cut-off day** (e.g. 21st to 20th of next month). Needs a new column on `ot_settings`.
- Hours per day and break rules.
- Whether the company uses a different hourly formula or rates.
- Time rounding rule (e.g. round to 30 minutes).
Until answered, implement cut-off day and rounding as settings with sensible defaults (cut-off = end of month, no rounding).

## Work plan (do in order, one phase per commit, verify each)
### Phase 0: setup and verify phase 1 on a real Supabase project (start here)
Guide me one step at a time. Do what you can yourself in the terminal; for anything in a web console, tell me exactly what to click and wait for me to confirm. Never ask me to paste secrets into chat.

1. **Machine**: check `node -v` (need 22.12+), `git --version`. Run `npm ci`, `npm test`, `npm run build`. Fix failures before continuing.
2. **Supabase project**: I create a new project (keep the DB password). Then I run `supabase/migrations/0001_init.sql` once in SQL Editor. Give me this check and expect 10 tables, all `rowsecurity = true`:
   ```sql
   select tablename, rowsecurity from pg_tables where schemaname='public' order by tablename;
   ```
3. **Google login**
   - Supabase: Authentication > Providers > Google: copy the callback URL (`https://<ref>.supabase.co/auth/v1/callback`).
   - Google Cloud > Google Auth Platform: Audience = External; scopes only `openid`, `userinfo.email`, `userinfo.profile`; create OAuth client type **Web application** with Authorized JavaScript origin `http://localhost:5173` and redirect URI = the Supabase callback.
   - Back in Supabase: enable Google with Client ID/Secret; **disable Email provider**; URL Configuration: Site URL `http://localhost:5173`, add the same to Redirect URLs.
4. **Env**: `cp .env.example .env.local`; I fill `VITE_SUPABASE_URL` and the **publishable key** (`sb_publishable_...`). Confirm `.env.local` is git-ignored. Never use `sb_secret_` / `service_role` in the frontend.
5. **Run** `npm run dev` (http://localhost:5173) and walk through this checklist with me:
   - [ ] Google login works, refresh keeps the session, logout works
   - [ ] Add / edit / delete a transaction, add a category; data survives refresh
   - [ ] Totals, month filter, category filter are correct
   - [ ] Second Gmail account in a private window cannot see the first account's data
6. **Git**: `git init -b main`, check `git status` has no `.env.local` or `node_modules`, commit "Phase 1: auth and ledger". I create a **private** GitHub repo; help me add the remote and push.
7. Report results, list anything that failed or could not be tested, then ask the open OT questions below before starting phase 2.

Common failures to diagnose: `redirect_uri_mismatch` (Google redirect URI must equal the Supabase callback exactly), login redirects to the wrong URL (Site URL / Redirect URLs / port), "ยังไม่ได้ตั้งค่า" screen (`.env.local` name or restart needed), `relation does not exist` (SQL not run or wrong project), `permission denied` (grants section of the SQL not run or Data API disabled).

### Phase 2: OT
- Migration `0002`: add `cutoff_day`, per-type multiplier columns (or a small JSON) and `round_minutes` to `ot_settings`. Keep RLS owner-only.
- Settings screen: salary, hours/day, multipliers, cut-off day.
- OT page: add/edit/delete entry (start, end, break, type, note), live preview of the pay, list grouped by payroll cycle with cycle total, CSV export.
- Pure functions for hourly rate, cycle range and pay in `src/lib/ot.ts` with unit tests (midnight crossing, cut-off at month boundaries, Feb, December to January, rounding).

### Phase 3: Installments
- Create plan (title, total including interest, months, first due date). List with remaining balance, remaining months, next due date.
- Payment list per plan; "pay" button calls `pay_installment` and lets the user pick which book receives the expense. Handle "already paid" gracefully.
- Show upcoming and overdue payments on the dashboard.

### Phase 4: Sharing
- Book switcher. Create new book. Members screen: invite by Gmail (store lowercase) with role; show pending invites; change role; remove member; leave book.
- Route `/invite/:id`: if not logged in, remember the id through login, then call `accept_invite`, then open the book. Handle expired or wrong-account invites with a clear Thai message.
- Viewer sees no edit/delete controls (RLS is the real guard; UI just matches it).
- Shared book rows show who created each transaction (`created_by` -> profile name).

### Phase 5: Dashboard, backup, PWA
- Dashboard: this month income/expense/balance, OT this cycle, next installment dues.
- Export all own data to JSON/CSV. Basic PWA manifest.
- Deploy notes for Cloudflare Pages (README already has the outline).

### Phase 6: Chat logging via Telegram (LINE later)
Goal: I type a short message in a chat and it is saved, e.g. `จ่าย 5000 บัตร` or `โอที หยุด 8`. Do this **after phases 2 and 3**, because it writes into the OT, ledger and installment features.

Flow: `chat message -> webhook (Supabase Edge Function) -> verify secret/signature -> find linked user -> parse -> reply with a confirmation + buttons -> on confirm, write to DB`.

**Design**
- Platform: **Telegram first** (free, no policy risk). Put the parser in a platform-independent module (`parseMessage(text, ctx) -> Draft | Question | Error`) so a LINE adapter can be added later. LINE caveat: Thai notice says Reply API changes on 1 Feb 2027 (agency partner, >25,000 free replies/month); this came from a secondary source, so verify with LINE before building the adapter.
- Hosting: one Supabase Edge Function (Deno, TypeScript). Telegram webhook registered with `setWebhook` and a `secret_token`; reject requests whose `X-Telegram-Bot-Api-Secret-Token` header does not match (constant-time compare).
- Migration `0002+` (new file, never edit 0001): 
  - `chat_links(user_id, provider, provider_user_id unique, default_book_id, created_at)`
  - `link_codes(code, user_id, expires_at, used_at)`: one-time, 10 minutes
  - `chat_events(provider, event_id, user_id, created_at, primary key(provider, event_id))` for idempotency (webhooks can be retried)
  - `chat_drafts(id, user_id, payload jsonb, expires_at)` for pending confirmations
  - RLS on all: users may read/delete only their own rows; the Edge Function writes with the service role.
- Account linking: the web app shows a code; I send `/link 123456` to the bot. Ignore every message from an unlinked chat id (do not reveal anything).
- **Security**: the Edge Function needs the `service_role` key, which bypasses RLS. Keep it only in Edge Function secrets, never in the frontend or the repo. Because RLS is bypassed, the function must itself enforce: user id comes only from `chat_links`; target book must be one where that user is `owner` or `editor`; OT and installment rows use that user's id; never trust ids sent in message text.
- Always **confirm before saving**: reply with the parsed result and buttons บันทึก / ยกเลิก (inline keyboard). Save only on the button callback; draft expires after 10 minutes. Callback data carries only the draft id.
- Commands: `/link <code>`, `/help`, `/undo` (or `ยกเลิกล่าสุด`: deletes the last row this bot created for me, only if made within 24 hours), `/today` (today's summary), `/book` (choose default book).
- Parser v1 is rule-based (regex), deterministic, with unit tests. Optional v2: LLM fallback that returns JSON validated by the same schema and still goes through confirmation. LLM use is optional and must be behind a flag, because it costs money and sends the message text to an external API.

**Message formats to support (Thai, flexible spacing, numbers with commas)**
| Input | Result |
|---|---|
| `จ่าย 5000 บัตร` / `รูดบัตร 5000` | expense 5,000.00, note/category "บัตร", today (Asia/Bangkok), default book |
| `รับ 30000 เงินเดือน` | income 30,000.00 |
| `จ่าย 120 ข้าว เมื่อวาน` / `จ่าย 120 ข้าว 3/12` | date words and dd/mm supported |
| `โอที 2 ชม` / `โอที 18:00-20:30` | `workday_ot` |
| `โอที หยุด 8` / `ทำงานวันหยุด 8 ชม` | `holiday_work` 8 h |
| `โอที หยุด 10` | split: 8 h `holiday_work` + 2 h `holiday_ot` (show both in the confirmation) |
| `จ่ายงวด <ชื่อแผน>` | calls `pay_installment` for the next unpaid payment of that plan |
Ambiguous or incomplete input (no amount, unknown plan, which book) -> ask one short question instead of guessing. Treat "รูดบัตร" as a normal expense at swipe time; do not model credit-card debt.

**Schema work needed for OT by hours**: `ot_entries` currently requires `start_at` and `end_at`. Add an hours-based entry mode (e.g. nullable `hours` with a check that exactly one of hours or start/end is used) or derive a start time from a default shift start in `ot_settings`. Pick one, explain the choice, and keep `amount` correct: `hours * hourly_rate * multiplier`, with `hourly_rate` and `multiplier` snapshotted at entry time. OT needs salary set in settings first; if missing, reply asking me to set it up on the web.

**Verification for Phase 6**
- Unit tests for the parser (amounts with commas, Thai digits optional, dates, holiday 8 vs 10 h split, ambiguous inputs).
- Edge Function tests: wrong secret -> 401 and no writes; unlinked chat -> no response and no writes; duplicate `update_id` -> saved once; expired draft rejected; confirming someone else's draft rejected; `/undo` only removes the bot's own recent rows.
- Real end-to-end test with my Telegram account: link, add expense, add OT, pay installment, undo; confirm the rows appear in the web app.
- Report privacy note to me: bot messages go through Telegram servers and are not end-to-end encrypted.

## Engineering rules
- UI text in Thai. Money shown with 2 decimals, parsed by `parseAmount`; sum in satang (integers) to avoid float errors.
- All DB calls go through `features/*/api.ts`. Components do not call `supabase` directly except auth.
- Always check Supabase errors; for update/delete, `.select().single()` so an RLS-blocked change (0 rows) surfaces as an error.
- Guard against out-of-order async responses (see the request counter in `Ledger.tsx`).
- Keep components small, no new heavy dependencies without a reason. Prefer the existing CSS.
- Mobile first: test at 390 px width.

## Verification (required before saying a phase is done)
1. `npm test` and `npm run build` pass.
2. RLS test with **two real accounts** on the real Supabase project:
   - B cannot see A's books, transactions, OT, installments.
   - Viewer cannot insert/update/delete; editor can edit transactions but cannot invite or change roles.
   - Invite with the wrong email is rejected; expired invite is rejected.
   - Paying the same installment twice is rejected.
3. Browser check at mobile width for every new screen: empty state, error state, loading state.
4. Report what you tested and what you could **not** test.

## Out of scope for now
Bill splitting / "who owes whom", multi-currency, bank sync, push notifications, native apps, LINE adapter (after Telegram works).

## First steps
1. Read `README.md`, `supabase/migrations/0001_init.sql`, and `src/features/ledger/*`.
2. Start **Phase 0** now and walk me through it step by step.
3. Only after Phase 0 passes, ask me the open OT questions and start phase 2.
