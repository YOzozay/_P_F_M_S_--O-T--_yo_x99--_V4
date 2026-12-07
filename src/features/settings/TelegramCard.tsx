import { useCallback, useEffect, useState } from 'react'
import type { BookOption } from '../../lib/types'
import { listEditableBooks } from '../installments/api'
import * as telegramApi from './telegramApi'
import type { ChatLinkState, LinkCodeState } from './telegramApi'

export default function TelegramCard({ userId }: { userId: string }) {
  const [link, setLink] = useState<ChatLinkState | null>(null)
  const [activeCode, setActiveCode] = useState<LinkCodeState | null>(null)
  const [books, setBooks] = useState<BookOption[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [status, editableBooks] = await Promise.all([
        telegramApi.getTelegramLinkStatus(userId),
        listEditableBooks(userId),
      ])
      setLink(status.link)
      setActiveCode(status.activeCode)
      setBooks(editableBooks)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [userId])

  useEffect(() => {
    void load()
  }, [load])

  async function handleGenerateCode() {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const created = await telegramApi.createTelegramLinkCode(userId)
      setActiveCode(created)
      setNotice(`สร้างรหัสแล้ว: ส่งคำสั่ง /link ${created.code} ไปหาบอท Telegram ภายใน 10 นาที`)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  async function handleCopyCommand() {
    if (!activeCode) return
    const cmd = `/link ${activeCode.code}`
    try {
      await navigator.clipboard.writeText(cmd)
      setNotice(`คัดลอกคำสั่ง ${cmd} แล้ว`)
    } catch {
      setNotice(`คำสั่ง: ${cmd}`)
    }
  }

  async function handleDefaultBookChange(bookId: string) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await telegramApi.updateTelegramDefaultBook(userId, bookId)
      setLink((prev) => (prev ? { ...prev, default_book_id: bookId } : prev))
      setNotice('เปลี่ยนสมุดบัญชีเริ่มต้นสำหรับ Telegram Bot แล้ว')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  async function handleUnlink() {
    if (!window.confirm('ยกเลิกการเชื่อมต่อ Telegram Bot กับบัญชีนี้?')) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await telegramApi.unlinkTelegram(userId)
      setLink(null)
      setNotice('ยกเลิกการเชื่อมต่อ Telegram แล้ว')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card sharing-card" aria-label="เชื่อมต่อ Telegram Bot">
      <div className="form-title">
        <div>
          <h2>บันทึกผ่านแชต (Telegram Bot)</h2>
          <small className="text-muted">
            พิมพ์สั้น ๆ เช่น "จ่าย 120 ข้าว", "โอที 2 ชม", "จ่ายงวด มือถือ" พร้อมปุ่มกดยืนยันก่อนบันทึก
          </small>
        </div>
        <span className={`due-pill ${link ? 'is-paid' : 'is-soon'}`}>
          {link ? 'เชื่อมต่อแล้ว' : 'ยังไม่เชื่อมต่อ'}
        </span>
      </div>

      {loading ? (
        <p className="text-muted">กำลังตรวจสอบสถานะ…</p>
      ) : link ? (
        <div className="stack-col">
          <div className="sharing-row">
            <div className="sharing-member-info">
              <strong>Chat ID: {link.provider_user_id}</strong>
              <small className="text-muted">เชื่อมต่อเมื่อ {link.created_at.slice(0, 10)}</small>
            </div>
            <button type="button" className="btn-danger" disabled={busy} onClick={() => void handleUnlink()}>
              ยกเลิกเชื่อมต่อ
            </button>
          </div>

          <label>สมุดเริ่มต้นเมื่อบันทึกจากแชต
            <select
              className="select-base"
              value={link.default_book_id ?? books[0]?.id ?? ''}
              disabled={busy || books.length === 0}
              onChange={(e) => void handleDefaultBookChange(e.target.value)}
            >
              {books.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}{b.role === 'editor' ? ' (แก้ไขได้)' : ''}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : (
        <div className="stack-col">
          <button
            type="button"
            className="btn-primary full"
            disabled={busy}
            onClick={() => void handleGenerateCode()}
          >
            {busy ? 'กำลังสร้างรหัส…' : activeCode ? 'สร้างรหัสเชื่อมต่อใหม่ (10 นาที)' : 'สร้างรหัสเชื่อมต่อ 6 หลัก'}
          </button>

          {activeCode && (
            <div className="invite-received-box">
              <div className="sharing-row" style={{ border: 'none', padding: 0, background: 'transparent' }}>
                <div className="sharing-member-info">
                  <strong>ส่งข้อความนี้ให้บอท Telegram:</strong>
                  <code style={{ fontSize: '1.05rem', fontWeight: 700 }}>/link {activeCode.code}</code>
                  <small className="text-muted">
                    ใช้ได้ครั้งเดียว (หมดอายุ {new Date(activeCode.expires_at).toLocaleTimeString('th-TH')})
                  </small>
                </div>
                <button type="button" className="btn-outline btn-sm" onClick={() => void handleCopyCommand()}>
                  คัดลอกคำสั่ง
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {error && <p className="error-banner" role="alert">{error}</p>}
      {notice && <p className="success-banner" role="status">{notice}</p>}

      <p className="text-muted" style={{ fontSize: '0.8rem', margin: 0 }}>
        หมายเหตุความเป็นส่วนตัว: ข้อความที่ส่งผ่านบอท Telegram จะวิ่งผ่านเซิร์ฟเวอร์ของ Telegram ซึ่งไม่ได้เข้ารหัสแบบ end-to-end (สามารถกด /undo เพื่อยกเลิกรายการล่าสุดจากบอทภายใน 24 ชม.)
      </p>
    </section>
  )
}
