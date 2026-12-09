import { useEffect, useState, type FormEvent } from 'react'
import { todayBangkok } from '../../lib/date'
import { baht, parseAmount } from '../../lib/money'
import type { SalaryHistoryItem } from '../../lib/types'
import { DatePickerField } from '../layout/DateTimeFields'
import * as api from './api'

interface Props {
  userId: string
  onLatestSalaryChanged?: (salary: number) => void
}

export default function SalaryHistoryCard({ userId, onLatestSalaryChanged }: Props) {
  const [rows, setRows] = useState<SalaryHistoryItem[]>([])
  const [effectiveDate, setEffectiveDate] = useState(todayBangkok)
  const [salary, setSalary] = useState('')
  const [note, setNote] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    api.listSalaryHistory(userId)
      .then((list) => {
        if (active) { setRows(list); setLoading(false) }
      })
      .catch((e) => {
        if (active) { setError(e instanceof Error ? e.message : String(e)); setLoading(false) }
      })
    return () => { active = false }
  }, [userId])

  async function add(e: FormEvent) {
    e.preventDefault()
    const amount = parseAmount(salary)
    if (amount === null) return setError('ฐานเงินเดือนต้องมากกว่า 0 และมีทศนิยมไม่เกิน 2 ตำแหน่ง')
    if (!effectiveDate) return setError('กรุณาเลือกวันที่เริ่มใช้')

    setError('')
    setSaving(true)
    try {
      await api.saveSalaryHistory(userId, {
        effective_date: effectiveDate,
        monthly_salary: amount,
        note: note.trim() || null,
      })
      const list = await api.listSalaryHistory(userId)
      setRows(list)
      setSalary('')
      setNote('')

      const today = todayBangkok()
      const latestActive = list.find((item) => item.effective_date <= today)
      if (latestActive && latestActive.effective_date === effectiveDate) {
        onLatestSalaryChanged?.(Number(latestActive.monthly_salary))
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  async function remove(id: string) {
    if (deletingId) return
    if (!window.confirm('ลบประวัติเงินเดือนนี้?')) return
    setError('')
    setDeletingId(id)
    try {
      await api.deleteSalaryHistory(id)
      setRows((list) => list.filter((item) => item.id !== id))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <section className="card settings-form">
      <div>
        <h2>ประวัติเงินเดือน</h2>
        <small className="text-muted">
          ระบบเลือกฐานที่มีผล ณ วันสิ้นรอบบิลให้อัตโนมัติ
        </small>
      </div>

      <form onSubmit={add} className="salary-form">
        <div className="form-row-2">
          <DatePickerField
            label="วันที่เริ่มใช้"
            value={effectiveDate}
            onChange={setEffectiveDate}
            required
          />

          <label>ฐานเงินเดือน (฿)
            <span className="amount-input-wrap">
              <span className="amount-prefix" aria-hidden="true">฿</span>
              <input
                className="input-base"
                inputMode="decimal"
                value={salary}
                onChange={(e) => setSalary(e.target.value)}
                placeholder="18304"
                required
              />
            </span>
          </label>
        </div>

        <div className="row">
          <input
            className="input-base"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="หมายเหตุ (ถ้ามี)"
            aria-label="หมายเหตุประวัติเงินเดือน"
            maxLength={120}
          />
          <button type="submit" className="btn-primary" disabled={saving}>
            {saving ? 'บันทึก…' : '+ เพิ่ม'}
          </button>
        </div>
      </form>

      {error && <p className="error-banner" role="alert">{error}</p>}

      {loading ? (
        <p className="text-muted">กำลังโหลด…</p>
      ) : rows.length === 0 ? (
        <small className="text-muted">ยังไม่มีประวัติ (ใช้เงินเดือนฐานจากตั้งค่า)</small>
      ) : (
        <div className="card-overflow">
          <ul className="tx-list">
            {rows.map((item) => (
              <li key={item.id} className="salary-row">
                <div>
                  <b>{item.effective_date}</b>
                  {item.note && <small className="text-muted"> · {item.note}</small>}
                </div>
                <strong className="income">฿{baht(Number(item.monthly_salary))}</strong>
                <button
                  type="button"
                  className="btn-danger"
                  disabled={deletingId !== null}
                  onClick={() => void remove(item.id)}
                >
                  {deletingId === item.id ? 'กำลังลบ…' : 'ลบ'}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
