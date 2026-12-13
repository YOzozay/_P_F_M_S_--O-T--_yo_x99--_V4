import { useCallback, useEffect, useState } from 'react'
import { MantineProvider } from '@mantine/core'
import { DatesProvider } from '@mantine/dates'
import type { Session } from '@supabase/supabase-js'
import { Toaster } from 'sonner'
import { configured, supabase } from './lib/supabase'
import { extractInviteIdFromPath, PENDING_INVITE_STORAGE_KEY } from './lib/sharing'
import Login from './features/auth/Login'
import AppShell from './features/layout/AppShell'
import ErrorBoundary from './features/layout/ErrorBoundary'
import { ThemeContext, type ThemeMode } from './features/layout/theme'

function initialTheme(): ThemeMode {
  if (typeof document !== 'undefined' && document.documentElement.classList.contains('dark')) {
    return 'dark'
  }
  return 'light'
}

function capturePendingInvite(): string | null {
  if (typeof window === 'undefined') return null
  const fromPath = extractInviteIdFromPath(window.location.pathname)
  if (fromPath) {
    try {
      localStorage.setItem(PENDING_INVITE_STORAGE_KEY, fromPath)
    } catch {
      /* ignore storage errors */
    }
    return fromPath
  }
  try {
    return localStorage.getItem(PENDING_INVITE_STORAGE_KEY)
  } catch {
    return null
  }
}

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [pendingInviteId, setPendingInviteId] = useState<string | null>(capturePendingInvite)
  const [theme, setTheme] = useState<ThemeMode>(initialTheme)

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', theme === 'dark' ? '#0a0a0a' : '#ffffff')
    try {
      localStorage.setItem('theme', theme)
    } catch {
      /* ignore storage errors */
    }
  }, [theme])

  useEffect(() => {
    if (!configured) return
    // ส่ง INITIAL_SESSION ให้ทันทีหลังอ่าน session / OAuth callback เสร็จ
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
  const handleInviteDone = useCallback(() => setPendingInviteId(null), [])

  let body
  if (!configured) {
    body = (
      <main className="status-page">
        <div className="card">
          <p>ยังไม่ได้ตั้งค่า: คัดลอก <code>.env.example</code> เป็น <code>.env.local</code> แล้วใส่ค่า Supabase</p>
        </div>
      </main>
    )
  } else if (session === undefined) {
    body = (
      <main className="status-page">
        <div className="card" role="status" aria-live="polite">
          <p className="text-muted" style={{ margin: 0 }}>กำลังโหลด…</p>
        </div>
      </main>
    )
  } else if (!session) {
    body = <Login hasPendingInvite={Boolean(pendingInviteId)} />
  } else {
    body = (
      <ErrorBoundary
        resetKey={session.user.id}
        fullPage
        onSignOut={() => { void supabase.auth.signOut() }}
      >
        <AppShell
          key={session.user.id}
          user={session.user}
          pendingInviteId={pendingInviteId}
          onInviteHandled={handleInviteDone}
        />
      </ErrorBoundary>
    )
  }

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme }}>
      <MantineProvider
        forceColorScheme={theme}
        theme={{
          fontFamily: "'Noto Sans Thai', system-ui, -apple-system, sans-serif",
          primaryColor: 'blue',
          primaryShade: { light: 7, dark: 8 },
          defaultRadius: 'md',
        }}
      >
        <DatesProvider settings={{ locale: 'th', firstDayOfWeek: 0 }}>
          {body}
          <Toaster
            richColors
            theme={theme}
            position="top-right"
            toastOptions={{ style: { fontFamily: 'var(--font-sans)' } }}
          />
        </DatesProvider>
      </MantineProvider>
    </ThemeContext.Provider>
  )
}
