import { useState, type FormEvent } from 'react'
import { parseAmount } from '../../lib/money'
import { todayBangkok } from '../../lib/date'
import type { Category, Kind, Transaction } from '../../lib/types'
import type { TransactionInput } from './api'

interface Props {
  categories: Category[]
  editing: Transaction | null
  onSave: (input: TransactionInput) => Promise<boolean>
  onCancel: () => void
  onAddCategory: (name: string, kind: Kind) => Promise<Category | null>
}

/** parent ใส่ key={editing?.id} เพื่อ reset state เมื่อสลับรายการ */
export default function TransactionForm({ categories, editing, onSave, onCancel, onAddCategory }: Props) {
  const [kind, setKind] = useState<Kind>(editing?.kind ?? 'expense')
  const [amount, setAmount] = useState(editing ? String(editing.amount) : '')
  const [date, setDate] = useState(editing?.occurred_on ?? todayBangkok())
  const [categoryId, setCategoryId] = useState(editing?.category_id ?? '')
  const [note, setNote] = useState(editing?.note ?? '')
  const [invalid, setInvalid] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const value = parseAmount(amount)
    if (value === null) return setInvalid('จำนวนเงินต้องมากกว่า 0 และมีทศนิยมไม่เกิน 2 ตำแหน่ง')
    setInvalid('')
    setBusy(true)
    const ok = await onSave({
      kind, amount: value, occurred_on: date,
      category_id: categoryId || null, note: note.trim() || null,
    })
    setBusy(false)
    if (ok && !editing) {
      setAmount('')
      setNote('')
    }
  }

  async function newCategory() {
    const name = window.prompt('ชื่อหมวดหมู่ใหม่')?.trim()
    if (!name) return
    const created = await onAddCategory(name, kind)
    if (created) setCategoryId(created.id)
  }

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
            onClick={() => { setKind(k); setCategoryId('') }}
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
            required
          />
        </span>
      </label>

      <div className="form-row-2">
        <label>วันที่
          <input
            className="input-base"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            required
          />
        </label>

        <label>หมวดหมู่
          <span className="row">
            <select
              className="select-base"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
            >
              <option value="">ไม่ระบุ</option>
              {categories.filter((c) => c.kind === kind).map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <button type="button" className="btn-outline" onClick={newCategory}>+ หมวด</button>
          </span>
        </label>
      </div>

      <label>บันทึกเพิ่มเติม
        <input
          className="input-base"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="เช่น ค่าเดินทาง, ค่าอาหาร…"
          maxLength={200}
        />
      </label>

      {invalid && <p className="error-banner" role="alert">{invalid}</p>}

      <div className="row">
        <button className="btn-primary full" disabled={busy}>
          {busy ? 'กำลังบันทึก…' : editing ? 'บันทึกการแก้ไข' : 'เพิ่มรายการ'}
        </button>
        {editing && (
          <button type="button" className="btn-outline" onClick={onCancel}>ยกเลิก</button>
        )}
      </div>
    </form>
  )
}
