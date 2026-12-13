import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { buildAreaPath, buildMonotonePath, formatAxisTick, niceAxisScale } from '../../lib/chart'
import {
  THAI_MONTHS_SHORT,
  type AnnualCashflowPoint,
  type ChartRangePreset,
} from '../../lib/dashboard'
import { baht, formatBaht, toSatang } from '../../lib/money'
import { addMonthsYm } from '../../lib/recurring'

interface Props {
  todayMonth: string
  selectedMonth: string
  series: AnnualCashflowPoint[]
  preset: ChartRangePreset
  autoStartMonth: string
  effectiveStartMonth: string
  hasCustomStart: boolean
  customFrom: string
  customTo: string
  hideNumbers: boolean
  includePersonalCashflow: boolean
  isSharedBook: boolean
  onPresetChange: (next: ChartRangePreset) => void
  onStartMonthChange: (next: string | null) => void
  onCustomRangeChange: (from: string, to: string) => void
  onSelectMonth: (month: string) => void
}

type SeriesKey = 'income' | 'outflow' | 'shortfall'

const VIEW_W = 840
const VIEW_H = 264
const PAD_LEFT = 52
const PAD_RIGHT = 24
const PAD_TOP = 20
const PAD_BOTTOM = 40
const PLOT_W = VIEW_W - PAD_LEFT - PAD_RIGHT
const PLOT_H = VIEW_H - PAD_TOP - PAD_BOTTOM
const BASELINE_Y = PAD_TOP + PLOT_H

const PRESETS: { id: ChartRangePreset; label: string }[] = [
  { id: 'actual', label: 'เฉพาะจริง' },
  { id: '6m', label: '6 เดือน' },
  { id: '12m', label: '12 เดือน' },
  { id: 'custom', label: 'กำหนดช่วง' },
]

const SERIES_META: { key: SeriesKey; label: string; colorVar: string; shape: 'circle' | 'ring' | 'diamond' }[] = [
  { key: 'income', label: 'รายได้', colorVar: 'var(--chart-income)', shape: 'circle' },
  { key: 'outflow', label: 'รายจ่าย', colorVar: 'var(--chart-outflow)', shape: 'ring' },
  { key: 'shortfall', label: 'หาเพิ่ม', colorVar: 'var(--chart-shortfall)', shape: 'diamond' },
]

function diamondPath(cx: number, cy: number, r: number): string {
  return `M ${cx} ${cy - r} L ${cx + r} ${cy} L ${cx} ${cy + r} L ${cx - r} ${cy} Z`
}

function formatThaiYm(ym: string): string {
  const [y, m] = ym.split('-')
  const idx = Number(m) - 1
  const label = THAI_MONTHS_SHORT[idx] ?? m
  return `${label} ${y}`
}

export default function AnnualCashflowChart({
  todayMonth,
  selectedMonth,
  series,
  preset,
  autoStartMonth,
  effectiveStartMonth,
  hasCustomStart,
  customFrom,
  customTo,
  hideNumbers,
  includePersonalCashflow,
  isSharedBook,
  onPresetChange,
  onStartMonthChange,
  onCustomRangeChange,
  onSelectMonth,
}: Props) {
  const uid = useId().replace(/:/g, '')
  const stageRef = useRef<HTMLDivElement>(null)
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null)
  const [visible, setVisible] = useState<Record<SeriesKey, boolean>>({
    income: true,
    outflow: true,
    shortfall: true,
  })

  const mask = (text: string) => (hideNumbers ? '฿••••' : text)

  const selectedIdx = useMemo(
    () => series.findIndex((p) => p.month === selectedMonth),
    [series, selectedMonth],
  )

  const totals = useMemo(() => {
    let incomeSatang = 0
    let outflowSatang = 0
    let shortfallSatang = 0
    let deficitMonths = 0
    let forecastCount = 0
    let actualCount = 0
    for (const p of series) {
      incomeSatang += toSatang(p.income)
      outflowSatang += toSatang(p.outflow)
      shortfallSatang += toSatang(p.shortfall)
      if (p.shortfall > 0) deficitMonths++
      if (p.isForecast) forecastCount++
      else actualCount++
    }
    return {
      income: incomeSatang / 100,
      outflow: outflowSatang / 100,
      shortfall: shortfallSatang / 100,
      deficitMonths,
      forecastCount,
      actualCount,
    }
  }, [series])

  const startOptions = useMemo(() => {
    const earliest = addMonthsYm(autoStartMonth, -12)
    const latest = todayMonth > selectedMonth ? todayMonth : selectedMonth
    const list: string[] = []
    let cursor = earliest
    for (let i = 0; i < 48 && cursor <= latest; i++) {
      list.push(cursor)
      cursor = addMonthsYm(cursor, 1)
    }
    if (!list.includes(effectiveStartMonth)) list.push(effectiveStartMonth)
    if (!list.includes(autoStartMonth)) list.push(autoStartMonth)
    list.sort()
    return list
  }, [autoStartMonth, effectiveStartMonth, todayMonth, selectedMonth])

  const customOptions = useMemo(() => {
    const baseMin = addMonthsYm(autoStartMonth, -12)
    const baseMax = addMonthsYm(todayMonth > selectedMonth ? todayMonth : selectedMonth, 18)
    const minM = customFrom < baseMin ? customFrom : baseMin
    const maxM = customTo > baseMax ? customTo : baseMax
    const list: string[] = []
    let cursor = minM
    for (let i = 0; i < 72 && cursor <= maxM; i++) {
      list.push(cursor)
      cursor = addMonthsYm(cursor, 1)
    }
    return list
  }, [autoStartMonth, todayMonth, selectedMonth, customFrom, customTo])

  const maxRaw = useMemo(() => {
    let maxVal = 0
    for (const p of series) {
      if (visible.income && p.income > maxVal) maxVal = p.income
      if (visible.outflow && p.outflow > maxVal) maxVal = p.outflow
      if (visible.shortfall && p.shortfall > maxVal) maxVal = p.shortfall
    }
    return maxVal
  }, [series, visible])

  const axis = useMemo(() => niceAxisScale(maxRaw, 5), [maxRaw])

  useEffect(() => {
    const el = stageRef.current
    if (!el || selectedIdx < 0 || el.scrollWidth <= el.clientWidth) return
    const ratio = series.length > 1 ? selectedIdx / (series.length - 1) : 0.5
    const target = ratio * el.scrollWidth - el.clientWidth / 2
    el.scrollLeft = Math.max(0, Math.min(el.scrollWidth - el.clientWidth, target))
  }, [selectedIdx, series.length])

  const geometry = useMemo(() => {
    const count = series.length
    const stepX = count > 1 ? PLOT_W / (count - 1) : PLOT_W
    const xOf = (idx: number) =>
      count === 1 ? PAD_LEFT + PLOT_W / 2 : PAD_LEFT + idx * stepX
    const yOf = (val: number) => {
      if (axis.max <= 0) return BASELINE_Y
      const clamped = Math.max(0, Math.min(axis.max, val))
      return BASELINE_Y - (clamped / axis.max) * PLOT_H
    }

    const incomePts = series.map((p, i) => ({ x: xOf(i), y: yOf(p.income) }))
    const outflowPts = series.map((p, i) => ({ x: xOf(i), y: yOf(p.outflow) }))
    const shortfallPts = series.map((p, i) => ({ x: xOf(i), y: yOf(p.shortfall) }))

    let lastActualIdx = -1
    for (let i = 0; i < series.length; i++) {
      if (!series[i].isForecast) lastActualIdx = i
    }
    const hasForecast = series.some((p) => p.isForecast)
    const hasActual = lastActualIdx >= 0
    const splitX =
      hasForecast && hasActual
        ? xOf(lastActualIdx)
        : hasForecast
          ? PAD_LEFT
          : VIEW_W - PAD_RIGHT

    return {
      stepX,
      xOf,
      yOf,
      incomePts,
      outflowPts,
      shortfallPts,
      incomeLine: buildMonotonePath(incomePts),
      incomeArea: buildAreaPath(incomePts, BASELINE_Y),
      outflowLine: buildMonotonePath(outflowPts),
      outflowArea: buildAreaPath(outflowPts, BASELINE_Y),
      shortfallLine: buildMonotonePath(shortfallPts),
      shortfallArea: buildAreaPath(shortfallPts, BASELINE_Y),
      lastActualIdx,
      hasForecast,
      hasActual,
      splitX,
    }
  }, [series, axis.max])

  function toggleSeries(key: SeriesKey) {
    setVisible((prev) => {
      const next = { ...prev, [key]: !prev[key] }
      if (!next.income && !next.outflow && !next.shortfall) return prev
      return next
    })
  }

  const isSinglePoint = series.length === 1
  const safeHoverIdx = hoveredIdx !== null && hoveredIdx < series.length ? hoveredIdx : null
  const activeIdx = safeHoverIdx !== null ? safeHoverIdx : selectedIdx >= 0 ? selectedIdx : 0
  const activePoint = series[activeIdx] ?? null
  const hoveredPoint = safeHoverIdx !== null ? series[safeHoverIdx] ?? null : null
  const tooltipX = safeHoverIdx !== null ? geometry.xOf(safeHoverIdx) : 0
  const tooltipAlignRight =
    safeHoverIdx !== null &&
    (series.length > 1 ? safeHoverIdx >= Math.ceil(series.length * 0.6) : false)
  const hasAnyData = totals.income > 0 || totals.outflow > 0

  const rangeLabel =
    series.length === 0
      ? ''
      : series.length === 1
        ? formatThaiYm(series[0].month)
        : `${formatThaiYm(series[0].month)} – ${formatThaiYm(series[series.length - 1].month)}`

  const singleCallouts = useMemo(() => {
    if (!isSinglePoint || series.length !== 1) return []
    const p = series[0]
    const raw: { key: SeriesKey; label: string; value: number; y: number; cls: string }[] = []
    if (visible.outflow) {
      raw.push({ key: 'outflow', label: 'รายจ่าย', value: p.outflow, y: geometry.outflowPts[0].y, cls: 'expense' })
    }
    if (visible.income) {
      raw.push({ key: 'income', label: 'รายได้', value: p.income, y: geometry.incomePts[0].y, cls: 'income' })
    }
    if (visible.shortfall) {
      raw.push({ key: 'shortfall', label: 'หาเพิ่ม', value: p.shortfall, y: geometry.shortfallPts[0].y, cls: 'dash-shortfall-text' })
    }
    // ป้องกันป้ายข้อความซ้อนกันเมื่อจุดอยู่ใกล้กัน
    raw.sort((a, b) => a.y - b.y)
    const minGap = 20
    for (let i = 1; i < raw.length; i++) {
      if (raw[i].y - raw[i - 1].y < minGap) {
        raw[i].y = Math.min(BASELINE_Y - 4, raw[i - 1].y + minGap)
      }
    }
    return raw
  }, [isSinglePoint, series, visible, geometry])

  return (
    <section
      className="card dash-chart-card"
      aria-label={`กราฟรายรับ รายจ่าย และยอดหาเพิ่ม ช่วง ${rangeLabel}`}
    >
      <div className="dash-chart-head">
        <div className="dash-chart-title-group">
          <div className="dash-chart-title-row">
            <h2>รายรับ · รายจ่าย · หาเพิ่ม รายเดือน</h2>
            {rangeLabel && <span className="dash-range-badge">{rangeLabel}</span>}
          </div>
          <small className="text-muted">
            {isSharedBook
              ? 'เฉพาะรายการในสมุดแชร์ · คลิกเดือนบนกราฟเพื่อสลับเดือน'
              : includePersonalCashflow
                ? totals.forecastCount > 0
                  ? 'เส้นทึบ = ข้อมูลจริง · เส้นประ = คาดการณ์ล่วงหน้า (ยังไม่รวม OT อนาคต)'
                  : 'รวมเงินเดือน+OT และค่างวด/บิลประจำ · คลิกเดือนบนกราฟเพื่อดูรายละเอียด'
                : 'เฉพาะรายการที่บันทึกในสมุด · คลิกเดือนบนกราฟเพื่อสลับเดือน'}
          </small>
        </div>

        <div className="dash-chart-legend" role="group" aria-label="เปิดหรือปิดเส้นข้อมูลบนกราฟ">
          {SERIES_META.map((s) => {
            const on = visible[s.key]
            return (
              <button
                key={s.key}
                type="button"
                className={`dash-legend-chip ${on ? 'is-on' : 'is-off'}`}
                aria-pressed={on}
                onClick={() => toggleSeries(s.key)}
              >
                <span
                  className={`dash-legend-mark is-${s.shape}`}
                  style={{ '--mark-color': s.colorVar } as React.CSSProperties}
                  aria-hidden="true"
                />
                <span>{s.label}</span>
              </button>
            )
          })}
        </div>
      </div>

      <div className="dash-chart-filters">
        <div className="segmented segmented-sm dash-preset-seg" role="group" aria-label="ตัวกรองช่วงเวลาของกราฟ">
          {PRESETS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={preset === item.id ? 'active' : ''}
              aria-pressed={preset === item.id}
              onClick={() => {
                setHoveredIdx(null)
                onPresetChange(item.id)
              }}
            >
              {item.label}
            </button>
          ))}
        </div>

        {preset === 'custom' ? (
          <div className="dash-custom-range">
            <label className="dash-filter-inline">
              <span>จาก</span>
              <select
                className="select-base dash-mini-select"
                value={customFrom}
                onChange={(e) => onCustomRangeChange(e.target.value, customTo)}
                aria-label="เดือนเริ่มต้นของกราฟ"
              >
                {customOptions.map((m) => (
                  <option key={m} value={m}>{formatThaiYm(m)}</option>
                ))}
              </select>
            </label>
            <span className="text-muted" aria-hidden="true">–</span>
            <label className="dash-filter-inline">
              <span>ถึง</span>
              <select
                className="select-base dash-mini-select"
                value={customTo}
                onChange={(e) => onCustomRangeChange(customFrom, e.target.value)}
                aria-label="เดือนสิ้นสุดของกราฟ"
              >
                {customOptions.map((m) => (
                  <option key={m} value={m}>{formatThaiYm(m)}</option>
                ))}
              </select>
            </label>
          </div>
        ) : (
          <div className="dash-start-filter">
            <label className="dash-filter-inline">
              <span>เริ่มแสดง</span>
              <select
                className="select-base dash-mini-select"
                value={effectiveStartMonth}
                onChange={(e) => {
                  const val = e.target.value
                  onStartMonthChange(val === autoStartMonth ? null : val)
                }}
                aria-label="เดือนเริ่มต้นที่แสดงบนกราฟ"
              >
                {startOptions.map((m) => (
                  <option key={m} value={m}>
                    {formatThaiYm(m)}{m === autoStartMonth ? ' (เริ่มบันทึก)' : ''}
                  </option>
                ))}
              </select>
            </label>
            {hasCustomStart && (
              <button
                type="button"
                className="btn-link dash-reset-btn"
                onClick={() => onStartMonthChange(null)}
              >
                ค่าเริ่มต้น
              </button>
            )}
          </div>
        )}
      </div>

      <div className="dash-chart-kpis">
        <div className="dash-chart-kpi">
          <span className="dash-chart-kpi-label">
            <i className="dash-kpi-dot is-income" aria-hidden="true" />
            รายได้ช่วงนี้ ({series.length} เดือน)
          </span>
          <strong className="income">{mask(`฿${baht(totals.income)}`)}</strong>
        </div>
        <div className="dash-chart-kpi">
          <span className="dash-chart-kpi-label">
            <i className="dash-kpi-dot is-outflow" aria-hidden="true" />
            รายจ่ายช่วงนี้
          </span>
          <strong className="expense">{mask(`฿${baht(totals.outflow)}`)}</strong>
        </div>
        <div className="dash-chart-kpi">
          <span className="dash-chart-kpi-label">
            <i className="dash-kpi-dot is-shortfall" aria-hidden="true" />
            ต้องหาเพิ่มรวม
          </span>
          <div className="dash-chart-kpi-inline">
            <strong className={totals.shortfall > 0 ? 'dash-shortfall-text' : 'income'}>
              {totals.shortfall > 0 ? mask(`฿${baht(totals.shortfall)}`) : mask('฿0.00')}
            </strong>
            <small className="text-muted">
              {totals.deficitMonths > 0
                ? `${totals.deficitMonths} เดือนติดลบ${totals.forecastCount > 0 ? ` · คาดการณ์ ${totals.forecastCount} ด.` : ''}`
                : 'สมดุลทุกเดือน'}
            </small>
          </div>
        </div>
      </div>

      {activePoint && (
        <div className="dash-chart-mobile-bar" aria-live="polite">
          <span className="dash-mobile-month">
            {formatThaiYm(activePoint.month)}
            {activePoint.isForecast ? ' · คาดการณ์' : ''}
          </span>
          <span className="income">รับ {mask(`฿${baht(activePoint.income)}`)}</span>
          <span className="expense">จ่าย {mask(`฿${baht(activePoint.outflow)}`)}</span>
          {activePoint.shortfall > 0 ? (
            <span className="dash-shortfall-text">หาเพิ่ม {mask(`฿${baht(activePoint.shortfall)}`)}</span>
          ) : (
            <span className="income">เหลือ {mask(`฿${baht(activePoint.netBalance)}`)}</span>
          )}
        </div>
      )}

      <div
        ref={stageRef}
        className={`dash-chart-stage ${series.length <= 6 ? 'is-compact-range' : ''}`}
        onMouseLeave={() => setHoveredIdx(null)}
      >
        <svg
          className="dash-chart-svg"
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          role="img"
          aria-label={`กราฟเส้นรายรับ รายจ่าย และยอดต้องหาเพิ่ม ช่วง ${rangeLabel}`}
        >
          <defs>
            <linearGradient id={`${uid}-grad-income`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-income)" stopOpacity="0.2" />
              <stop offset="100%" stopColor="var(--chart-income)" stopOpacity="0" />
            </linearGradient>
            <linearGradient id={`${uid}-grad-outflow`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-outflow)" stopOpacity="0.16" />
              <stop offset="100%" stopColor="var(--chart-outflow)" stopOpacity="0" />
            </linearGradient>
            <linearGradient id={`${uid}-grad-shortfall`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-shortfall)" stopOpacity="0.22" />
              <stop offset="100%" stopColor="var(--chart-shortfall)" stopOpacity="0" />
            </linearGradient>
            <clipPath id={`${uid}-clip-actual`}>
              <rect x={0} y={0} width={Math.max(0, geometry.splitX)} height={VIEW_H} />
            </clipPath>
            <clipPath id={`${uid}-clip-forecast`}>
              <rect
                x={Math.max(0, geometry.splitX)}
                y={0}
                width={Math.max(0, VIEW_W - geometry.splitX)}
                height={VIEW_H}
              />
            </clipPath>
          </defs>

          {/* พื้นที่คาดการณ์ล่วงหน้า (เดือนหลังเดือนปัจจุบัน) */}
          {geometry.hasForecast && series.length > 1 && (
            <g>
              <rect
                x={geometry.splitX}
                y={PAD_TOP - 4}
                width={Math.max(0, VIEW_W - PAD_RIGHT - geometry.splitX + 8)}
                height={PLOT_H + 4}
                rx={8}
                className="dash-forecast-zone"
              />
              {geometry.hasActual && (
                <line
                  x1={geometry.splitX}
                  x2={geometry.splitX}
                  y1={PAD_TOP - 4}
                  y2={BASELINE_Y}
                  className="dash-forecast-divider"
                />
              )}
              <text
                x={VIEW_W - PAD_RIGHT}
                y={PAD_TOP - 8}
                textAnchor="end"
                className="dash-forecast-tag"
              >
                คาดการณ์ล่วงหน้า
              </text>
            </g>
          )}

          {/* เส้นกริดแนวนอน + ป้ายแกน Y */}
          {axis.ticks.map((tick) => {
            const y = geometry.yOf(tick)
            const isBase = tick === 0
            return (
              <g key={tick}>
                <line
                  x1={PAD_LEFT}
                  x2={VIEW_W - PAD_RIGHT}
                  y1={y}
                  y2={y}
                  className={isBase ? 'dash-grid-base' : 'dash-grid-line'}
                />
                <text
                  x={PAD_LEFT - 10}
                  y={y + 4}
                  textAnchor="end"
                  className="dash-axis-label"
                >
                  {hideNumbers ? (isBase ? '0' : '•••') : formatAxisTick(tick)}
                </text>
              </g>
            )
          })}

          {/* แถบไฮไลต์เดือนที่เลือกอยู่ */}
          {selectedIdx >= 0 && (
            <rect
              x={geometry.xOf(selectedIdx) - Math.min(30, geometry.stepX * 0.36)}
              y={PAD_TOP - 4}
              width={Math.min(60, geometry.stepX * 0.72)}
              height={PLOT_H + 8}
              rx={10}
              className="dash-selected-band"
            />
          )}

          {/* เส้นเล็งแนวตั้งตอนชี้หรือโฟกัส */}
          {safeHoverIdx !== null && (
            <line
              x1={geometry.xOf(safeHoverIdx)}
              x2={geometry.xOf(safeHoverIdx)}
              y1={PAD_TOP - 4}
              y2={BASELINE_Y}
              className="dash-crosshair"
            />
          )}

          {/* เงาไล่เฉดใต้เส้นโค้ง (เฉพาะช่วง >= 2 เดือน) */}
          {!isSinglePoint && hasAnyData && (
            <>
              <g clipPath={geometry.hasForecast ? `url(#${uid}-clip-actual)` : undefined}>
                {visible.outflow && <path d={geometry.outflowArea} fill={`url(#${uid}-grad-outflow)`} />}
                {visible.income && <path d={geometry.incomeArea} fill={`url(#${uid}-grad-income)`} />}
                {visible.shortfall && <path d={geometry.shortfallArea} fill={`url(#${uid}-grad-shortfall)`} />}
              </g>
              {geometry.hasForecast && (
                <g clipPath={`url(#${uid}-clip-forecast)`} opacity={0.5}>
                  {visible.outflow && <path d={geometry.outflowArea} fill={`url(#${uid}-grad-outflow)`} />}
                  {visible.income && <path d={geometry.incomeArea} fill={`url(#${uid}-grad-income)`} />}
                  {visible.shortfall && <path d={geometry.shortfallArea} fill={`url(#${uid}-grad-shortfall)`} />}
                </g>
              )}
            </>
          )}

          {/* เส้นโค้งหลัก: ข้อมูลจริง (เส้นทึบ) + คาดการณ์ (เส้นประ) */}
          {!isSinglePoint && (
            <>
              <g clipPath={geometry.hasForecast ? `url(#${uid}-clip-actual)` : undefined}>
                {visible.outflow && <path d={geometry.outflowLine} className="dash-line is-outflow" />}
                {visible.income && <path d={geometry.incomeLine} className="dash-line is-income" />}
                {visible.shortfall && <path d={geometry.shortfallLine} className="dash-line is-shortfall" />}
              </g>
              {geometry.hasForecast && (
                <g clipPath={`url(#${uid}-clip-forecast)`}>
                  {visible.outflow && <path d={geometry.outflowLine} className="dash-line is-outflow is-forecast" />}
                  {visible.income && <path d={geometry.incomeLine} className="dash-line is-income is-forecast" />}
                  {visible.shortfall && <path d={geometry.shortfallLine} className="dash-line is-shortfall is-forecast" />}
                </g>
              )}
            </>
          )}

          {/* จุดข้อมูลแต่ละเดือน */}
          {series.map((p, idx) => {
            const isHover = safeHoverIdx === idx
            const isSel = selectedIdx === idx
            const emphasis = isHover || isSel || isSinglePoint
            const cx = geometry.xOf(idx)
            const incY = geometry.incomePts[idx].y
            const outY = geometry.outflowPts[idx].y
            const shoY = geometry.shortfallPts[idx].y
            const pillW = p.axisLabel.length > 4 ? 54 : 44

            return (
              <g key={p.month} className={`dash-point-group ${p.isForecast ? 'is-forecast' : ''}`}>
                {visible.outflow && (
                  <>
                    {(isHover || isSinglePoint) && <circle cx={cx} cy={outY} r={11} className="dash-halo is-outflow" />}
                    <circle
                      cx={cx}
                      cy={outY}
                      r={isHover || isSinglePoint ? 5.5 : isSel ? 4.4 : 3.3}
                      className={`dash-dot is-outflow ${emphasis ? 'is-emphasis' : ''}`}
                    />
                  </>
                )}
                {visible.income && (
                  <>
                    {(isHover || isSinglePoint) && <circle cx={cx} cy={incY} r={11} className="dash-halo is-income" />}
                    <circle
                      cx={cx}
                      cy={incY}
                      r={isHover || isSinglePoint ? 5.5 : isSel ? 4.4 : 3.3}
                      className={`dash-dot is-income ${emphasis ? 'is-emphasis' : ''}`}
                    />
                  </>
                )}
                {visible.shortfall && (
                  <>
                    {(isHover || isSinglePoint) && <circle cx={cx} cy={shoY} r={11} className="dash-halo is-shortfall" />}
                    <path
                      d={diamondPath(cx, shoY, isHover || isSinglePoint ? 6.2 : isSel ? 5 : 3.9)}
                      className={`dash-dot is-shortfall ${emphasis ? 'is-emphasis' : ''}`}
                    />
                  </>
                )}

                {isSel && (
                  <rect
                    x={cx - pillW / 2}
                    y={BASELINE_Y + 9}
                    width={pillW}
                    height={22}
                    rx={11}
                    className="dash-x-pill"
                  />
                )}
                <text
                  x={cx}
                  y={BASELINE_Y + 24}
                  textAnchor="middle"
                  className={`dash-axis-label dash-x-label ${isSel ? 'is-selected' : ''} ${isHover ? 'is-hovered' : ''}`}
                >
                  {p.axisLabel}
                </text>

                <rect
                  x={isSinglePoint ? PAD_LEFT : cx - geometry.stepX / 2}
                  y={PAD_TOP - 8}
                  width={isSinglePoint ? PLOT_W : Math.max(26, geometry.stepX)}
                  height={PLOT_H + PAD_BOTTOM}
                  fill="transparent"
                  className="dash-hit-col"
                  role="button"
                  tabIndex={0}
                  aria-label={`${formatThaiYm(p.month)}${p.isForecast ? ' (คาดการณ์)' : ''}: รายได้ ${hideNumbers ? 'ซ่อนอยู่' : `${baht(p.income)} บาท`}, รายจ่าย ${hideNumbers ? 'ซ่อนอยู่' : `${baht(p.outflow)} บาท`}${p.shortfall > 0 ? `, ต้องหาเพิ่ม ${hideNumbers ? 'ซ่อนอยู่' : `${baht(p.shortfall)} บาท`}` : ''}`}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onFocus={() => setHoveredIdx(idx)}
                  onBlur={() => setHoveredIdx((cur) => (cur === idx ? null : cur))}
                  onClick={() => onSelectMonth(p.month)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      onSelectMonth(p.month)
                    }
                  }}
                />
              </g>
            )
          })}

          {/* ป้ายกำกับค่าข้างจุดเมื่อมีเพียง 1 เดือน (โหมดเฉพาะจริงตอนเริ่มใช้งาน) */}
          {isSinglePoint && singleCallouts.map((c) => (
            <text
              key={c.key}
              x={geometry.xOf(0) + 18}
              y={c.y + 4}
              className={`dash-single-callout ${c.cls}`}
            >
              {c.label} {mask(`฿${baht(c.value)}`)}
            </text>
          ))}
        </svg>

        {/* Tooltip ลอยแบบ Frosted Glass (เดสก์ท็อป) */}
        {hoveredPoint && safeHoverIdx !== null && (
          <div
            className={`dash-chart-tooltip ${tooltipAlignRight ? 'is-left' : 'is-right'}`}
            style={{ left: `${(tooltipX / VIEW_W) * 100}%` }}
            role="status"
          >
            <div className="dash-tooltip-head">
              <strong>{formatThaiYm(hoveredPoint.month)}</strong>
              <span className={`dash-tooltip-hint ${hoveredPoint.isForecast ? 'is-forecast' : ''}`}>
                {hoveredPoint.isForecast
                  ? 'คาดการณ์'
                  : hoveredPoint.month === selectedMonth
                    ? 'เดือนที่เลือก'
                    : 'คลิกเพื่อดูเดือนนี้'}
              </span>
            </div>
            <div className="dash-tooltip-rows">
              <div className="dash-tooltip-row">
                <span><i className="dash-kpi-dot is-income" aria-hidden="true" />รายได้</span>
                <strong className="income">{mask(`฿${baht(hoveredPoint.income)}`)}</strong>
              </div>
              {includePersonalCashflow && !isSharedBook && hoveredPoint.otAmount > 0 && (
                <div className="dash-tooltip-sub">
                  <span>รวม OT รอบนี้</span>
                  <span>{mask(`฿${baht(hoveredPoint.otAmount)}`)}</span>
                </div>
              )}
              <div className="dash-tooltip-row">
                <span><i className="dash-kpi-dot is-outflow" aria-hidden="true" />รายจ่าย</span>
                <strong className="expense">{mask(`฿${baht(hoveredPoint.outflow)}`)}</strong>
              </div>
              <div className="dash-tooltip-divider" />
              {hoveredPoint.shortfall > 0 ? (
                <div className="dash-tooltip-row is-emphasis">
                  <span><i className="dash-kpi-dot is-shortfall" aria-hidden="true" />ต้องหาเพิ่ม</span>
                  <strong className="dash-shortfall-text">{mask(`฿${baht(hoveredPoint.shortfall)}`)}</strong>
                </div>
              ) : (
                <div className="dash-tooltip-row is-emphasis">
                  <span><i className="dash-kpi-dot is-income" aria-hidden="true" />คงเหลือสุทธิ</span>
                  <strong className="income">{mask(formatBaht(hoveredPoint.netBalance))}</strong>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {isSinglePoint && preset === 'actual' && (
        <div className="dash-chart-single-hint">
          <small className="text-muted">
            เริ่มบันทึกจริงตั้งแต่ {formatThaiYm(effectiveStartMonth)} — เดือนถัดไปจะเชื่อมเป็นเส้นแนวโน้มอัตโนมัติ หรือกดดูแบบ
          </small>
          <button
            type="button"
            className="btn-link dash-reset-btn"
            onClick={() => onPresetChange('6m')}
          >
            6 เดือน (+คาดการณ์)
          </button>
        </div>
      )}
    </section>
  )
}
