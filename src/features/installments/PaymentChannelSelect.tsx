import { useState } from 'react'
import { PAYMENT_CHANNEL_MAX_LEN, normalizePaymentChannel } from '../../lib/installments'
import type { PaymentChannel } from '../../lib/types'

interface Props {
  label?: string
  ariaLabel?: string
  value: string
  channels: PaymentChannel[]
  disabled?: boolean
  showEmptyHint?: boolean
  onChange: (value: string) => void
  onCreateChannel: (name: string) => Promise<PaymentChannel>
}

export default function PaymentChannelSelect({
  label,
  ariaLabel,
  value,
  channels,
  disabled = false,
  showEmptyHint = false,
  onChange,
  onCreateChannel,
}: Props) {
  const [addingOpen, setAddingOpen] = useState(false)
  const [newName, setNewName] = useState('')
  const [adding, setAdding] = useState(false)
  const [addErr, setAddErr] = useState('')

  const normalizedVal = normalizePaymentChannel(value) ?? ''
  const matchedChannel = normalizedVal
    ? channels.find((c) => c.name.toLowerCase() === normalizedVal.toLowerCase())
    : undefined
  const selectValue = matchedChannel ? matchedChannel.name : normalizedVal
  const hasCustomValue = Boolean(selectValue && !matchedChannel)

  async function submitNew() {
    const clean = normalizePaymentChannel(newName)
    if (!clean) return setAddErr('กรุณากรอกชื่อบัตรหรือประเภทการผ่อน')
    setAddErr('')
    setAdding(true)
    try {
      const created = await onCreateChannel(clean)
      onChange(created.name)
      setNewName('')
      setAddingOpen(false)
    } catch (err) {
      setAddErr(err instanceof Error ? err.message : String(err))
    } finally {
      setAdding(false)
    }
  }

  const selectControl = (
    <span className="row">
      <select
        className="select-base"
        aria-label={label ? undefined : (ariaLabel ?? 'ประเภทหรือบัตรที่ใช้ผ่อน')}
        value={selectValue}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled || adding}
      >
        <option value="">ไม่ระบุ</option>
        {hasCustomValue && <option value={selectValue}>{selectValue}</option>}
        {channels.map((ch) => (
          <option key={ch.id} value={ch.name}>{ch.name}</option>
        ))}
      </select>
      <button
        type="button"
        className="btn-outline btn-sm nowrap"
        disabled={disabled || adding}
        aria-expanded={addingOpen}
        onClick={() => {
          setAddingOpen((v) => !v)
          setAddErr('')
        }}
      >
        {addingOpen ? 'ปิด' : '+ บัตร'}
      </button>
    </span>
  )

  return (
    <div className="inst-channel-field">
      {label ? (
        <label>
          {label}
          {selectControl}
        </label>
      ) : (
        selectControl
      )}

      {addingOpen && (
        <div className="tx-inline-cat">
          <input
            className="input-base"
            aria-label="ชื่อบัตรหรือประเภทการผ่อนใหม่"
            value={newName}
            onChange={(e) => {
              setNewName(e.target.value)
              if (addErr) setAddErr('')
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void submitNew()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                setAddingOpen(false)
                setAddErr('')
              }
            }}
            placeholder="เช่น บัตร KBank, บัตร KTC, หักบัญชี…"
            maxLength={PAYMENT_CHANNEL_MAX_LEN}
            disabled={adding}
            autoFocus
          />
          <button
            type="button"
            className="btn-primary btn-sm nowrap"
            disabled={adding || !newName.trim()}
            onClick={() => void submitNew()}
          >
            {adding ? 'กำลังเพิ่ม…' : 'เพิ่ม'}
          </button>
        </div>
      )}

      {addErr && (
        <small className="channel-inline-err" role="alert">
          {addErr}
        </small>
      )}

      {showEmptyHint && channels.length === 0 && !addingOpen && (
        <small className="text-muted">
          ยังไม่มีบัตรที่บันทึก — กด &quot;+ บัตร&quot; เพื่อเพิ่มชื่อบัตรของตัวเองได้ทันที
        </small>
      )}
    </div>
  )
}
