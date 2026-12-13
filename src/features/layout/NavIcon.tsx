import type { ReactNode } from 'react'
import { Clock3, CreditCard, LayoutGrid, SlidersHorizontal, Wallet } from 'lucide-react'
import type { TabId } from './nav'

export function NavIcon({ id }: { id: TabId }): ReactNode {
  const props = { size: 18, strokeWidth: 1.85, 'aria-hidden': true as const }
  switch (id) {
    case 'dashboard':
      return <LayoutGrid {...props} />
    case 'ledger':
      return <Wallet {...props} />
    case 'ot':
      return <Clock3 {...props} />
    case 'installments':
      return <CreditCard {...props} />
    case 'settings':
      return <SlidersHorizontal {...props} />
  }
}
