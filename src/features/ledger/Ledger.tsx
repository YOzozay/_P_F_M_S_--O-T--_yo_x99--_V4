import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import type { User } from '@supabase/supabase-js'
import { todayBangkok } from '../../lib/date'
import { baht, formatBaht, formatBahtSigned, summarize, toSatang } from '../../lib/money'
import { canEditBook, ROLE_LABEL } from '../../lib/sharing'
import type { BookOption, Category, Kind, Transaction } from '../../lib/types'
import { MonthPickerField } from '../layout/DateTimeFields'
import * as otApi from '../ot/api'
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

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))

export default function Ledger({
  user,
  activeBookId,
  booksVersion,
  onSelectBook,
  onBooksChanged,
  onOpenSharing,
}: Props) {
  const [books, setBooks] = useState<BookOption[]>([])
  const [booksLoading, setBooksLoading] = useState(true)
  const [booksError, setBooksError] = useState('')
  const [month, setMonth] = useState(() => todayBangkok().slice(0, 7))
  const [filter, setFilter] = useState('')
  const [categories, setCategories] = useState<Category[]>([])
  const [rows, setRows] = useState<Transaction[]>([])
  const [hasMultipleMembers, setHasMultipleMembers] = useState(false)
  const [metaLoading, setMetaLoading] = useState(false)
  const [metaLoadedBookId, setMetaLoadedBookId] = useState('')
  const [metaError, setMetaError] = useState('')
  const [txLoading, setTxLoading] = useState(false)
  const [txLoadedKey, setTxLoadedKey] = useState('')
  const [txError, setTxError] = useState('')
  const [actionError, setActionError] = useState('')
  const [newBookOpen, setNewBookOpen] = useState(false)
  const [newBookName, setNewBookName] = useState('')
  const [creatingBook, setCreatingBook] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [editing, setEditing] = useState<Transaction | null>(null)
  const [includeAutoSalary, setIncludeAutoSalary] = useState(true)
  const [cyclePayroll, setCyclePayroll] = useState<otApi.CyclePayrollSnapshot | null>(null)
  const [payrollError, setPayrollError] = useState('')
  const bookReq = useRef(0)
  const metaReq = useRef(0)
  const payrollReq = useRef(0)
  const request = useRef(0)
  const formColRef = useRef<HTMLDivElement>(null)
  const activeBookIdRef = useRef(activeBookId)
  activeBookIdRef.current = activeBookId
  const onSelectBookRef = useRef(onSelectBook)
  onSelectBookRef.current = onSelectBook
  const hasBooksRef = useRef(false)
  hasBooksRef.current = books.length > 0

  useEffect(() => {
    const mine = ++bookReq.current
    if (!hasBooksRef.current) setBooksLoading(true)
    sharingApi.listBooks(user.id)
      .then((list) => {
        if (mine !== bookReq.current) return
        setBooks(list)
        setBooksError('')
        const curId = activeBookIdRef.current
        if ((!curId || !list.some((b) => b.id === curId)) && list[0]) {
          onSelectBookRef.current(list[0].id)
        }
      })
      .catch((e) => { if (mine === bookReq.current) setBooksError(errMsg(e)) })
      .finally(() => { if (mine === bookReq.current) setBooksLoading(false) })
  }, [user.id, booksVersion])

  const activeBook = books.find((b) => b.id === activeBookId) ?? books[0] ?? null
  const bookId = activeBook?.id ?? ''
  const canWrite = canEditBook(activeBook?.role)
  const isSharedBook = Boolean(activeBook) && (hasMultipleMembers || activeBook.role !== 'owner')

  useEffect(() => {
    if (!bookId) return
    const mine = ++metaReq.current
    setEditing(null)
    setFilter('')
    setCategories([])
    setHasMultipleMembers(false)
    setMetaError('')
    setActionError('')
    setMetaLoading(true)
    Promise.all([
      api.listCategories(bookId),
      sharingApi.listBookMembers(bookId),
    ])
      .then(([cats, members]) => {
        if (mine !== metaReq.current) return
        setCategories(cats)
        setHasMultipleMembers(members.length > 1)
        setMetaError('')
      })
      .catch((e) => { if (mine === metaReq.current) setMetaError(errMsg(e)) })
      .finally(() => {
        if (mine === metaReq.current) {
          setMetaLoadedBookId(bookId)
          setMetaLoading(false)
        }
      })
  }, [bookId])

  const reload = useCallback(async () => {
    if (!bookId) return
    const mine = ++request.current // ทิ้งผลลัพธ์เก่าเมื่อเปลี่ยนเดือนหรือสมุดเร็ว ๆ
    const key = `${bookId}:${month}`
    setTxLoading(true)
    try {
      const data = await api.listTransactions(bookId, month)
      if (mine === request.current) { setRows(data); setTxError('') }
    } catch (e) {
      if (mine === request.current) { setRows([]); setTxError(errMsg(e)) }
    } finally {
      if (mine === request.current) {
        setTxLoadedKey(key)
        setTxLoading(false)
      }
    }
  }, [bookId, month])

  // reload ล่าสุดเสมอ แม้เปลี่ยนเดือนระหว่างกำลังบันทึก
  const latestReload = useRef(reload)
  latestReload.current = reload
  useEffect(() => { void reload() }, [reload])

  useEffect(() => {
    if (!bookId || metaLoading || metaLoadedBookId !== bookId || isSharedBook) {
      payrollReq.current++
      setCyclePayroll(null)
      setPayrollError('')
      return
    }
    const mine = ++payrollReq.current
    otApi.loadCyclePayrollSnapshot(user.id, month)
      .then((snap) => {
        if (mine === payrollReq.current) {
          setCyclePayroll(snap)
          setPayrollError('')
        }
      })
      .catch((e) => {
        if (mine === payrollReq.current) {
          setCyclePayroll(null)
          setPayrollError(errMsg(e))
        }
      })
  }, [user.id, bookId, month, metaLoading, metaLoadedBookId, isSharedBook])

  async function handleDelete(row: Transaction) {
    if (deletingId === row.id) return
    if (!window.confirm('ลบรายการนี้?')) return
    setDeletingId(row.id)
    try {
      await api.deleteTransaction(row.id)
      setActionError('')
      if (editing?.id === row.id) setEditing(null)
      await latestReload.current()
    } catch (e) {
      setActionError(errMsg(e))
    } finally {
      setDeletingId((cur) => (cur === row.id ? null : cur))
    }
  }

  async function handleQuickCreateBook(e: FormEvent) {
    e.preventDefault()
    const clean = newBookName.trim()
    if (!clean) return setActionError('กรุณากรอกชื่อสมุดใหม่')
    setCreatingBook(true)
    setActionError('')
    try {
      const created = await sharingApi.createBook(clean)
      setBooks((list) => (list.some((b) => b.id === created.id) ? list : [...list, created]))
      setNewBookName('')
      setNewBookOpen(false)
      onBooksChanged()
      onSelectBook(created.id)
    } catch (e) {
      setActionError(errMsg(e))
    } finally {
      setCreatingBook(false)
    }
  }

  const loading =
    booksLoading ||
    (Boolean(bookId) && (metaLoading || metaLoadedBookId !== bookId || txLoading || txLoadedKey !== `${bookId}:${month}`))
  const error = Array.from(new Set([actionError, booksError, metaError, txError, payrollError].filter(Boolean))).join(' · ')
  const nameOf = (id: string | null) =>
    id ? (categories.find((c) => c.id === id)?.name ?? 'ไม่ระบุหมวด') : 'ไม่ระบุหมวด'
  const total = summarize(rows)
  const shown = filter ? rows.filter((r) => (r.category_id ?? 'none') === filter) : rows
  const shownTotal = summarize(shown)

  const autoSalaryNet = !isSharedBook && cyclePayroll?.payroll ? cyclePayroll.payroll.netIncome : 0
  const hasAutoSalary = !isSharedBook && Boolean(cyclePayroll?.payroll)
  const useAutoSalary = hasAutoSalary && includeAutoSalary
  const effectiveIncome = (toSatang(total.income) + (useAutoSalary ? toSatang(autoSalaryNet) : 0)) / 100
  const effectiveBalance = (toSatang(effectiveIncome) - toSatang(total.expense)) / 100
  const showAutoSalaryRow = useAutoSalary && filter === ''
  const footerNet = (toSatang(shownTotal.balance) + (showAutoSalaryRow ? toSatang(autoSalaryNet) : 0)) / 100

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
                onChange={(e) => {
                  const nextId = e.target.value
                  if (nextId !== bookId) {
                    setRows([])
                    setTxError('')
                    setActionError('')
                  }
                  onSelectBook(nextId)
                }}
                disabled={books.length === 0}
              >
                {books.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}{b.role !== 'owner' ? ` (${ROLE_LABEL[b.role]})` : ''}
                  </option>
                ))}
              </select>
            </label>
            <div className="row wrap">
              <button
                type="button"
                className="btn-link"
                onClick={() => {
                  setNewBookOpen((v) => !v)
                  setActionError('')
                }}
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
              if (next === month) return
              setMonth(next)
              setRows([])
              setEditing(null)
              setTxError('')
              setActionError('')
            }}
          />

          {hasAutoSalary && (
            <div className="preset-row">
              <button
                type="button"
                className={`btn-chip ${includeAutoSalary ? 'active' : ''}`}
                aria-pressed={includeAutoSalary}
                onClick={() => setIncludeAutoSalary((v) => !v)}
              >
                รวมเงินเดือน+OT อัตโนมัติ
              </button>
            </div>
          )}
        </div>

        <div className="summary">
          <div className="card summary-card">
            <span className="summary-label">
              <i className={`dot ${effectiveIncome >= 0 ? 'in' : 'out'}`} aria-hidden="true" />
              รายรับ
            </span>
            <strong className={effectiveIncome >= 0 ? 'income' : 'expense'}>
              {formatBaht(effectiveIncome)}
            </strong>
            {useAutoSalary && (
              <small className="text-muted">
                เงินเดือน+OT {formatBaht(autoSalaryNet)}{total.income > 0 ? ` + อื่น ฿${baht(total.income)}` : ''}
              </small>
            )}
          </div>
          <div className="card summary-card">
            <span className="summary-label"><i className="dot out" aria-hidden="true" />รายจ่าย</span>
            <strong className="expense">฿{baht(total.expense)}</strong>
          </div>
          <div className="card summary-card">
            <span className="summary-label"><i className="dot bal" aria-hidden="true" />คงเหลือ</span>
            <strong className={effectiveBalance >= 0 ? 'income' : 'expense'}>
              {formatBaht(effectiveBalance)}
            </strong>
            {effectiveBalance < 0 && (
              <small className="expense">ยอดที่ต้องหาเพิ่ม ฿{baht(Math.abs(effectiveBalance))}</small>
            )}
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
          <div className="ledger-form-col" ref={formColRef}>
            <TransactionForm
              key={`${bookId}:${editing?.id ?? 'new'}`}
              categories={categories}
              editing={editing}
              onCancel={() => setEditing(null)}
              onSave={async (input) => {
                const targetMonth = input.occurred_on.slice(0, 7)
                try {
                  await api.saveTransaction(bookId, input, editing?.id)
                  setActionError('')
                  setEditing(null)
                  if (targetMonth !== month) {
                    setRows([])
                    setTxError('')
                    setMonth(targetMonth) // พาไปเดือนของรายการที่เพิ่งบันทึกโดยโหลดครั้งเดียว
                  } else {
                    await latestReload.current()
                  }
                  return true
                } catch (e) {
                  setActionError(errMsg(e))
                  return false
                }
              }}
              onAddCategory={async (name, kind: Kind) => {
                try {
                  const c = await api.addCategory(bookId, name, kind)
                  setCategories((list) => [...list, c].sort((a, b) => a.name.localeCompare(b.name, 'th')))
                  setActionError('')
                  return c
                } catch (e) {
                  setActionError(errMsg(e))
                  return null
                }
              }}
            />
          </div>
        )}

        <div className="ledger-list-col">
          <div className="ledger-list-header">
            <h2>
              รายการ ({shown.length + (showAutoSalaryRow ? 1 : 0)})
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
            ) : shown.length === 0 && !showAutoSalaryRow ? (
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
                  {showAutoSalaryRow && (
                    <li className={`tx-row ${canWrite ? '' : 'is-readonly'}`}>
                      <span className="tx-date text-muted">{cyclePayroll?.range?.to ?? month}</span>
                      <div className="tx-main">
                        <span className={`tx-icon ${autoSalaryNet >= 0 ? 'income' : 'expense'}`} aria-hidden="true">
                          {autoSalaryNet >= 0 ? '+' : '−'}
                        </span>
                        <div className="tx-meta">
                          <b>เงินเดือน + OT สุทธิ (รอบ {month})</b>
                          <small className="text-muted">
                            <span className="mobile-date">{cyclePayroll?.range?.to ? `${cyclePayroll.range.to} · ` : ''}</span>
                            ดึงอัตโนมัติจากตั้งค่า/OT (ไม่ต้องกรอกเอง)
                          </small>
                        </div>
                      </div>
                      <strong className={`tx-amount ${autoSalaryNet >= 0 ? 'income' : 'expense'}`}>
                        {formatBahtSigned(autoSalaryNet)}
                      </strong>
                      {canWrite && (
                        <div className="row tx-actions">
                          <span className="badge">อัตโนมัติ</span>
                        </div>
                      )}
                    </li>
                  )}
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
                          {r.kind === 'income' ? '+' : '−'}฿{baht(Number(r.amount))}
                        </strong>
                        {canWrite && (
                          <div className="row tx-actions">
                            <button
                              type="button"
                              className="btn-link"
                              disabled={deletingId === r.id}
                              onClick={() => {
                                setEditing(r)
                                if (window.innerWidth < 1120) {
                                  formColRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                                }
                              }}
                            >
                              แก้ไข
                            </button>
                            <button
                              type="button"
                              className="btn-danger"
                              disabled={deletingId === r.id}
                              onClick={() => void handleDelete(r)}
                            >
                              {deletingId === r.id ? 'กำลังลบ…' : 'ลบ'}
                            </button>
                          </div>
                        )}
                      </li>
                    )
                  })}
                </ul>

                <div className="table-footer">
                  <span className="text-muted">
                    {showAutoSalaryRow
                      ? `ยอดสุทธิรวม (เงินเดือน+OT และ ${shown.length} รายการ)`
                      : `ยอดสุทธิตามตัวกรอง (${shown.length} รายการ)`}
                  </span>
                  <strong className={footerNet >= 0 ? 'income' : 'expense'}>
                    {formatBahtSigned(footerNet)}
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
