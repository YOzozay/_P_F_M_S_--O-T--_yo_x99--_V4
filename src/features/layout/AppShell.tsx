import { useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { supabase } from '../../lib/supabase'
import Ledger from '../ledger/Ledger'
import BottomNav from './BottomNav'
import { NAV_ITEMS, type TabId } from './nav'
import Sidebar from './Sidebar'
import ThemeToggle from './ThemeToggle'

const PLACEHOLDERS: Record<Exclude<TabId, 'ledger'>, { title: string; detail: string; phase: string }> = {
  dashboard: {
    title: 'ภาพรวมการเงิน (Dashboard)',
    phase: 'Phase 5',
    detail: 'สรุปรายรับ–รายจ่ายประจำเดือน, ยอด OT รอบปัจจุบัน, อัตรา Burn Rate และงวดผ่อนชำระที่ใกล้ถึงกำหนด',
  },
  ot: {
    title: 'บันทึก OT & คำนวณค่าล่วงเวลา',
    phase: 'Phase 2',
    detail: 'บันทึกเวลาเข้า–ออก–พักเบรก รองรับกะข้ามเที่ยงคืน คำนวณค่าจ้างตามรอบตัดเงินเดือน และส่งออก CSV',
  },
  installments: {
    title: 'ติดตามยอดผ่อนชำระ',
    phase: 'Phase 3',
    detail: 'สร้างแผนผ่อนชำระ ดูยอดคงเหลือ งวดถัดไป และกดจ่ายงวดเพื่อลงบัญชีรายจ่ายให้อัตโนมัติ',
  },
  settings: {
    title: 'แชร์สมุดบัญชี & ตั้งค่า',
    phase: 'Phase 2 & 4',
    detail: 'ตั้งค่าฐานเงินเดือน/อัตรา OT ส่วนตัว และสร้างหรือแชร์สมุดบัญชีร่วมกับเพื่อนด้วย Gmail (Owner / Editor / Viewer)',
  },
}

export default function AppShell({ user }: { user: User }) {
  const [tab, setTab] = useState<TabId>('ledger')
  const current = NAV_ITEMS.find((item) => item.id === tab)!
  const email = user.email ?? ''
  const signOut = () => { void supabase.auth.signOut() }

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
          {tab === 'ledger' ? (
            <Ledger user={user} />
          ) : (
            <section className="card placeholder-card">
              <span className="badge">{PLACEHOLDERS[tab].phase}</span>
              <h2>{PLACEHOLDERS[tab].title}</h2>
              <p className="text-muted">{PLACEHOLDERS[tab].detail}</p>
              <button type="button" className="btn-primary" onClick={() => setTab('ledger')}>
                กลับไปหน้ารายรับจ่าย
              </button>
            </section>
          )}
        </main>
      </div>

      <BottomNav active={tab} onSelect={setTab} />
    </div>
  )
}
