import { NAV_ITEMS, type TabId } from './nav'
import { NavIcon } from './NavIcon'

interface Props {
  active: TabId
  onSelect: (tab: TabId) => void
}

export default function BottomNav({ active, onSelect }: Props) {
  return (
    <nav className="bottom-nav" aria-label="เมนูนำทางมือถือ">
      <div className="bottom-nav-track">
        {NAV_ITEMS.map((item) => {
          const isActive = active === item.id
          return (
            <button
              type="button"
              key={item.id}
              onClick={() => onSelect(item.id)}
              className={`bottom-nav-item ${isActive ? 'active' : ''}`}
              aria-current={isActive ? 'page' : undefined}
            >
              <span className="bottom-nav-pill">
                <NavIcon id={item.id} />
              </span>
              <span className="bottom-nav-label">{item.label}</span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}
