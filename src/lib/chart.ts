export interface ChartPoint {
  x: number
  y: number
}

export interface AxisScale {
  max: number
  ticks: number[]
}

/** คำนวณสเกลแกน Y ให้เป็นเลขกลมอ่านง่าย (เช่น 0, 10k, 20k, 30k, 40k, 50k) */
export function niceAxisScale(rawMax: number, tickCount = 5): AxisScale {
  const safeCount = Math.max(2, Math.trunc(tickCount))
  if (!Number.isFinite(rawMax) || rawMax <= 0) {
    const step = 10000
    return {
      max: step * 4,
      ticks: [0, 10000, 20000, 30000, 40000],
    }
  }

  const roughStep = rawMax / safeCount
  const mag = 10 ** Math.floor(Math.log10(roughStep))
  const norm = roughStep / mag
  let niceNorm: number
  if (norm <= 1) niceNorm = 1
  else if (norm <= 2) niceNorm = 2
  else if (norm <= 2.5) niceNorm = 2.5
  else if (norm <= 5) niceNorm = 5
  else niceNorm = 10

  const step = niceNorm * mag
  const max = Math.ceil(rawMax / step) * step
  const actualCount = Math.max(1, Math.round(max / step))
  const ticks = Array.from({ length: actualCount + 1 }, (_, i) => Math.round(i * step * 100) / 100)
  return { max, ticks }
}

/** ฟอร์แมตป้ายตัวเลขแกน Y แบบกระชับ เช่น 0, 5k, 25k, 1.2M */
export function formatAxisTick(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '0'
  const abs = Math.abs(value)
  const sign = value < 0 ? '−' : ''
  if (abs >= 1_000_000) {
    const m = abs / 1_000_000
    return `${sign}${Number.isInteger(m) ? m : m.toFixed(1)}M`
  }
  if (abs >= 1_000) {
    const k = abs / 1_000
    return `${sign}${Number.isInteger(k) ? k : Number(k.toFixed(1))}k`
  }
  return `${sign}${Math.round(abs).toLocaleString('en-US')}`
}

function fmt(n: number): string {
  return Number(n.toFixed(2)).toString()
}

/**
 * สร้าง SVG path แบบ Monotone Cubic Hermite Spline (Fritsch-Carlson)
 * ให้เส้นโค้งลื่นไหลและไม่เด้งเกินค่าสูงสุด/ต่ำสุด (เช่น ไม่มุดต่ำกว่าแกน 0)
 */
export function buildMonotonePath(points: ChartPoint[]): string {
  const n = points.length
  if (n === 0) return ''
  if (n === 1) return `M ${fmt(points[0].x)} ${fmt(points[0].y)}`
  if (n === 2) {
    return `M ${fmt(points[0].x)} ${fmt(points[0].y)} L ${fmt(points[1].x)} ${fmt(points[1].y)}`
  }

  const dx: number[] = []
  const dy: number[] = []
  const slopes: number[] = []
  for (let i = 0; i < n - 1; i++) {
    const dxi = points[i + 1].x - points[i].x
    const dyi = points[i + 1].y - points[i].y
    dx.push(dxi)
    dy.push(dyi)
    slopes.push(dxi === 0 ? 0 : dyi / dxi)
  }

  const tangents = new Array<number>(n)
  tangents[0] = slopes[0]
  tangents[n - 1] = slopes[n - 2]
  for (let i = 1; i < n - 1; i++) {
    const m0 = slopes[i - 1]
    const m1 = slopes[i]
    if (m0 * m1 <= 0) {
      tangents[i] = 0
    } else {
      const w1 = dx[i - 1] + 2 * dx[i]
      const w2 = 2 * dx[i - 1] + dx[i]
      tangents[i] = (w1 + w2) / (w1 / m0 + w2 / m1)
    }
  }

  for (let i = 0; i < n - 1; i++) {
    const m = slopes[i]
    if (m === 0) {
      tangents[i] = 0
      tangents[i + 1] = 0
      continue
    }
    const a = tangents[i] / m
    const b = tangents[i + 1] / m
    const sumSq = a * a + b * b
    if (sumSq > 9) {
      const tau = 3 / Math.sqrt(sumSq)
      tangents[i] = tau * a * m
      tangents[i + 1] = tau * b * m
    }
  }

  let d = `M ${fmt(points[0].x)} ${fmt(points[0].y)}`
  for (let i = 0; i < n - 1; i++) {
    const p0 = points[i]
    const p1 = points[i + 1]
    const seg = dx[i] / 3
    const cp1x = p0.x + seg
    const cp1y = p0.y + tangents[i] * seg
    const cp2x = p1.x - seg
    const cp2y = p1.y - tangents[i + 1] * seg
    d += ` C ${fmt(cp1x)} ${fmt(cp1y)}, ${fmt(cp2x)} ${fmt(cp2y)}, ${fmt(p1.x)} ${fmt(p1.y)}`
  }
  return d
}

/** สร้าง SVG closed area path สำหรับไล่เฉดสีใต้เส้นโค้ง */
export function buildAreaPath(points: ChartPoint[], baselineY: number): string {
  if (points.length < 2) return ''
  const line = buildMonotonePath(points)
  const first = points[0]
  const last = points[points.length - 1]
  return `${line} L ${fmt(last.x)} ${fmt(baselineY)} L ${fmt(first.x)} ${fmt(baselineY)} Z`
}
