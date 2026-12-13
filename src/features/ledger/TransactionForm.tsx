import { useRef, useState, type FormEvent } from 'react'
import { parseAmount } from '../../lib/money'
import { todayBangkok } from '../../lib/date'
import type { Category, Kind, Transaction } from '../../lib/types'
import { DatePickerField } from '../layout/DateTimeFields'
import type { TransactionInput } from './api'

interface Props {
  categories: Category[]
  editing: Transaction | null
  onSave: (input: TransactionInput) => Promise<boolean>
  onCancel: () => void
  onAddCategory: (name: string, kind: Kind) => Promise<Category | null>
}

const AMOUNT_PRESETS = ['50', '100', '200', '500', '1000'] as const

/** parent ใส่ key={`${bookId}:${editing?.id ?? 'new'}`} เพื่อ reset state เมื่อสลับสมุดหรือรายการ */
export default function TransactionForm({ categories, editing, onSave, onCancel, onAddCategory }: Props) {
  const [kind, setKind] = useState<Kind>(editing?.kind ?? 'expense')
  const [amount, setAmount] = useState(editing ? String(editing.amount) : '')
  const [date, setDate] = useState(editing?.occurred_on ?? todayBangkok())
  const [categoryId, setCategoryId] = useState(editing?.category_id ?? '')
  const [note, setNote] = useState(editing?.note ?? '')
  const [invalid, setInvalid] = useState('')
  const [busy, setBusy] = useState(false)
  const [addingCatOpen, setAddingCatOpen] = useState(false)
  const [newCatName, setNewCatName] = useState('')
  const [addingCat, setAddingCat] = useState(false)
  const kindRef = useRef<Kind>(kind)
  kindRef.current = kind

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy || addingCat) return
    const value = parseAmount(amount)
    if (value === null) return setInvalid('จำนวนเงินต้องมากกว่า 0 และมีทศนิยมไม่เกิน 2 ตำแหน่ง')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setInvalid('กรุณาเลือกวันที่ให้ถูกต้อง')
    setInvalid('')
    setBusy(true)
    try {
      const ok = await onSave({
        kind, amount: value, occurred_on: date,
        category_id: categoryId || null, note: note.trim() || null,
      })
      if (ok && !editing) {
        setAmount('')
        setNote('')
      }
    } finally {
      setBusy(false)
    }
  }

  async function submitNewCategory() {
    if (busy || addingCat) return
    const name = newCatName.trim()
    if (!name) return setInvalid('กรุณากรอกชื่อหมวดหมู่ใหม่')
    const requestedKind = kind
    setInvalid('')
    setAddingCat(true)
    try {
      const created = await onAddCategory(name, requestedKind)
      if (created && kindRef.current === requestedKind) {
        setCategoryId(created.id)
        setNewCatName('')
        setAddingCatOpen(false)
      }
    } finally {
      setAddingCat(false)
    }
  }

  const kindCategories = categories.filter((c) => c.kind === kind)

  return (
    <form onSubmit={submit} className="card form">
      <div className="form-title">
        <h2>{editing ? 'แก้ไขรายการ' : 'บันทึกรายการ'}</h2>
        {editing && <span className="badge">กำลังแก้ไข</span>}
      </div>

      <div className="segmented" role="group" aria-label="ประเภท">
        {(['expense', 'income'] as const).map((k) => (
          <button
            type="button"
            key={k}
            data-kind={k}
            aria-pressed={kind === k}
            disabled={busy}
            onClick={() => {
              setKind(k)
              setCategoryId('')
              setAddingCatOpen(false)
              setNewCatName('')
            }}
          >
            {k === 'expense' ? 'รายจ่าย' : 'รายรับ'}
          </button>
        ))}
      </div>

      <label>จำนวนเงิน (บาท)
        <span className="amount-input-wrap">
          <span className="amount-prefix" aria-hidden="true">฿</span>
          <input
            className="input-base"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0.00"
            disabled={busy}
            required
          />
        </span>
      </label>

      {!editing && (
        <div className="preset-row tx-amount-presets" role="group" aria-label="เลือกจำนวนเงินด่วน">
          {AMOUNT_PRESETS.map((v) => (
            <button
              type="button"
              key={v}
              className={`btn-chip ${amount === v ? 'active' : ''}`}
              aria-pressed={amount === v}
              disabled={busy}
              onClick={() => setAmount(v)}
            >
              ฿{Number(v).toLocaleString('en-US')}
            </button>
          ))}
        </div>
      )}

      <div className="form-row-2">
        <DatePickerField label="วันที่" value={date} onChange={setDate} disabled={busy} required />

        <label>หมวดหมู่
          <span className="row">
            <select
              className="select-base"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              disabled={busy}
            >
              <option value="">ไม่ระบุ</option>
              {kindCategories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <button
              type="button"
              className="btn-outline btn-sm"
              disabled={busy || addingCat}
              aria-expanded={addingCatOpen}
              onClick={() => {
                setAddingCatOpen((v) => !v)
                setInvalid('')
              }}
            >
              {addingCatOpen ? 'ปิด' : '+ หมวด'}
            </button>
          </span>
        </label>
      </div>

      {addingCatOpen && (
        <div className="tx-inline-cat">
          <input
            className="input-base"
            aria-label={`ชื่อหมวด${kind === 'expense' ? 'รายจ่าย' : 'รายรับ'}ใหม่`}
            value={newCatName}
            onChange={(e) => setNewCatName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void submitNewCategory()
              }
            }}
            placeholder={`เพิ่มหมวด${kind === 'expense' ? 'รายจ่าย' : 'รายรับ'}ใหม่…`}
            maxLength={50}
            disabled={addingCat}
          />
          <button
            type="button"
            className="btn-primary btn-sm"
            disabled={addingCat || !newCatName.trim()}
            onClick={() => void submitNewCategory()}
          >
            {addingCat ? 'กำลังเพิ่ม…' : 'เพิ่ม'}
          </button>
        </div>
      )}

      <label>บันทึกเพิ่มเติม
        <input
          className="input-base"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="เช่น ค่าเดินทาง, ค่าอาหาร…"
          maxLength={200}
          disabled={busy}
        />
      </label>

      {invalid && <p className="error-banner" role="alert">{invalid}</p>}

      <div className="row">
        <button className="btn-primary full" disabled={busy || addingCat}>
          {busy
            ? 'กำลังบันทึก…'
            : editing
              ? 'บันทึกการแก้ไข'
              : kind === 'expense'
                ? 'เพิ่มรายจ่าย'
                : 'เพิ่มรายรับ'}
        </button>
        {editing && (
          <button type="button" className="btn-outline" disabled={busy} onClick={onCancel}>ยกเลิก</button>
        )}
      </div>
    </form>
  )
}
