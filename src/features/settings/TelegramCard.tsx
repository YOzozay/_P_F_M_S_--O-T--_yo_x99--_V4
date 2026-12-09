import { useCallback, useEffect, useRef, useState } from 'react'
import type { BookOption } from '../../lib/types'
import { listEditableBooks } from '../installments/api'
import * as telegramApi from './telegramApi'
import type { ChatLinkState, LinkCodeState } from './telegramApi'

function isCodeActive(code: LinkCodeState | null): code is LinkCodeState {
  return code !== null && Date.parse(code.expires_at) > Date.now()
}

export default function TelegramCard({ userId }: { userId: string }) {
  const [link, setLink] = useState<ChatLinkState | null>(null)
  const [activeCode, setActiveCode] = useState<LinkCodeState | null>(null)
  const [books, setBooks] = useState<BookOption[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const loadReq = useRef(0)

  const load = useCallback(async (manual = false) => {
    const mine = ++loadReq.current
    setLoading(true)
    if (manual) {
      setError('')
      setNotice('')
    }
    try {
      const [status, editableBooks] = await Promise.all([
        telegramApi.getTelegramLinkStatus(userId),
        listEditableBooks(userId),
      ])
      if (mine !== loadReq.current) return
      setLink(status.link)
      setActiveCode(isCodeActive(status.activeCode) ? status.activeCode : null)
      setBooks(editableBooks)
      setError('')
      if (manual) {
        setNotice(
          status.link
            ? 'เชื่อมต่อ Telegram เรียบร้อยแล้ว'
            : 'ยังไม่ได้เชื่อมต่อ Telegram — กรุณาส่งคำสั่ง /link ให้บอทในแชตส่วนตัวแล้วกดรีเฟรชอีกครั้ง',
        )
      }
    } catch (e) {
      if (mine === loadReq.current) setError(e instanceof Error ? e.message : String(e))
    } finally {
      if (mine === loadReq.current) setLoading(false)
    }
  }, [userId])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (!activeCode) return
    const msLeft = Date.parse(activeCode.expires_at) - Date.now()
    if (msLeft <= 0) {
      setActiveCode(null)
      return
    }
    const timer = window.setTimeout(() => setActiveCode(null), msLeft + 50)
    return () => window.clearTimeout(timer)
  }, [activeCode])

  async function handleGenerateCode() {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const created = await telegramApi.createTelegramLinkCode(userId)
      setActiveCode(isCodeActive(created) ? created : null)
      setNotice(`สร้างรหัสแล้ว: ส่งคำสั่ง /link ${created.code} ไปหาบอท Telegram ในแชตส่วนตัวภายใน 10 นาที`)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  async function handleCopyCommand() {
    if (!isCodeActive(activeCode)) {
      setActiveCode(null)
      setError('รหัสเชื่อมต่อหมดอายุแล้ว กรุณาสร้างรหัสใหม่')
      return
    }
    const cmd = `/link ${activeCode.code}`
    try {
      await navigator.clipboard.writeText(cmd)
      setNotice(`คัดลอกคำสั่ง ${cmd} แล้ว`)
    } catch {
      setNotice(`คำสั่ง: ${cmd}`)
    }
  }

  async function handleDefaultBookChange(bookId: string) {
    if (busy || !bookId) return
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
    if (busy) return
    if (!window.confirm('ยกเลิกการเชื่อมต่อ Telegram Bot กับบัญชีนี้?')) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await telegramApi.unlinkTelegram(userId)
      setLink(null)
      setActiveCode(null)
      setNotice('ยกเลิกการเชื่อมต่อ Telegram แล้ว')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const validActiveCode = isCodeActive(activeCode) ? activeCode : null
  const selectedBookValid = Boolean(
    link?.default_book_id && books.some((b) => b.id === link.default_book_id),
  )

  return (
    <section className="card sharing-card" aria-label="เชื่อมต่อ Telegram Bot">
      <div className="form-title">
        <div>
          <h2>บันทึกผ่านแชต (Telegram Bot)</h2>
          <small className="text-muted">
            พิมพ์สั้น ๆ เช่น "จ่าย 120 ข้าว", "โอที 2 ชม", "จ่ายงวด มือถือ", "จ่ายบิล ค่าไฟ 1620" พร้อมปุ่มกดยืนยันก่อนบันทึก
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
              value={selectedBookValid ? link.default_book_id! : ''}
              disabled={busy || books.length === 0}
              onChange={(e) => {
                if (e.target.value) void handleDefaultBookChange(e.target.value)
              }}
            >
              {!selectedBookValid && (
                <option value="">
                  {books.length === 0 ? 'ไม่มีสมุดบัญชีที่แก้ไขได้' : 'เลือกสมุดบัญชี…'}
                </option>
              )}
              {books.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}{b.role === 'editor' ? ' (แก้ไขได้)' : ''}
                </option>
              ))}
            </select>
            {!selectedBookValid && books.length > 0 && (
              <small className="text-muted">
                สมุดเริ่มต้นเดิมไม่พร้อมใช้งาน กรุณาเลือกสมุดบัญชีใหม่
              </small>
            )}
          </label>
        </div>
      ) : (
        <div className="stack-col">
          <button
            type="button"
            className="btn-primary full"
            disabled={busy || loading}
            onClick={() => void handleGenerateCode()}
          >
            {busy ? 'กำลังสร้างรหัส…' : validActiveCode ? 'สร้างรหัสเชื่อมต่อใหม่ (10 นาที)' : 'สร้างรหัสเชื่อมต่อ 6 หลัก'}
          </button>

          {validActiveCode && (
            <div className="invite-received-box">
              <div className="sharing-row" style={{ border: 'none', padding: 0, background: 'transparent' }}>
                <div className="sharing-member-info">
                  <strong>ส่งข้อความนี้ให้บอท Telegram:</strong>
                  <code style={{ fontSize: '1.05rem', fontWeight: 700 }}>/link {validActiveCode.code}</code>
                  <small className="text-muted">
                    ใช้ได้ครั้งเดียว (หมดอายุ {new Date(validActiveCode.expires_at).toLocaleTimeString('th-TH')})
                  </small>
                </div>
                <div className="row wrap">
                  <button type="button" className="btn-outline btn-sm" disabled={busy} onClick={() => void handleCopyCommand()}>
                    คัดลอกคำสั่ง
                  </button>
                  <button type="button" className="btn-outline btn-sm" disabled={busy || loading} onClick={() => void load(true)}>
                    รีเฟรชสถานะ
                  </button>
                </div>
              </div>
            </div>
          )}

          {!validActiveCode && (
            <div className="row wrap">
              <button
                type="button"
                className="btn-outline btn-sm"
                disabled={busy || loading}
                onClick={() => void load(true)}
              >
                รีเฟรชสถานะ
              </button>
            </div>
          )}
        </div>
      )}

      {error && <p className="error-banner" role="alert">{error}</p>}
      {notice && <p className="success-banner" role="status">{notice}</p>}

      <p className="info-hint">
        ความปลอดภัย: ห้ามส่งรหัส <code>/link</code> ให้ผู้อื่น และกรุณาส่งคำสั่งกับบอทในแชตส่วนตัว (1:1) เท่านั้น ห้ามใช้ในแชตกลุ่ม
      </p>

      <p className="text-muted" style={{ fontSize: '0.8rem', margin: 0 }}>
        หมายเหตุความเป็นส่วนตัว: ข้อความที่ส่งผ่านบอท Telegram จะวิ่งผ่านเซิร์ฟเวอร์ของ Telegram ซึ่งไม่ได้เข้ารหัสแบบ end-to-end (สามารถกด /undo เพื่อยกเลิกรายการล่าสุดจากบอทภายใน 24 ชม.)
      </p>
    </section>
  )
}
