import { useCallback, useEffect, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { todayBangkok } from '../../lib/date'
import { baht, summarize } from '../../lib/money'
import type { Category, Kind, Transaction } from '../../lib/types'
import * as api from './api'
import TransactionForm from './TransactionForm'

export default function Ledger({ user }: { user: User }) {
  const [bookId, setBookId] = useState('')
  const [month, setMonth] = useState(() => todayBangkok().slice(0, 7))
  const [filter, setFilter] = useState('')
  const [categories, setCategories] = useState<Category[]>([])
  const [rows, setRows] = useState<Transaction[]>([])
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState<Transaction | null>(null)
  const [error, setError] = useState('')
  const request = useRef(0)

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e))

  useEffect(() => {
    let active = true
    api.getPersonalBookId(user.id)
      .then(async (id) => {
        const cats = await api.listCategories(id)
        if (active) { setCategories(cats); setBookId(id) }
      })
      .catch((e) => { if (active) { fail(e); setLoading(false) } })
    return () => { active = false }
  }, [user.id])

  const reload = useCallback(async () => {
    if (!bookId) return
    const mine = ++request.current // ทิ้งผลลัพธ์เก่าเมื่อเปลี่ยนเดือนเร็ว ๆ
    setLoading(true)
    try {
      const data = await api.listTransactions(bookId, month)
      if (mine === request.current) { setRows(data); setError('') }
    } catch (e) {
      if (mine === request.current) { setRows([]); fail(e) }
    } finally {
      if (mine === request.current) setLoading(false)
    }
  }, [bookId, month])

  // reload ล่าสุดเสมอ แม้เปลี่ยนเดือนระหว่างกำลังบันทึก
  const latestReload = useRef(reload)
  latestReload.current = reload
  useEffect(() => { reload() }, [reload])

  async function run(action: () => Promise<unknown>) {
    try {
      await action()
      setError('')
      await latestReload.current()
      return true
    } catch (e) {
      fail(e)
      return false
    }
  }

  const nameOf = (id: string | null) => categories.find((c) => c.id === id)?.name ?? 'ไม่ระบุ'
  const total = summarize(rows)
  const shown = filter ? rows.filter((r) => (r.category_id ?? 'none') === filter) : rows
  const shownTotal = summarize(shown)

  return (
    <div className="ledger-page">
      <section className="ledger-top" aria-label="สรุปเดือนนี้">
        <label className="card month-card">เดือน
          <input
            className="input-base"
            type="month"
            value={month}
            onChange={(e) => {
              if (!e.target.value) return
              setMonth(e.target.value); setRows([]); setEditing(null); setLoading(true)
            }}
          />
        </label>

        <div className="summary">
          <div className="card summary-card">
            <span className="summary-label"><i className="dot in" aria-hidden="true" />รายรับ</span>
            <strong className="income">{baht(total.income)}</strong>
          </div>
          <div className="card summary-card">
            <span className="summary-label"><i className="dot out" aria-hidden="true" />รายจ่าย</span>
            <strong className="expense">{baht(total.expense)}</strong>
          </div>
          <div className="card summary-card">
            <span className="summary-label"><i className="dot bal" aria-hidden="true" />คงเหลือ</span>
            <strong>{baht(total.balance)}</strong>
          </div>
        </div>
      </section>

      {error && <p className="error-banner" role="alert">เกิดข้อผิดพลาด: {error}</p>}

      <section className="ledger-grid">
        {bookId && (
          <div className="ledger-form-col">
            <TransactionForm
              key={editing?.id ?? 'new'}
              categories={categories}
              editing={editing}
              onCancel={() => setEditing(null)}
              onSave={async (input) => {
                const ok = await run(() => api.saveTransaction(bookId, input, editing?.id))
                if (ok) {
                  setEditing(null)
                  setMonth(input.occurred_on.slice(0, 7)) // พาไปเดือนของรายการที่เพิ่งบันทึก
                }
                return ok
              }}
              onAddCategory={async (name, kind: Kind) => {
                try {
                  const c = await api.addCategory(bookId, name, kind)
                  setCategories((list) => [...list, c].sort((a, b) => a.name.localeCompare(b.name, 'th')))
                  setError('')
                  return c
                } catch (e) {
                  fail(e)
                  return null
                }
              }}
            />
          </div>
        )}

        <div className="ledger-list-col">
          <div className="ledger-list-header">
            <h2>รายการ ({shown.length})</h2>
            <label>กรองหมวดหมู่
              <select className="select-base" value={filter} onChange={(e) => setFilter(e.target.value)}>
                <option value="">ทั้งหมด</option>
                <option value="none">ไม่ระบุ</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name} ({c.kind === 'income' ? 'รับ' : 'จ่าย'})</option>
                ))}
              </select>
            </label>
          </div>

          <div className="card-overflow">
            <div className="tx-table-head" aria-hidden="true">
              <span>วันที่</span>
              <span>หมวดหมู่ / บันทึก</span>
              <span className="right">จำนวนเงิน</span>
              <span className="right">จัดการ</span>
            </div>

            {loading ? (
              <div className="empty-state"><p>กำลังโหลดข้อมูล…</p></div>
            ) : shown.length === 0 ? (
              <div className="empty-state">
                <strong>ยังไม่มีรายการ</strong>
                <small>เพิ่มรายรับหรือรายจ่ายในเดือนนี้ได้จากฟอร์ม</small>
              </div>
            ) : (
              <>
                <ul className="tx-list">
                  {shown.map((r) => (
                    <li key={r.id} className="tx-row">
                      <span className="tx-date text-muted">{r.occurred_on}</span>
                      <div className="tx-main">
                        <span className={`tx-icon ${r.kind}`} aria-hidden="true">
                          {r.kind === 'income' ? '+' : '−'}
                        </span>
                        <div className="tx-meta">
                          <b>{nameOf(r.category_id)}</b>
                          <small className="text-muted">
                            <span className="mobile-date">{r.occurred_on}{r.note ? ' · ' : ''}</span>
                            {r.note ?? ''}
                          </small>
                        </div>
                      </div>
                      <strong className={`tx-amount ${r.kind}`}>
                        {r.kind === 'income' ? '+' : '−'}{baht(Number(r.amount))}
                      </strong>
                      <div className="row tx-actions">
                        <button
                          type="button"
                          className="btn-link"
                          onClick={() => {
                            setEditing(r)
                            if (window.innerWidth < 1120) window.scrollTo({ top: 0, behavior: 'smooth' })
                          }}
                        >
                          แก้ไข
                        </button>
                        <button
                          type="button"
                          className="btn-danger"
                          onClick={() => {
                            if (!window.confirm('ลบรายการนี้?')) return
                            if (editing?.id === r.id) setEditing(null)
                            run(() => api.deleteTransaction(r.id))
                          }}
                        >
                          ลบ
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>

                <div className="table-footer">
                  <span className="text-muted">ยอดสุทธิตามตัวกรอง ({shown.length} รายการ)</span>
                  <strong className={shownTotal.balance >= 0 ? 'income' : 'expense'}>
                    {shownTotal.balance > 0 ? '+' : shownTotal.balance < 0 ? '−' : ''}
                    {baht(Math.abs(shownTotal.balance))}
                  </strong>
                </div>
              </>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}
