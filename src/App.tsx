import { useEffect, useState } from 'react'
import { MantineProvider } from '@mantine/core'
import { DatesProvider } from '@mantine/dates'
import type { Session } from '@supabase/supabase-js'
import { configured, supabase } from './lib/supabase'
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

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [theme, setTheme] = useState<ThemeMode>(initialTheme)

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    localStorage.setItem('theme', theme)
  }, [theme])

  useEffect(() => {
    if (!configured) return
    // ส่ง INITIAL_SESSION ให้ทันทีหลังอ่าน session / OAuth callback เสร็จ
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))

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
        <p className="text-muted">กำลังโหลด…</p>
      </main>
    )
  } else if (!session) {
    body = <Login />
  } else {
    body = (
      <ErrorBoundary resetKey={session.user.id}>
        <AppShell key={session.user.id} user={session.user} />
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
          defaultRadius: 'md',
        }}
      >
        <DatesProvider settings={{ locale: 'th', firstDayOfWeek: 0 }}>
          {body}
        </DatesProvider>
      </MantineProvider>
    </ThemeContext.Provider>
  )
}
