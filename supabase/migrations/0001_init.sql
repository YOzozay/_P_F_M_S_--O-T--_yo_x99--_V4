-- OT + รายรับจ่าย + ผ่อนชำระ (Supabase / Postgres)
-- รันครั้งเดียวใน Supabase SQL Editor บนโปรเจกต์ใหม่

-- ---------- ผู้ใช้ ----------
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  display_name text,
  avatar_url text
);

-- ---------- สมุดบัญชี + การแชร์ ----------
create table public.books (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_id uuid not null default auth.uid() references public.profiles on delete cascade,
  created_at timestamptz not null default now()
);

create table public.book_members (
  book_id uuid references public.books on delete cascade,
  user_id uuid references public.profiles on delete cascade,
  role text not null check (role in ('owner','editor','viewer')),
  primary key (book_id, user_id)
);

create table public.book_invites (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.books on delete cascade,
  email text not null check (email = lower(email)),
  role text not null check (role in ('editor','viewer')),
  expires_at timestamptz not null default now() + interval '7 days',
  unique (book_id, email)
);

-- ---------- รายรับจ่าย ----------
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.books on delete cascade,
  name text not null,
  kind text not null check (kind in ('income','expense')),
  unique (book_id, name, kind),
  unique (id, book_id, kind)
);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.books on delete cascade,
  created_by uuid default auth.uid() references public.profiles on delete set null,
  kind text not null check (kind in ('income','expense')),
  category_id uuid,
  amount numeric(12,2) not null check (amount > 0),
  occurred_on date not null,
  note text,
  created_at timestamptz not null default now(),
  -- หมวดหมู่ต้องอยู่สมุดเดียวกันและชนิดตรงกัน
  foreign key (category_id, book_id, kind)
    references public.categories (id, book_id, kind)
);
create index on public.transactions (book_id, occurred_on desc);

-- ---------- OT (ส่วนตัว) ----------
create table public.ot_settings (
  user_id uuid primary key default auth.uid() references public.profiles on delete cascade,
  monthly_salary numeric(12,2) not null check (monthly_salary > 0),
  hours_per_day numeric(4,2) not null default 8 check (hours_per_day > 0)
);

create table public.ot_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  start_at timestamptz not null,
  end_at timestamptz not null,
  break_minutes int not null default 0 check (break_minutes >= 0),
  ot_type text not null check (ot_type in ('workday_ot','holiday_work','holiday_ot')),
  multiplier numeric(3,2) not null check (multiplier > 0),
  hourly_rate numeric(10,4) not null check (hourly_rate > 0), -- snapshot ณ วันบันทึก
  amount numeric(12,2) generated always as (
    round((extract(epoch from (end_at - start_at))::numeric / 3600
           - break_minutes::numeric / 60) * hourly_rate * multiplier, 2)
  ) stored,
  note text,
  check (end_at > start_at),
  check (extract(epoch from (end_at - start_at)) > break_minutes * 60)
);
create index on public.ot_entries (user_id, start_at desc);

-- ---------- ผ่อนชำระ (ส่วนตัว) ----------
create table public.installment_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  title text not null,
  total_amount numeric(12,2) not null check (total_amount > 0), -- ยอดรวมดอกเบี้ยแล้ว
  months int not null check (months between 1 and 600),
  first_due date not null,
  check (total_amount >= months * 0.01)
);

create table public.installment_payments (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.installment_plans on delete cascade,
  seq int not null,
  due_date date not null,
  amount numeric(12,2) not null check (amount > 0),
  transaction_id uuid unique references public.transactions on delete set null, -- not null = จ่ายแล้ว
  unique (plan_id, seq)
);

-- ---------- ฟังก์ชัน / trigger ----------
-- security definer เพื่อเลี่ยง RLS recursion บน book_members
create function public.has_book_role(b uuid, roles text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.book_members
                 where book_id = b and user_id = auth.uid() and role = any(roles));
$$;

create function public.shares_book_with(other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.book_members a
                 join public.book_members b using (book_id)
                 where a.user_id = auth.uid() and b.user_id = other);
$$;

create function public.add_book_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.book_members values (new.id, new.owner_id, 'owner');
  return new;
end $$;
create trigger on_book_created after insert on public.books
  for each row execute function public.add_book_owner();

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles values
    (new.id, new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'avatar_url');
  insert into public.books (name, owner_id) values ('ส่วนตัว', new.id);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create function public.accept_invite(invite uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare i public.book_invites;
begin
  delete from public.book_invites
   where id = invite and email = lower(auth.jwt()->>'email') and expires_at > now()
  returning * into i;
  if not found then raise exception 'invite not found or expired'; end if;
  insert into public.book_members values (i.book_id, auth.uid(), i.role)
  on conflict do nothing;
  return i.book_id;
end $$;

-- สร้างงวดอัตโนมัติ งวดสุดท้ายรับเศษสตางค์
create function public.generate_payments() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare per numeric(12,2) := trunc(new.total_amount / new.months, 2);
begin
  insert into public.installment_payments (plan_id, seq, due_date, amount)
  select new.id, n,
         (new.first_due + make_interval(months => n - 1))::date,
         case when n = new.months then new.total_amount - per * (new.months - 1) else per end
  from generate_series(1, new.months) n;
  return new;
end $$;
create trigger on_plan_created after insert on public.installment_plans
  for each row execute function public.generate_payments();

-- กดจ่ายงวด = สร้างรายจ่าย + ผูกงวด ใน transaction เดียว
create function public.pay_installment(payment uuid, book uuid, paid_on date) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare p record; tx uuid;
begin
  select ip.amount, ip.seq, ip.transaction_id, pl.title, pl.months into p
    from public.installment_payments ip
    join public.installment_plans pl on pl.id = ip.plan_id
   where ip.id = payment for update of ip;
  if not found then raise exception 'payment not found'; end if;
  if p.transaction_id is not null then raise exception 'already paid'; end if;
  insert into public.transactions (book_id, kind, amount, occurred_on, note)
  values (book, 'expense', p.amount, paid_on, format('%s งวด %s/%s', p.title, p.seq, p.months))
  returning id into tx;
  update public.installment_payments set transaction_id = tx where id = payment;
  return tx;
end $$;

-- ---------- Row Level Security ----------
alter table public.profiles             enable row level security;
alter table public.books                enable row level security;
alter table public.book_members         enable row level security;
alter table public.book_invites         enable row level security;
alter table public.categories           enable row level security;
alter table public.transactions         enable row level security;
alter table public.ot_settings          enable row level security;
alter table public.ot_entries           enable row level security;
alter table public.installment_plans    enable row level security;
alter table public.installment_payments enable row level security;

create policy p_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.shares_book_with(id));
create policy p_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy b_read on public.books for select to authenticated
  using (owner_id = auth.uid() or public.has_book_role(id, '{owner,editor,viewer}'));
create policy b_insert on public.books for insert to authenticated
  with check (owner_id = auth.uid());
create policy b_update on public.books for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy b_delete on public.books for delete to authenticated
  using (owner_id = auth.uid());

create policy m_read on public.book_members for select to authenticated
  using (public.has_book_role(book_id, '{owner,editor,viewer}'));
create policy m_update on public.book_members for update to authenticated
  using (public.has_book_role(book_id, '{owner}') and role <> 'owner')
  with check (role in ('editor','viewer'));
create policy m_delete on public.book_members for delete to authenticated
  using (role <> 'owner' and (user_id = auth.uid() or public.has_book_role(book_id, '{owner}')));

create policy i_owner on public.book_invites for all to authenticated
  using (public.has_book_role(book_id, '{owner}'))
  with check (public.has_book_role(book_id, '{owner}'));
create policy i_invitee on public.book_invites for select to authenticated
  using (email = lower(auth.jwt()->>'email'));

create policy c_read on public.categories for select to authenticated
  using (public.has_book_role(book_id, '{owner,editor,viewer}'));
create policy c_write on public.categories for all to authenticated
  using (public.has_book_role(book_id, '{owner,editor}'))
  with check (public.has_book_role(book_id, '{owner,editor}'));

create policy t_read on public.transactions for select to authenticated
  using (public.has_book_role(book_id, '{owner,editor,viewer}'));
create policy t_insert on public.transactions for insert to authenticated
  with check (created_by = auth.uid() and public.has_book_role(book_id, '{owner,editor}'));
create policy t_update on public.transactions for update to authenticated
  using (public.has_book_role(book_id, '{owner,editor}'))
  with check (public.has_book_role(book_id, '{owner,editor}'));
create policy t_delete on public.transactions for delete to authenticated
  using (public.has_book_role(book_id, '{owner,editor}'));

create policy os_own on public.ot_settings for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy ot_own on public.ot_entries for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy ip_own on public.installment_plans for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy pay_own on public.installment_payments for all to authenticated
  using (exists (select 1 from public.installment_plans pl where pl.id = plan_id and pl.user_id = auth.uid()))
  with check (exists (select 1 from public.installment_plans pl where pl.id = plan_id and pl.user_id = auth.uid()));

-- ---------- Grants สำหรับ Data API ----------
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
-- จำกัดคอลัมน์ที่แก้ได้ กันการย้ายสมาชิก/รายการข้ามสมุด
revoke update on public.book_members, public.transactions from authenticated;
grant update (role) on public.book_members to authenticated;
grant update (kind, category_id, amount, occurred_on, note) on public.transactions to authenticated;
