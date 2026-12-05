import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { configured, supabase } from './lib/supabase'
import Login from './features/auth/Login'
import AppShell from './features/layout/AppShell'

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)

  useEffect(() => {
    if (!configured) return
    // ส่ง INITIAL_SESSION ให้ทันทีหลังอ่าน session / OAuth callback เสร็จ
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  if (!configured) {
    return (
      <main className="status-page">
        <div className="card">
          <p>ยังไม่ได้ตั้งค่า: คัดลอก <code>.env.example</code> เป็น <code>.env.local</code> แล้วใส่ค่า Supabase</p>
        </div>
      </main>
    )
  }
  if (session === undefined) {
    return (
      <main className="status-page">
        <p className="text-muted">กำลังโหลด…</p>
      </main>
    )
  }
  if (!session) return <Login />
  return <AppShell key={session.user.id} user={session.user} />
}
