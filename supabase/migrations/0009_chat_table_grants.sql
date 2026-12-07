-- จำกัดสิทธิ์ตารางแชตให้แน่ชัดเหนือ default privileges ของ Supabase และเพิ่ม index ของ default_book_id
revoke all on public.chat_links, public.link_codes, public.chat_events, public.chat_drafts, public.chat_bot_logs from anon, authenticated;

grant select, delete on public.chat_links, public.link_codes, public.chat_events, public.chat_drafts, public.chat_bot_logs to authenticated;
grant insert on public.link_codes to authenticated;
grant update (default_book_id) on public.chat_links to authenticated;

create index if not exists chat_links_default_book_id_idx on public.chat_links (default_book_id);
