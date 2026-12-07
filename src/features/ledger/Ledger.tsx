import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import type { User } from '@supabase/supabase-js'
import { todayBangkok } from '../../lib/date'
import { baht, summarize } from '../../lib/money'
import { canEditBook, ROLE_LABEL } from '../../lib/sharing'
import type { BookOption, Category, Kind, Transaction } from '../../lib/types'
import { MonthPickerField } from '../layout/DateTimeFields'
import * as sharingApi from '../sharing/api'
import * as api from './api'
import TransactionForm from './TransactionForm'

interface Props {
  user: User
  activeBookId: string
  booksVersion: number
  onSelectBook: (bookId: string) => void
  onBooksChanged: () => void
  onOpenSharing: () => void
}

export default function Ledger({
  user,
  activeBookId,
  booksVersion,
  onSelectBook,
  onBooksChanged,
  onOpenSharing,
}: Props) {
  const [books, setBooks] = useState<BookOption[]>([])
  const [month, setMonth] = useState(() => todayBangkok().slice(0, 7))
  const [filter, setFilter] = useState('')
  const [categories, setCategories] = useState<Category[]>([])
  const [rows, setRows] = useState<Transaction[]>([])
  const [isSharedBook, setIsSharedBook] = useState(false)
  const [newBookOpen, setNewBookOpen] = useState(false)
  const [newBookName, setNewBookName] = useState('')
  const [creatingBook, setCreatingBook] = useState(false)
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState<Transaction | null>(null)
  const [error, setError] = useState('')
  const bookReq = useRef(0)
  const metaReq = useRef(0)
  const request = useRef(0)

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e))

  useEffect(() => {
    const mine = ++bookReq.current
    sharingApi.listBooks(user.id)
      .then((list) => {
        if (mine !== bookReq.current) return
        setBooks(list)
        if (!activeBookId || !list.some((b) => b.id === activeBookId)) {
          if (list[0]) onSelectBook(list[0].id)
        }
      })
      .catch((e) => { if (mine === bookReq.current) { fail(e); setLoading(false) } })
  }, [user.id, booksVersion, activeBookId, onSelectBook])

  const activeBook = books.find((b) => b.id === activeBookId) ?? books[0] ?? null
  const bookId = activeBook?.id ?? ''
  const canWrite = canEditBook(activeBook?.role)

  useEffect(() => {
    if (!bookId) return
    const mine = ++metaReq.current
    setEditing(null)
    setFilter('')
    setCategories([])
    setRows([])
    setLoading(true)
    Promise.all([
      api.listCategories(bookId),
      sharingApi.listBookMembers(bookId),
    ])
      .then(([cats, members]) => {
        if (mine !== metaReq.current) return
        setCategories(cats)
        setIsSharedBook(members.length > 1 || activeBook?.role !== 'owner')
      })
      .catch((e) => { if (mine === metaReq.current) { fail(e); setLoading(false) } })
  }, [bookId, activeBook?.role])

  const reload = useCallback(async () => {
    if (!bookId) return
    const mine = ++request.current // ทิ้งผลลัพธ์เก่าเมื่อเปลี่ยนเดือนหรือสมุดเร็ว ๆ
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
  useEffect(() => { void reload() }, [reload])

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

  async function handleQuickCreateBook(e: FormEvent) {
    e.preventDefault()
    const clean = newBookName.trim()
    if (!clean) return setError('กรุณากรอกชื่อสมุดใหม่')
    setCreatingBook(true)
    setError('')
    try {
      const created = await sharingApi.createBook(clean)
      setNewBookName('')
      setNewBookOpen(false)
      onBooksChanged()
      onSelectBook(created.id)
    } catch (e) {
      fail(e)
    } finally {
      setCreatingBook(false)
    }
  }

  const nameOf = (id: string | null) => categories.find((c) => c.id === id)?.name ?? 'ไม่ระบุ'
  const total = summarize(rows)
  const shown = filter ? rows.filter((r) => (r.category_id ?? 'none') === filter) : rows
  const shownTotal = summarize(shown)

  return (
    <div className="ledger-page">
      <section className="ledger-top" aria-label="สรุปเดือนนี้">
        <div className="card month-card">
          <div className="book-switcher-head">
            <label>สมุดบัญชี
              <select
                className="select-base"
                aria-label="สมุดบัญชี"
                value={bookId}
                onChange={(e) => onSelectBook(e.target.value)}
                disabled={books.length === 0}
              >
                {books.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}{b.role !== 'owner' ? ` (${b.role === 'editor' ? 'แก้ไขได้' : 'อ่านอย่างเดียว'})` : ''}
                  </option>
                ))}
              </select>
            </label>
            <div className="row wrap">
              <button
                type="button"
                className="btn-link"
                onClick={() => setNewBookOpen((v) => !v)}
              >
                {newBookOpen ? 'ปิด' : '+ สมุดใหม่'}
              </button>
              <button type="button" className="btn-link" onClick={onOpenSharing}>
                แชร์ / สมาชิก →
              </button>
            </div>
          </div>

          {newBookOpen && (
            <form onSubmit={handleQuickCreateBook} className="book-quick-form">
              <input
                className="input-base"
                value={newBookName}
                onChange={(e) => setNewBookName(e.target.value)}
                placeholder="ชื่อสมุด เช่น ทริป…"
                maxLength={80}
                required
              />
              <button type="submit" className="btn-primary btn-sm" disabled={creatingBook}>
                {creatingBook ? '…' : 'สร้าง'}
              </button>
            </form>
          )}

          <MonthPickerField
            label="เดือน"
            value={month}
            onChange={(next) => {
              setMonth(next); setRows([]); setEditing(null); setLoading(true)
            }}
          />
        </div>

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

      {activeBook && !canWrite && (
        <p className="info-hint" role="status">
          สมุด "{activeBook.name}" · สิทธิ์: {ROLE_LABEL[activeBook.role]} — สามารถดูรายการได้อย่างเดียว ไม่สามารถเพิ่ม แก้ไข หรือลบรายการได้
        </p>
      )}

      {error && <p className="error-banner" role="alert">เกิดข้อผิดพลาด: {error}</p>}

      <section className={`ledger-grid ${canWrite ? '' : 'is-single'}`}>
        {bookId && canWrite && (
          <div className="ledger-form-col">
            <TransactionForm
              key={`${bookId}:${editing?.id ?? 'new'}`}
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
            <h2>
              รายการ ({shown.length})
              {activeBook && isSharedBook && (
                <span className="badge" style={{ marginLeft: 8 }}>สมุดแชร์</span>
              )}
            </h2>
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
            <div className={`tx-table-head ${canWrite ? '' : 'is-readonly'}`} aria-hidden="true">
              <span>วันที่</span>
              <span>หมวดหมู่ / บันทึก</span>
              <span className="right">จำนวนเงิน</span>
              {canWrite && <span className="right">จัดการ</span>}
            </div>

            {loading ? (
              <div className="empty-state"><p>กำลังโหลดข้อมูล…</p></div>
            ) : shown.length === 0 ? (
              <div className="empty-state">
                <strong>ยังไม่มีรายการ</strong>
                <small>
                  {canWrite
                    ? 'เพิ่มรายรับหรือรายจ่ายในเดือนนี้ได้จากฟอร์ม'
                    : 'ยังไม่มีรายการในสมุดนี้สำหรับเดือนที่เลือก'}
                </small>
              </div>
            ) : (
              <>
                <ul className="tx-list">
                  {shown.map((r) => {
                    const creatorLabel =
                      isSharedBook && r.created_by
                        ? `โดย ${r.created_by === user.id ? 'คุณ' : (r.creator_name || 'สมาชิก')}`
                        : ''
                    return (
                      <li key={r.id} className={`tx-row ${canWrite ? '' : 'is-readonly'}`}>
                        <span className="tx-date text-muted">{r.occurred_on}</span>
                        <div className="tx-main">
                          <span className={`tx-icon ${r.kind}`} aria-hidden="true">
                            {r.kind === 'income' ? '+' : '−'}
                          </span>
                          <div className="tx-meta">
                            <b>{nameOf(r.category_id)}</b>
                            <small className="text-muted">
                              <span className="mobile-date">{r.occurred_on}{r.note || creatorLabel ? ' · ' : ''}</span>
                              {r.note ?? ''}
                              {creatorLabel ? `${r.note ? ' · ' : ''}${creatorLabel}` : ''}
                            </small>
                          </div>
                        </div>
                        <strong className={`tx-amount ${r.kind}`}>
                          {r.kind === 'income' ? '+' : '−'}{baht(Number(r.amount))}
                        </strong>
                        {canWrite && (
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
                        )}
                      </li>
                    )
                  })}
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
