import { useEffect, useRef, useState, type FormEvent } from 'react'
import { CreditCard, Plus } from 'lucide-react'
import { PAYMENT_CHANNEL_MAX_LEN, normalizePaymentChannel } from '../../lib/installments'
import type { PaymentChannel } from '../../lib/types'

interface Props {
  channels: PaymentChannel[]
  usageByKey: Map<string, number>
  onClose: () => void
  onCreate: (name: string) => Promise<PaymentChannel>
  onRename: (id: string, newName: string) => Promise<void>
  onDelete: (channel: PaymentChannel) => Promise<void>
}

export default function ManageChannelsModal({
  channels,
  usageByKey,
  onClose,
  onCreate,
  onRename,
  onDelete,
}: Props) {
  const [newName, setNewName] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editText, setEditText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const dialogRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    dialogRef.current?.focus()
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        if (editingId) {
          setEditingId(null)
          setErr('')
        } else {
          onClose()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, editingId, onClose])

  async function handleAdd(e: FormEvent) {
    e.preventDefault()
    const clean = normalizePaymentChannel(newName)
    if (!clean) return setErr('กรุณากรอกชื่อบัตรหรือประเภทการผ่อน')
    setErr('')
    setBusy(true)
    try {
      await onCreate(clean)
      setNewName('')
    } catch (error) {
      setErr(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveRename(channel: PaymentChannel) {
    const clean = normalizePaymentChannel(editText)
    if (!clean) return setErr('ชื่อบัตรหรือประเภทต้องไม่ว่าง')
    if (clean === channel.name) {
      setEditingId(null)
      setErr('')
      return
    }
    setErr('')
    setBusy(true)
    try {
      await onRename(channel.id, clean)
      setEditingId(null)
    } catch (error) {
      setErr(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  async function handleRemove(channel: PaymentChannel) {
    const count = usageByKey.get(channel.name.toLowerCase()) ?? 0
    const confirmMsg =
      count > 0
        ? `ลบบัตร "${channel.name}"?\nรายการผ่อนและบิลประจำ ${count} รายการที่ผูกอยู่จะถูกเปลี่ยนเป็น "ไม่ระบุ" (ข้อมูลรายการจะไม่ถูกลบ)`
        : `ลบบัตร "${channel.name}"?`
    if (!window.confirm(confirmMsg)) return

    setErr('')
    setBusy(true)
    try {
      await onDelete(channel)
      if (editingId === channel.id) setEditingId(null)
    } catch (error) {
      setErr(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose()
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="card modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="manage-channels-title"
      >
        <div className="channel-modal-head">
          <div className="channel-modal-head-text">
            <h2 id="manage-channels-title">จัดการบัตร / ประเภทการผ่อน</h2>
            <small className="text-muted">
              เพิ่ม เปลี่ยนชื่อ หรือลบบัตรเองได้ — เปลี่ยนชื่อแล้วจะอัปเดตรายการที่ผูกอยู่ให้อัตโนมัติ
            </small>
          </div>
          <span className="badge nowrap">{channels.length} บัตร</span>
        </div>

        <form onSubmit={handleAdd} className="tx-inline-cat">
          <input
            className="input-base"
            aria-label="ชื่อบัตรหรือประเภทการผ่อนใหม่"
            value={newName}
            onChange={(e) => {
              setNewName(e.target.value)
              if (err) setErr('')
            }}
            placeholder="เช่น บัตร KBank, บัตร KTC, SPayLater…"
            maxLength={PAYMENT_CHANNEL_MAX_LEN}
            disabled={busy}
          />
          <button
            type="submit"
            className="btn-primary btn-sm nowrap channel-add-btn"
            disabled={busy || !newName.trim()}
          >
            <Plus size={14} strokeWidth={2.2} aria-hidden="true" />
            <span>เพิ่มบัตร</span>
          </button>
        </form>

        {err && <p className="error-banner" role="alert">{err}</p>}

        {channels.length === 0 ? (
          <div className="channel-manage-empty">
            <CreditCard size={20} strokeWidth={1.8} aria-hidden="true" />
            <strong>ยังไม่มีบัตรหรือประเภทที่บันทึกไว้</strong>
            <small className="text-muted">
              พิมพ์ชื่อบัตรด้านบนแล้วกด &quot;เพิ่มบัตร&quot; เพื่อใช้เลือกตอนสร้างแผนผ่อนและกรองดูยอดแต่ละบัตร
            </small>
          </div>
        ) : (
          <ul className="channel-manage-list" aria-label="รายชื่อบัตรและประเภทการผ่อน">
            {channels.map((ch) => {
              const count = usageByKey.get(ch.name.toLowerCase()) ?? 0
              const isEditing = editingId === ch.id
              return (
                <li key={ch.id} className="channel-manage-row">
                  {isEditing ? (
                    <form
                      className="channel-rename-form"
                      onSubmit={(e) => {
                        e.preventDefault()
                        void handleSaveRename(ch)
                      }}
                    >
                      <input
                        className="input-base"
                        aria-label={`เปลี่ยนชื่อ ${ch.name}`}
                        value={editText}
                        onChange={(e) => setEditText(e.target.value)}
                        maxLength={PAYMENT_CHANNEL_MAX_LEN}
                        disabled={busy}
                        autoFocus
                      />
                      <div className="row">
                        <button
                          type="submit"
                          className="btn-primary btn-sm nowrap"
                          disabled={busy || !editText.trim()}
                        >
                          บันทึก
                        </button>
                        <button
                          type="button"
                          className="btn-outline btn-sm nowrap"
                          disabled={busy}
                          onClick={() => {
                            setEditingId(null)
                            setErr('')
                          }}
                        >
                          ยกเลิก
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <div className="channel-manage-main">
                        <CreditCard size={15} strokeWidth={2} className="channel-row-icon" aria-hidden="true" />
                        <strong className="channel-manage-name">{ch.name}</strong>
                        <span className="badge nowrap">{count} รายการ</span>
                      </div>
                      <div className="row">
                        <button
                          type="button"
                          className="btn-link btn-sm"
                          disabled={busy}
                          onClick={() => {
                            setEditingId(ch.id)
                            setEditText(ch.name)
                            setErr('')
                          }}
                        >
                          เปลี่ยนชื่อ
                        </button>
                        <button
                          type="button"
                          className="btn-danger btn-sm"
                          disabled={busy}
                          onClick={() => void handleRemove(ch)}
                        >
                          ลบ
                        </button>
                      </div>
                    </>
                  )}
                </li>
              )
            })}
          </ul>
        )}

        <div className="row">
          <button type="button" className="btn-outline full" disabled={busy} onClick={onClose}>
            ปิดหน้าต่าง
          </button>
        </div>
      </div>
    </div>
  )
}
