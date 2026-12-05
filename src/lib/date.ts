/** วันที่วันนี้ตามเวลาไทย รูปแบบ YYYY-MM-DD */
export const todayBangkok = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now)

/** 'YYYY-MM' -> ช่วง [from, to) สำหรับ query */
export function monthRange(month: string) {
  const [y, m] = month.split('-').map(Number)
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
  return { from: `${month}-01`, to: `${next}-01` }
}
