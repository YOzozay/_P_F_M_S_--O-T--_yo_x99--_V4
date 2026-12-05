export type Kind = 'income' | 'expense'

export interface Category {
  id: string
  name: string
  kind: Kind
}

export interface Transaction {
  id: string
  kind: Kind
  category_id: string | null
  amount: number
  occurred_on: string // YYYY-MM-DD
  note: string | null
}
