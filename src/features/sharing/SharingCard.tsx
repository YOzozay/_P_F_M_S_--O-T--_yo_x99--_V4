import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { formatInviteError, normalizeInviteEmail, ROLE_LABEL } from '../../lib/sharing'
import type { BookInvite, BookMember, BookOption } from '../../lib/types'
import * as api from './api'

interface Props {
  userId: string
  userEmail: string
  activeBookId: string
  booksVersion: number
  onSelectBook: (bookId: string) => void
  onOpenLedgerBook: (bookId: string) => void
  onBooksChanged: () => void
}

export default function SharingCard({
  userId,
  userEmail,
  activeBookId,
  booksVersion,
  onSelectBook,
  onOpenLedgerBook,
  onBooksChanged,
}: Props) {
  const [books, setBooks] = useState<BookOption[]>([])
  const [selectedBookId, setSelectedBookId] = useState(activeBookId)
  const [members, setMembers] = useState<BookMember[]>([])
  const [invites, setInvites] = useState<BookInvite[]>([])
  const [myInvites, setMyInvites] = useState<BookInvite[]>([])

  const [newBookOpen, setNewBookOpen] = useState(false)
  const [newBookName, setNewBookName] = useState('')
  const [renaming, setRenaming] = useState(false)
  const [renameText, setRenameText] = useState('')

  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRole, setInviteRole] = useState<'editor' | 'viewer'>('editor')

  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const listReq = useRef(0)
  const detailReq = useRef(0)
  const fail = (e: unknown) => setError(formatInviteError(e instanceof Error ? e.message : String(e), userEmail))

  const loadBooksAndReceived = useCallback(async (preferBookId?: string) => {
    const mine = ++listReq.current
    setLoading(true)
    try {
      const [bookRows, received] = await Promise.all([
        api.listBooks(userId),
        api.listMyReceivedInvites(userEmail),
      ])
      if (mine !== listReq.current) return
      setBooks(bookRows)
      setMyInvites(received)
      setSelectedBookId((prev) => {
        const candidate = preferBookId || prev || activeBookId
        if (candidate && bookRows.some((b) => b.id === candidate)) return candidate
        return bookRows[0]?.id ?? ''
      })
      setError('')
    } catch (e) {
      if (mine === listReq.current) fail(e)
    } finally {
      if (mine === listReq.current) setLoading(false)
    }
  }, [userId, userEmail, activeBookId, booksVersion])

  useEffect(() => {
    void loadBooksAndReceived()
  }, [loadBooksAndReceived])

  const selectedBook = books.find((b) => b.id === selectedBookId) ?? null
  const isOwner = selectedBook?.role === 'owner'
  const ownedBooksCount = books.filter((b) => b.role === 'owner').length
  const canDeleteSelected = Boolean(isOwner && ownedBooksCount > 1)

  const loadBookDetails = useCallback(async () => {
    if (!selectedBook) {
      setMembers([])
      setInvites([])
      return
    }
    const mine = ++detailReq.current
    try {
      const [mRows, iRows] = await Promise.all([
        api.listBookMembers(selectedBook.id),
        selectedBook.role === 'owner' ? api.listPendingInvites(selectedBook.id) : Promise.resolve([]),
      ])
      if (mine !== detailReq.current) return
      setMembers(mRows)
      setInvites(iRows)
    } catch (e) {
      if (mine === detailReq.current) fail(e)
    }
  }, [selectedBook?.id, selectedBook?.role])

  useEffect(() => {
    void loadBookDetails()
  }, [loadBookDetails])

  async function handleCreateBook(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const clean = newBookName.trim()
    if (!clean) return setError('กรุณากรอกชื่อสมุดบัญชี')
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const created = await api.createBook(clean)
      setNewBookName('')
      setNewBookOpen(false)
      setNotice(`สร้างสมุด "${created.name}" แล้ว`)
      onSelectBook(created.id)
      onBooksChanged()
      await loadBooksAndReceived(created.id)
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  async function handleRenameBook(e: FormEvent) {
    e.preventDefault()
    if (busy || !selectedBook || !isOwner) return
    const clean = renameText.trim()
    if (!clean) return setError('ชื่อสมุดบัญชีต้องไม่ว่าง')
    setBusy(true)
    setError('')
    try {
      await api.renameBook(selectedBook.id, clean)
      setRenaming(false)
      setNotice(`เปลี่ยนชื่อสมุดเป็น "${clean}" แล้ว`)
      onBooksChanged()
      await loadBooksAndReceived(selectedBook.id)
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteBook() {
    if (busy || !selectedBook || !isOwner) return
    if (ownedBooksCount <= 1) {
      return setError('ต้องมีสมุดบัญชีที่คุณเป็นเจ้าของอย่างน้อย 1 เล่ม')
    }
    if (!window.confirm(`ลบสมุด "${selectedBook.name}"?\nรายการและหมวดหมู่ทั้งหมดในสมุดนี้จะถูกลบถาวร`)) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await api.deleteBook(selectedBook.id)
      setNotice(`ลบสมุด "${selectedBook.name}" แล้ว`)
      const fallbackBook = books.find((b) => b.id !== selectedBook.id)
      if (selectedBook.id === activeBookId && fallbackBook) {
        onSelectBook(fallbackBook.id)
      }
      onBooksChanged()
      await loadBooksAndReceived()
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  async function handleInvite(e: FormEvent) {
    e.preventDefault()
    if (busy || !selectedBook || !isOwner) return
    const cleanEmail = normalizeInviteEmail(inviteEmail)
    if (!cleanEmail) return setError('กรุณากรอกอีเมล Gmail ที่ถูกต้อง')
    if (cleanEmail === userEmail.trim().toLowerCase()) {
      return setError('ไม่ต้องเชิญอีเมลของตัวเอง')
    }

    setBusy(true)
    setError('')
    setNotice('')
    try {
      const created = await api.createInvite(selectedBook.id, cleanEmail, inviteRole)
      setInviteEmail('')
      setNotice(`สร้างคำเชิญถึง ${created.email} แล้ว — คัดลอกลิงก์ด้านล่างส่งให้เพื่อนได้เลย`)
      await loadBookDetails()
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  async function handleRoleChange(memberUserId: string, role: 'editor' | 'viewer') {
    if (busy || !selectedBook || !isOwner) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await api.updateMemberRole(selectedBook.id, memberUserId, role)
      setNotice('อัปเดตสิทธิ์สมาชิกแล้ว')
      await loadBookDetails()
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  async function handleRemoveOrLeave(member: BookMember) {
    if (busy || !selectedBook) return
    const isSelf = member.user_id === userId
    const label = member.display_name || (isSelf ? 'คุณ' : 'สมาชิกคนนี้')
    const msg = isSelf
      ? `ออกจากสมุด "${selectedBook.name}"? คุณจะไม่เห็นรายการในสมุดนี้อีกจนกว่าจะได้รับเชิญใหม่`
      : `นำ "${label}" ออกจากสมุด "${selectedBook.name}"?`
    if (!window.confirm(msg)) return

    setBusy(true)
    setError('')
    setNotice('')
    try {
      await api.removeOrLeaveBook(selectedBook.id, member.user_id)
      if (isSelf) {
        setNotice(`ออกจากสมุด "${selectedBook.name}" แล้ว`)
        const fallbackBook = books.find((b) => b.id !== selectedBook.id)
        if (selectedBook.id === activeBookId && fallbackBook) {
          onSelectBook(fallbackBook.id)
        }
        onBooksChanged()
        await loadBooksAndReceived()
      } else {
        setNotice(`นำสมาชิกออกจากสมุดแล้ว`)
        await loadBookDetails()
      }
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  async function handleRevokeInvite(inv: BookInvite) {
    if (busy || !isOwner) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await api.revokeInvite(inv.id)
      setNotice(`ยกเลิกคำเชิญ ${inv.email} แล้ว`)
      await loadBookDetails()
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  async function handleCopyInvite(inviteId: string) {
    const url = `${window.location.origin}/invite/${inviteId}`
    try {
      await navigator.clipboard.writeText(url)
      setNotice(`คัดลอกลิงก์คำเชิญแล้ว: ${url}`)
    } catch {
      setNotice(`ลิงก์คำเชิญ: ${url}`)
    }
  }

  async function handleAcceptReceived(inviteId: string) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const bookId = await api.acceptInvite(inviteId)
      setNotice('เข้าร่วมสมุดบัญชีที่ได้รับเชิญเรียบร้อยแล้ว')
      onSelectBook(bookId)
      onBooksChanged()
      await loadBooksAndReceived(bookId)
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card sharing-card" aria-label="จัดการสมุดบัญชีและการแชร์">
      <div className="form-title">
        <div>
          <h2>สมุดบัญชี &amp; การแชร์กับเพื่อน</h2>
          <small className="text-muted">แชร์เฉพาะสมุดที่เลือก (OT และผ่อนชำระยังเป็นส่วนตัวเสมอ)</small>
        </div>
        <button
          type="button"
          className="btn-outline btn-sm"
          onClick={() => { setNewBookOpen((v) => !v); setError('') }}
        >
          {newBookOpen ? 'ปิด' : '+ สร้างสมุดใหม่'}
        </button>
      </div>

      {myInvites.length > 0 && (
        <div className="invite-received-box">
          <strong>คำเชิญที่ส่งถึงคุณ ({myInvites.length})</strong>
          <ul className="sharing-list">
            {myInvites.map((inv) => (
              <li key={inv.id} className="sharing-row">
                <div>
                  <span className="badge">{ROLE_LABEL[inv.role]}</span>
                  <small className="text-muted"> หมดอายุ {inv.expires_at.slice(0, 10)}</small>
                </div>
                <button
                  type="button"
                  className="btn-primary btn-sm"
                  disabled={busy}
                  onClick={() => void handleAcceptReceived(inv.id)}
                >
                  ตอบรับคำเชิญ
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {newBookOpen && (
        <form onSubmit={handleCreateBook} className="sharing-subform">
          <input
            className="input-base"
            value={newBookName}
            onChange={(e) => setNewBookName(e.target.value)}
            placeholder="ชื่อสมุดใหม่ เช่น ทริปเชียงใหม่, ค่าบ้าน…"
            maxLength={80}
            required
          />
          <button type="submit" className="btn-primary btn-sm" disabled={busy}>
            {busy ? 'กำลังสร้าง…' : 'สร้างสมุด'}
          </button>
        </form>
      )}

      {error && <p className="error-banner" role="alert">{error}</p>}
      {notice && <p className="success-banner" role="status">{notice}</p>}

      {loading && books.length === 0 ? (
        <p className="text-muted">กำลังโหลดรายชื่อสมุด…</p>
      ) : selectedBook ? (
        <>
          <div className="sharing-book-bar">
            <label>เลือกสมุดที่จะจัดการ
              <select
                className="select-base"
                value={selectedBook.id}
                disabled={busy}
                onChange={(e) => {
                  setSelectedBookId(e.target.value)
                  onSelectBook(e.target.value)
                  setRenaming(false)
                }}
              >
                {books.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} — {ROLE_LABEL[b.role]}
                  </option>
                ))}
              </select>
            </label>

            <div className="row wrap">
              <button
                type="button"
                className="btn-outline btn-sm"
                disabled={busy}
                onClick={() => onOpenLedgerBook(selectedBook.id)}
              >
                เปิดสมุดนี้
              </button>
              {isOwner && !renaming && (
                <>
                  <button
                    type="button"
                    className="btn-link"
                    disabled={busy}
                    onClick={() => { setRenaming(true); setRenameText(selectedBook.name) }}
                  >
                    เปลี่ยนชื่อ
                  </button>
                  {canDeleteSelected && (
                    <button type="button" className="btn-danger" disabled={busy} onClick={() => void handleDeleteBook()}>
                      ลบสมุด
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {renaming && (
            <form onSubmit={handleRenameBook} className="sharing-subform">
              <input
                className="input-base"
                aria-label="แก้ไขชื่อสมุดบัญชี"
                value={renameText}
                disabled={busy}
                onChange={(e) => setRenameText(e.target.value)}
                maxLength={80}
                required
              />
              <button type="submit" className="btn-primary btn-sm" disabled={busy}>บันทึก</button>
              <button type="button" className="btn-outline btn-sm" disabled={busy} onClick={() => setRenaming(false)}>ยกเลิก</button>
            </form>
          )}

          <div className="sharing-section">
            <h3>สมาชิก ({members.length} คน)</h3>
            <ul className="sharing-list">
              {members.map((m) => {
                const isSelf = m.user_id === userId
                return (
                  <li key={m.user_id} className="sharing-row">
                    <div className="sharing-member-info">
                      <strong>
                        {m.display_name || (isSelf ? 'คุณ' : 'สมาชิก')}
                        {isSelf && m.display_name ? ' (คุณ)' : ''}
                      </strong>
                      <small className="text-muted">{ROLE_LABEL[m.role]}</small>
                    </div>
                    <div className="row wrap">
                      {isOwner && m.role !== 'owner' && (
                        <select
                          className="select-base select-sm"
                          aria-label={`สิทธิ์ของ ${m.display_name ?? 'สมาชิก'}`}
                          value={m.role}
                          disabled={busy}
                          onChange={(e) => void handleRoleChange(m.user_id, e.target.value as 'editor' | 'viewer')}
                        >
                          <option value="editor">Editor (แก้ไขได้)</option>
                          <option value="viewer">Viewer (อ่านเท่านั้น)</option>
                        </select>
                      )}
                      {m.role !== 'owner' && (isOwner || isSelf) && (
                        <button
                          type="button"
                          className="btn-danger"
                          disabled={busy}
                          onClick={() => void handleRemoveOrLeave(m)}
                        >
                          {isSelf ? 'ออกจากสมุด' : 'นำออก'}
                        </button>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>

          {isOwner && (
            <div className="sharing-section">
              <h3>เชิญเพื่อนทาง Gmail</h3>
              <form onSubmit={handleInvite} className="sharing-invite-form">
                <input
                  className="input-base"
                  type="email"
                  value={inviteEmail}
                  disabled={busy}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="friend@gmail.com"
                  required
                />
                <div className="row">
                  <select
                    className="select-base"
                    aria-label="สิทธิ์ผู้ได้รับเชิญ"
                    value={inviteRole}
                    disabled={busy}
                    onChange={(e) => setInviteRole(e.target.value as 'editor' | 'viewer')}
                  >
                    <option value="editor">Editor (เพิ่ม/แก้/ลบรายการ)</option>
                    <option value="viewer">Viewer (ดูอย่างเดียว)</option>
                  </select>
                  <button type="submit" className="btn-primary btn-sm" disabled={busy}>
                    {busy ? 'กำลังสร้าง…' : '+ เชิญ'}
                  </button>
                </div>
              </form>

              {invites.length > 0 && (
                <ul className="sharing-list" aria-label="คำเชิญที่รอตอบรับ">
                  {invites.map((inv) => (
                    <li key={inv.id} className="sharing-row">
                      <div className="sharing-member-info">
                        <strong>{inv.email}</strong>
                        <small className="text-muted">
                          {ROLE_LABEL[inv.role]} · หมดอายุ {inv.expires_at.slice(0, 10)}
                        </small>
                      </div>
                      <div className="row wrap">
                        <button
                          type="button"
                          className="btn-outline btn-sm"
                          disabled={busy}
                          onClick={() => void handleCopyInvite(inv.id)}
                        >
                          คัดลอกลิงก์
                        </button>
                        <button
                          type="button"
                          className="btn-danger"
                          disabled={busy}
                          onClick={() => void handleRevokeInvite(inv)}
                        >
                          ยกเลิก
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </>
      ) : null}
    </section>
  )
}
