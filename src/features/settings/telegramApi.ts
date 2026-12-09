import { supabase, unwrap } from '../../lib/supabase'

export interface ChatLinkState {
  provider_user_id: string
  default_book_id: string | null
  created_at: string
}

export interface LinkCodeState {
  code: string
  expires_at: string
}

function generateCode6(): string {
  const buf = new Uint32Array(1)
  crypto.getRandomValues(buf)
  return String(100000 + (buf[0] % 900000))
}

export async function getTelegramLinkStatus(userId: string): Promise<{
  link: ChatLinkState | null
  activeCode: LinkCodeState | null
}> {
  const [linkRes, codeRes] = await Promise.all([
    supabase
      .from('chat_links')
      .select('provider_user_id,default_book_id,created_at')
      .eq('user_id', userId)
      .eq('provider', 'telegram')
      .maybeSingle(),
    supabase
      .from('link_codes')
      .select('code,expires_at')
      .eq('user_id', userId)
      .eq('provider', 'telegram')
      .is('used_at', null)
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])
  return {
    link: unwrap(linkRes) as ChatLinkState | null,
    activeCode: unwrap(codeRes) as LinkCodeState | null,
  }
}

export async function createTelegramLinkCode(userId: string): Promise<LinkCodeState> {
  const code = generateCode6()
  unwrap(
    await supabase
      .from('link_codes')
      .delete()
      .eq('user_id', userId)
      .eq('provider', 'telegram')
      .is('used_at', null),
  )

  return unwrap(
    await supabase
      .from('link_codes')
      .insert({ code, user_id: userId, provider: 'telegram' })
      .select('code,expires_at')
      .single(),
  ) as LinkCodeState
}

export async function updateTelegramDefaultBook(userId: string, bookId: string): Promise<void> {
  unwrap(
    await supabase
      .from('chat_links')
      .update({ default_book_id: bookId })
      .eq('user_id', userId)
      .eq('provider', 'telegram')
      .select('default_book_id')
      .single(),
  )
}

export async function unlinkTelegram(userId: string): Promise<void> {
  unwrap(
    await supabase
      .from('chat_links')
      .delete()
      .eq('user_id', userId)
      .eq('provider', 'telegram')
      .select('user_id')
      .single(),
  )
}
