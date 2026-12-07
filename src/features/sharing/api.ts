import { supabase, unwrap } from '../../lib/supabase'
import type { BookInvite, BookMember, BookOption, BookRole } from '../../lib/types'

interface MemberBookJoinRow {
  role: BookRole
  books:
    | { id: string; name: string; owner_id: string; created_at: string }
    | { id: string; name: string; owner_id: string; created_at: string }[]
    | null
}

interface MemberProfileJoinRow {
  book_id: string
  user_id: string
  role: BookRole
  profiles:
    | { display_name: string | null; avatar_url: string | null }
    | { display_name: string | null; avatar_url: string | null }[]
    | null
}

/** รายชื่อสมุดทั้งหมดที่ผู้ใช้เป็นสมาชิก (ส่วนตัว + สมุดที่ได้รับแชร์) */
export async function listBooks(userId: string): Promise<BookOption[]> {
  const rows = unwrap(
    await supabase
      .from('book_members')
      .select('role, books(id, name, owner_id, created_at)')
      .eq('user_id', userId),
  ) as MemberBookJoinRow[]

  const list: (BookOption & { createdAt: string })[] = []
  for (const r of rows) {
    const b = Array.isArray(r.books) ? r.books[0] : r.books
    if (!b) continue
    list.push({
      id: b.id,
      name: b.name,
      role: r.role,
      owner_id: b.owner_id,
      createdAt: b.created_at ?? '',
    })
  }

  // Fallback เผื่อบัญชีเก่าที่ยังไม่มีสมุดส่วนตัว
  if (list.length === 0) {
    const created = unwrap(
      await supabase
        .from('books')
        .insert({ name: 'ส่วนตัว' })
        .select('id, name, owner_id')
        .single(),
    ) as { id: string; name: string; owner_id: string }
    return [{ id: created.id, name: created.name, role: 'owner', owner_id: created.owner_id }]
  }

  return list
    .sort((a, b) => {
      if (a.role !== b.role) {
        if (a.role === 'owner') return -1
        if (b.role === 'owner') return 1
        return a.role === 'editor' ? -1 : 1
      }
      return a.createdAt.localeCompare(b.createdAt)
    })
    .map(({ id, name, role, owner_id }) => ({ id, name, role, owner_id }))
}

/** สร้างสมุดใหม่ (trigger add_book_owner เพิ่มเจ้าของเป็น owner ใน book_members ให้อัตโนมัติ) */
export async function createBook(name: string): Promise<BookOption> {
  const b = unwrap(
    await supabase
      .from('books')
      .insert({ name })
      .select('id, name, owner_id')
      .single(),
  ) as { id: string; name: string; owner_id: string }
  return { id: b.id, name: b.name, role: 'owner', owner_id: b.owner_id }
}

export async function renameBook(bookId: string, name: string): Promise<void> {
  unwrap(await supabase.from('books').update({ name }).eq('id', bookId).select('id').single())
}

export async function deleteBook(bookId: string): Promise<void> {
  unwrap(await supabase.from('books').delete().eq('id', bookId).select('id').single())
}

export async function listBookMembers(bookId: string): Promise<BookMember[]> {
  const rows = unwrap(
    await supabase
      .from('book_members')
      .select('book_id, user_id, role, profiles(display_name, avatar_url)')
      .eq('book_id', bookId),
  ) as MemberProfileJoinRow[]

  const rank: Record<BookRole, number> = { owner: 0, editor: 1, viewer: 2 }
  return rows
    .map((r) => {
      const p = Array.isArray(r.profiles) ? r.profiles[0] : r.profiles
      return {
        book_id: r.book_id,
        user_id: r.user_id,
        role: r.role,
        display_name: p?.display_name ?? null,
        avatar_url: p?.avatar_url ?? null,
      }
    })
    .sort((a, b) => rank[a.role] - rank[b.role] || (a.display_name ?? '').localeCompare(b.display_name ?? '', 'th'))
}

export async function updateMemberRole(
  bookId: string,
  userId: string,
  role: 'editor' | 'viewer',
): Promise<void> {
  unwrap(
    await supabase
      .from('book_members')
      .update({ role })
      .eq('book_id', bookId)
      .eq('user_id', userId)
      .select('user_id')
      .single(),
  )
}

export async function removeOrLeaveBook(bookId: string, userId: string): Promise<void> {
  unwrap(
    await supabase
      .from('book_members')
      .delete()
      .eq('book_id', bookId)
      .eq('user_id', userId)
      .select('user_id')
      .single(),
  )
}

export async function listPendingInvites(bookId: string): Promise<BookInvite[]> {
  return unwrap(
    await supabase
      .from('book_invites')
      .select('id, book_id, email, role, expires_at')
      .eq('book_id', bookId)
      .gt('expires_at', new Date().toISOString())
      .order('expires_at', { ascending: false }),
  ) as BookInvite[]
}

/** เชิญเพื่อนด้วย Gmail (เก็บตัวพิมพ์เล็กเสมอตาม check constraint) */
export async function createInvite(
  bookId: string,
  email: string,
  role: 'editor' | 'viewer',
): Promise<BookInvite> {
  return unwrap(
    await supabase
      .from('book_invites')
      .insert({ book_id: bookId, email: email.trim().toLowerCase(), role })
      .select('id, book_id, email, role, expires_at')
      .single(),
  ) as BookInvite
}

export async function revokeInvite(inviteId: string): Promise<void> {
  unwrap(await supabase.from('book_invites').delete().eq('id', inviteId).select('id').single())
}

/** คำเชิญที่ส่งถึงอีเมลของผู้ใช้ปัจจุบันและยังไม่หมดอายุ */
export async function listMyReceivedInvites(myEmail: string): Promise<BookInvite[]> {
  const clean = myEmail.trim().toLowerCase()
  if (!clean) return []
  return unwrap(
    await supabase
      .from('book_invites')
      .select('id, book_id, email, role, expires_at')
      .eq('email', clean)
      .gt('expires_at', new Date().toISOString())
      .order('expires_at', { ascending: false }),
  ) as BookInvite[]
}

export async function acceptInvite(inviteId: string): Promise<string> {
  const { data, error } = await supabase.rpc('accept_invite', { invite: inviteId })
  if (error) throw new Error(error.message)
  return data as string
}
