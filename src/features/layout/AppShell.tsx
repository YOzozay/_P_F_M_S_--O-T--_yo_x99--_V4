import { useEffect, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { formatInviteError, PENDING_INVITE_STORAGE_KEY } from '../../lib/sharing'
import { supabase } from '../../lib/supabase'
import InstallmentsPage from '../installments/InstallmentsPage'
import Ledger from '../ledger/Ledger'
import OtPage from '../ot/OtPage'
import SettingsPage from '../settings/SettingsPage'
import { acceptInvite } from '../sharing/api'
import BottomNav from './BottomNav'
import ErrorBoundary from './ErrorBoundary'
import { NAV_ITEMS, type TabId } from './nav'
import Sidebar from './Sidebar'
import ThemeToggle from './ThemeToggle'

const DASHBOARD_PLACEHOLDER = {
  title: 'ภาพรวมการเงิน (Dashboard)',
  phase: 'Phase 5',
  detail: 'สรุปรายรับ–รายจ่ายประจำเดือน, ยอด OT รอบปัจจุบัน, อัตรา Burn Rate และงวดผ่อนชำระที่ใกล้ถึงกำหนด',
}

// กัน React StrictMode ยิง accept_invite ซ้ำ (เพราะคำเชิญถูกลบหลังใช้ครั้งแรก)
const inflightInvites = new Map<string, Promise<string>>()
function acceptInviteOnce(inviteId: string): Promise<string> {
  const existing = inflightInvites.get(inviteId)
  if (existing) return existing
  const promise = acceptInvite(inviteId).finally(() => inflightInvites.delete(inviteId))
  inflightInvites.set(inviteId, promise)
  return promise
}

interface Props {
  user: User
  pendingInviteId: string | null
  onInviteHandled: () => void
}

export default function AppShell({ user, pendingInviteId, onInviteHandled }: Props) {
  const [tab, setTab] = useState<TabId>('ledger')
  const [activeBookId, setActiveBookId] = useState('')
  const [booksVersion, setBooksVersion] = useState(0)
  const [inviteStatus, setInviteStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const current = NAV_ITEMS.find((item) => item.id === tab)!
  const email = user.email ?? ''
  const signOut = () => { void supabase.auth.signOut() }

  useEffect(() => {
    if (!pendingInviteId) return
    let active = true
    localStorage.removeItem(PENDING_INVITE_STORAGE_KEY)
    if (window.location.pathname.startsWith('/invite/')) {
      window.history.replaceState({}, '', '/')
    }

    acceptInviteOnce(pendingInviteId)
      .then((bookId) => {
        if (!active) return
        setActiveBookId(bookId)
        setBooksVersion((v) => v + 1)
        setTab('ledger')
        setInviteStatus({ kind: 'ok', text: 'ตอบรับคำเชิญและเปิดสมุดบัญชีที่แชร์เรียบร้อยแล้ว' })
        onInviteHandled()
      })
      .catch((e) => {
        if (!active) return
        const msg = e instanceof Error ? e.message : String(e)
        setInviteStatus({ kind: 'err', text: formatInviteError(msg, email) })
        onInviteHandled()
      })
    return () => { active = false }
  }, [pendingInviteId, email, onInviteHandled])

  return (
    <div className="app-shell">
      <div className="sidebar-wrap">
        <Sidebar active={tab} onSelect={setTab} email={email} onSignOut={signOut} />
      </div>

      <div className="content-col">
        <header className="topbar">
          <div className="topbar-left">
            <div className="mobile-brand">
              <div className="brand-badge sm" aria-hidden="true">฿</div>
              <div>
                <h1 className="page-title">{current.label}</h1>
                <small className="text-muted mobile-email">{email}</small>
              </div>
            </div>
          </div>

          <div className="topbar-actions">
            <ThemeToggle />
            <button type="button" className="btn-outline mobile-only" onClick={signOut}>
              ออกจากระบบ
            </button>
          </div>
        </header>

        <main className="app-main">
          {inviteStatus && (
            <div
              className={inviteStatus.kind === 'ok' ? 'success-banner' : 'error-banner'}
              role={inviteStatus.kind === 'ok' ? 'status' : 'alert'}
              style={{ marginBottom: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}
            >
              <span>{inviteStatus.text}</span>
              <button type="button" className="btn-link" onClick={() => setInviteStatus(null)}>ปิด</button>
            </div>
          )}

          <ErrorBoundary resetKey={tab} onReset={() => setTab('ledger')}>
            {tab === 'ledger' ? (
              <Ledger
                user={user}
                activeBookId={activeBookId}
                booksVersion={booksVersion}
                onSelectBook={setActiveBookId}
                onBooksChanged={() => setBooksVersion((v) => v + 1)}
                onOpenSharing={() => setTab('settings')}
              />
            ) : tab === 'ot' ? (
              <OtPage user={user} onOpenSettings={() => setTab('settings')} />
            ) : tab === 'installments' ? (
              <InstallmentsPage user={user} />
            ) : tab === 'settings' ? (
              <SettingsPage
                userId={user.id}
                userEmail={email}
                activeBookId={activeBookId}
                booksVersion={booksVersion}
                onSelectBook={setActiveBookId}
                onOpenLedgerBook={(id) => {
                  setActiveBookId(id)
                  setTab('ledger')
                }}
                onBooksChanged={() => setBooksVersion((v) => v + 1)}
                onGoToOt={() => setTab('ot')}
              />
            ) : (
              <section className="card placeholder-card">
                <span className="badge">{DASHBOARD_PLACEHOLDER.phase}</span>
                <h2>{DASHBOARD_PLACEHOLDER.title}</h2>
                <p className="text-muted">{DASHBOARD_PLACEHOLDER.detail}</p>
                <button type="button" className="btn-primary" onClick={() => setTab('ledger')}>
                  กลับไปหน้ารายรับจ่าย
                </button>
              </section>
            )}
          </ErrorBoundary>
        </main>
      </div>

      <BottomNav active={tab} onSelect={setTab} />
    </div>
  )
}
