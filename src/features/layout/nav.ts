export type TabId = 'dashboard' | 'ledger' | 'ot' | 'installments' | 'settings'

export interface NavItem {
  id: TabId
  label: string
  phase?: string
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'ภาพรวม', phase: 'เฟส 5' },
  { id: 'ledger', label: 'รายรับจ่าย' },
  { id: 'ot', label: 'บันทึก OT', phase: 'เฟส 2' },
  { id: 'installments', label: 'ผ่อนชำระ', phase: 'เฟส 3' },
  { id: 'settings', label: 'แชร์ & ตั้งค่า', phase: 'เฟส 2/4' },
]
