import { useState } from 'react'
import { signIn } from '../../lib/supabase'
import ThemeToggle from '../layout/ThemeToggle'

/** error จาก OAuth callback จะกลับมาใน query string หรือ hash */
function callbackError() {
  const q = new URLSearchParams(window.location.search)
  const h = new URLSearchParams(window.location.hash.slice(1))
  return q.get('error_description') ?? h.get('error_description') ?? ''
}

export default function Login({ hasPendingInvite = false }: { hasPendingInvite?: boolean }) {
  const [error, setError] = useState(callbackError)
  const [busy, setBusy] = useState(false)
  return (
    <main className="login-page">
      <div className="login-theme">
        <ThemeToggle />
      </div>
      <div className="card login-card">
        <div className="brand-badge lg" aria-hidden="true">฿</div>
        <div>
          <h1>OT &amp; การเงิน</h1>
          <p className="text-muted">บันทึกโอที รายรับจ่าย และผ่อนชำระในที่เดียว</p>
        </div>
        {hasPendingInvite && (
          <p className="info-hint">
            คุณเปิดลิงก์คำเชิญแชร์สมุดบัญชี — กรุณาเข้าสู่ระบบด้วย Gmail ที่ได้รับเชิญเพื่อตอบรับอัตโนมัติ
          </p>
        )}
        <button
          type="button"
          className="google-btn"
          disabled={busy}
          onClick={async () => {
            if (busy) return
            setError('')
            setBusy(true)
            try {
              const { error } = await signIn()
              if (error) setError(error.message)
            } catch (err) {
              setError(err instanceof Error ? err.message : String(err))
            } finally {
              setBusy(false)
            }
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
            <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
            <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
            <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
          </svg>
          {busy ? 'กำลังเชื่อมต่อไปยัง Google…' : 'เข้าสู่ระบบด้วย Google'}
        </button>
        {error && <p className="error-banner" role="alert">{error}</p>}
      </div>
    </main>
  )
}
