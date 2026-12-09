import { NAV_ITEMS, type TabId } from './nav'
import { NavIcon } from './NavIcon'

interface Props {
  active: TabId
  onSelect: (tab: TabId) => void
  email: string
  onSignOut: () => void
  signingOut?: boolean
}

export default function Sidebar({ active, onSelect, email, onSignOut, signingOut = false }: Props) {
  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <div className="brand-badge" aria-hidden="true">฿</div>
        <div>
          <strong>OT &amp; การเงิน</strong>
          <small className="text-muted">รายรับจ่าย · OT · ผ่อนชำระ</small>
        </div>
      </div>

      <nav className="sidebar-nav" aria-label="เมนูหลัก">
        {NAV_ITEMS.map((item) => {
          const isActive = active === item.id
          return (
            <button
              type="button"
              key={item.id}
              onClick={() => onSelect(item.id)}
              className={`sidebar-link ${isActive ? 'nav-link-active' : 'nav-link-inactive'}`}
              aria-current={isActive ? 'page' : undefined}
            >
              <NavIcon id={item.id} />
              <span>{item.label}</span>
            </button>
          )
        })}
      </nav>

      <div className="sidebar-footer">
        <div className="sidebar-user">
          <small className="text-muted">บัญชีที่เข้าสู่ระบบ</small>
          <span title={email}>{email}</span>
        </div>
        <button type="button" className="btn-outline full" onClick={onSignOut} disabled={signingOut}>
          {signingOut ? 'กำลังออก…' : 'ออกจากระบบ'}
        </button>
      </div>
    </aside>
  )
}
