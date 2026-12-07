import type { BookRole } from './types.ts'

const UUID_RE = /^\/invite\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export const PENDING_INVITE_STORAGE_KEY = 'ot_finance_pending_invite'

/** ดึง UUID ของคำเชิญจาก pathname `/invite/:id` (ไม่ตรงรูปแบบคืน null) */
export function extractInviteIdFromPath(pathname: string): string | null {
  const m = UUID_RE.exec(pathname.trim())
  return m ? m[1].toLowerCase() : null
}

/** แปลงอีเมลคำเชิญเป็นตัวพิมพ์เล็กและตรวจรูปแบบพื้นฐาน (ต้องตรงกับ check email = lower(email) ใน DB) */
export function normalizeInviteEmail(raw: string): string | null {
  const clean = raw.trim().toLowerCase()
  if (!clean || !EMAIL_RE.test(clean)) return null
  return clean
}

export function canEditBook(role: BookRole | null | undefined): boolean {
  return role === 'owner' || role === 'editor'
}

export const ROLE_LABEL: Record<BookRole, string> = {
  owner: 'เจ้าของสมุด (Owner)',
  editor: 'ผู้แก้ไข (Editor)',
  viewer: 'อ่านอย่างเดียว (Viewer)',
}

export function formatInviteError(rawMessage: string, currentEmail?: string): string {
  if (/invite not found or expired/i.test(rawMessage)) {
    const emailHint = currentEmail ? ` (${currentEmail})` : ''
    return `ลิงก์คำเชิญนี้ไม่พบ หมดอายุแล้ว ถูกใช้งานไปแล้ว หรืออีเมลคำเชิญไม่ตรงกับบัญชี Google ของคุณ${emailHint}`
  }
  if (/duplicate key|unique constraint/i.test(rawMessage)) {
    return 'อีเมลนี้มีคำเชิญค้างอยู่ในสมุดนี้แล้ว'
  }
  return rawMessage
}
