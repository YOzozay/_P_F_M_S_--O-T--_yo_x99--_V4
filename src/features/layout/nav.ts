export type TabId = 'dashboard' | 'ledger' | 'ot' | 'installments' | 'settings'

export interface NavItem {
  id: TabId
  label: string
  phase?: string
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'ภาพรวม' },
  { id: 'ledger', label: 'รายรับจ่าย' },
  { id: 'ot', label: 'บันทึก OT' },
  { id: 'installments', label: 'ผ่อนชำระ' },
  { id: 'settings', label: 'ตั้งค่า & แชร์' },
]
