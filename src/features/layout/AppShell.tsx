import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { formatInviteError, PENDING_INVITE_STORAGE_KEY } from '../../lib/sharing'
import { supabase } from '../../lib/supabase'
import { acceptInvite } from '../sharing/api'
import BottomNav from './BottomNav'
import ErrorBoundary from './ErrorBoundary'
import { NAV_ITEMS, type TabId } from './nav'
import Sidebar from './Sidebar'
import ThemeToggle from './ThemeToggle'

const DashboardPage = lazy(() => import('../dashboard/DashboardPage'))
const InstallmentsPage = lazy(() => import('../installments/InstallmentsPage'))
const Ledger = lazy(() => import('../ledger/Ledger'))
const OtPage = lazy(() => import('../ot/OtPage'))
const SettingsPage = lazy(() => import('../settings/SettingsPage'))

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
  const [tab, setTab] = useState<TabId>('dashboard')
  const [activeBookId, setActiveBookId] = useState('')
  const [booksVersion, setBooksVersion] = useState(0)
  const [inviteStatus, setInviteStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const [signingOut, setSigningOut] = useState(false)
  const [signOutError, setSignOutError] = useState('')
  const onInviteHandledRef = useRef(onInviteHandled)
  onInviteHandledRef.current = onInviteHandled

  const current = NAV_ITEMS.find((item) => item.id === tab)!
  const email = user.email ?? ''
  const signOut = async () => {
    if (signingOut) return
    setSignOutError('')
    setSigningOut(true)
    try {
      const { error } = await supabase.auth.signOut()
      if (error) setSignOutError(error.message)
    } catch (err) {
      setSignOutError(err instanceof Error ? err.message : String(err))
    } finally {
      setSigningOut(false)
    }
  }

  useEffect(() => {
    if (!pendingInviteId) return
    let active = true
    try {
      localStorage.removeItem(PENDING_INVITE_STORAGE_KEY)
    } catch {
      /* ignore storage errors */
    }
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
        onInviteHandledRef.current()
      })
      .catch((e) => {
        if (!active) return
        const msg = e instanceof Error ? e.message : String(e)
        setInviteStatus({ kind: 'err', text: formatInviteError(msg, email) })
        onInviteHandledRef.current()
      })
    return () => { active = false }
  }, [pendingInviteId, email])

  return (
    <div className="app-shell">
      <div className="sidebar-wrap">
        <Sidebar active={tab} onSelect={setTab} email={email} onSignOut={signOut} signingOut={signingOut} />
      </div>

      <div className="content-col">
        <header className="topbar-bar">
          <div className="topbar">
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
              <button
                type="button"
                className="btn-outline mobile-only"
                onClick={signOut}
                disabled={signingOut}
              >
                {signingOut ? 'กำลังออก…' : 'ออกจากระบบ'}
              </button>
            </div>
          </div>
        </header>

        <main className="app-main">
          {signOutError && (
            <div
              className="error-banner"
              role="alert"
              style={{ marginBottom: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}
            >
              <span>ออกจากระบบไม่สำเร็จ: {signOutError}</span>
              <button
                type="button"
                className="btn-link"
                aria-label="ปิดข้อความแจ้งเตือนออกจากระบบ"
                onClick={() => setSignOutError('')}
              >
                ปิด
              </button>
            </div>
          )}
          {inviteStatus && (
            <div
              className={inviteStatus.kind === 'ok' ? 'success-banner' : 'error-banner'}
              role={inviteStatus.kind === 'ok' ? 'status' : 'alert'}
              style={{ marginBottom: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}
            >
              <span>{inviteStatus.text}</span>
              <button
                type="button"
                className="btn-link"
                aria-label="ปิดข้อความแจ้งเตือนคำเชิญ"
                onClick={() => setInviteStatus(null)}
              >
                ปิด
              </button>
            </div>
          )}

          <ErrorBoundary resetKey={tab} onReset={() => setTab('dashboard')}>
            <Suspense fallback={<div className="card empty-state" role="status"><p>กำลังโหลดหน้า…</p></div>}>
              {tab === 'dashboard' ? (
                <DashboardPage
                  user={user}
                  activeBookId={activeBookId}
                  booksVersion={booksVersion}
                  onSelectBook={setActiveBookId}
                  onNavigate={setTab}
                />
              ) : tab === 'ledger' ? (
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
              ) : (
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
              )}
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>

      <BottomNav active={tab} onSelect={setTab} />
    </div>
  )
}
