-- เฟส 6: ตารางเชื่อมบัญชี Telegram Bot, คำเชิญโค้ดครั้งเดียว, ป้องกันซ้ำ, draft ยืนยัน และบันทึกสำหรับ /undo

create table public.chat_links (
  user_id uuid not null references public.profiles on delete cascade,
  provider text not null check (provider in ('telegram', 'line')),
  provider_user_id text not null,
  default_book_id uuid references public.books on delete set null,
  created_at timestamptz not null default now(),
  primary key (user_id, provider),
  unique (provider, provider_user_id)
);

create table public.link_codes (
  code text primary key,
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  provider text not null default 'telegram' check (provider in ('telegram', 'line')),
  expires_at timestamptz not null default now() + interval '10 minutes',
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.link_codes (user_id, created_at desc);

create table public.chat_events (
  provider text not null,
  event_id text not null,
  user_id uuid references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (provider, event_id)
);
create index on public.chat_events (user_id, created_at desc);

create table public.chat_drafts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  payload jsonb not null,
  expires_at timestamptz not null default now() + interval '10 minutes',
  created_at timestamptz not null default now()
);
create index on public.chat_drafts (user_id, created_at desc);

create table public.chat_bot_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  kind text not null check (kind in ('transaction', 'ot_entry', 'ot_split', 'installment_payment')),
  target_ids uuid[] not null,
  summary text not null,
  created_at timestamptz not null default now()
);
create index on public.chat_bot_logs (user_id, created_at desc);

alter table public.chat_links    enable row level security;
alter table public.link_codes    enable row level security;
alter table public.chat_events   enable row level security;
alter table public.chat_drafts   enable row level security;
alter table public.chat_bot_logs enable row level security;

-- ผู้ใช้จัดการเฉพาะแถวของตัวเอง (Edge Function ใช้ service_role หลังตรวจ webhook secret + chat_links)
create policy cl_select on public.chat_links for select to authenticated
  using (user_id = (select auth.uid()));
create policy cl_update on public.chat_links for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and (default_book_id is null or public.has_book_role(default_book_id, '{owner,editor}'))
  );
create policy cl_delete on public.chat_links for delete to authenticated
  using (user_id = (select auth.uid()));

create policy lc_select on public.link_codes for select to authenticated
  using (user_id = (select auth.uid()));
create policy lc_insert on public.link_codes for insert to authenticated
  with check (user_id = (select auth.uid()) and used_at is null);
create policy lc_delete on public.link_codes for delete to authenticated
  using (user_id = (select auth.uid()));

create policy ce_select on public.chat_events for select to authenticated
  using (user_id = (select auth.uid()));
create policy ce_delete on public.chat_events for delete to authenticated
  using (user_id = (select auth.uid()));

create policy cd_select on public.chat_drafts for select to authenticated
  using (user_id = (select auth.uid()));
create policy cd_delete on public.chat_drafts for delete to authenticated
  using (user_id = (select auth.uid()));

create policy cb_select on public.chat_bot_logs for select to authenticated
  using (user_id = (select auth.uid()));
create policy cb_delete on public.chat_bot_logs for delete to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.chat_links, public.link_codes, public.chat_events, public.chat_drafts, public.chat_bot_logs from anon;
grant select, delete on public.chat_links, public.link_codes, public.chat_events, public.chat_drafts, public.chat_bot_logs to authenticated;
grant insert on public.link_codes to authenticated;
grant update (default_book_id) on public.chat_links to authenticated;
