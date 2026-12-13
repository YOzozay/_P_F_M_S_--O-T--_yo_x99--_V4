import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { buildAreaPath, buildMonotonePath, formatAxisTick, niceAxisScale } from '../../lib/chart'
import type { AnnualCashflowPoint } from '../../lib/dashboard'
import { baht, formatBaht, toSatang } from '../../lib/money'

interface Props {
  year: number
  selectedMonth: string
  series: AnnualCashflowPoint[]
  hideNumbers: boolean
  includePersonalCashflow: boolean
  isSharedBook: boolean
  onSelectMonth: (month: string) => void
}

type SeriesKey = 'income' | 'outflow' | 'shortfall'

const VIEW_W = 840
const VIEW_H = 264
const PAD_LEFT = 52
const PAD_RIGHT = 24
const PAD_TOP = 18
const PAD_BOTTOM = 40
const PLOT_W = VIEW_W - PAD_LEFT - PAD_RIGHT
const PLOT_H = VIEW_H - PAD_TOP - PAD_BOTTOM
const BASELINE_Y = PAD_TOP + PLOT_H

const SERIES_META: { key: SeriesKey; label: string; colorVar: string; shape: 'circle' | 'ring' | 'diamond' }[] = [
  { key: 'income', label: 'รายได้', colorVar: 'var(--chart-income)', shape: 'circle' },
  { key: 'outflow', label: 'รายจ่าย', colorVar: 'var(--chart-outflow)', shape: 'ring' },
  { key: 'shortfall', label: 'หาเพิ่ม', colorVar: 'var(--chart-shortfall)', shape: 'diamond' },
]

function diamondPath(cx: number, cy: number, r: number): string {
  return `M ${cx} ${cy - r} L ${cx + r} ${cy} L ${cx} ${cy + r} L ${cx - r} ${cy} Z`
}

export default function AnnualCashflowChart({
  year,
  selectedMonth,
  series,
  hideNumbers,
  includePersonalCashflow,
  isSharedBook,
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

  const annualTotals = useMemo(() => {
    let incomeSatang = 0
    let outflowSatang = 0
    let shortfallSatang = 0
    let deficitMonths = 0
    for (const p of series) {
      incomeSatang += toSatang(p.income)
      outflowSatang += toSatang(p.outflow)
      shortfallSatang += toSatang(p.shortfall)
      if (p.shortfall > 0) deficitMonths++
    }
    return {
      income: incomeSatang / 100,
      outflow: outflowSatang / 100,
      shortfall: shortfallSatang / 100,
      deficitMonths,
    }
  }, [series])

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
    const ratio = selectedIdx / Math.max(1, series.length - 1)
    const target = ratio * el.scrollWidth - el.clientWidth / 2
    el.scrollLeft = Math.max(0, Math.min(el.scrollWidth - el.clientWidth, target))
  }, [selectedIdx, series.length])

  const geometry = useMemo(() => {
    const count = Math.max(1, series.length)
    const stepX = count > 1 ? PLOT_W / (count - 1) : 0
    const xOf = (idx: number) => PAD_LEFT + idx * stepX
    const yOf = (val: number) => {
      if (axis.max <= 0) return BASELINE_Y
      const clamped = Math.max(0, Math.min(axis.max, val))
      return BASELINE_Y - (clamped / axis.max) * PLOT_H
    }

    const incomePts = series.map((p, i) => ({ x: xOf(i), y: yOf(p.income) }))
    const outflowPts = series.map((p, i) => ({ x: xOf(i), y: yOf(p.outflow) }))
    const shortfallPts = series.map((p, i) => ({ x: xOf(i), y: yOf(p.shortfall) }))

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
    }
  }, [series, axis.max])

  function toggleSeries(key: SeriesKey) {
    setVisible((prev) => {
      const next = { ...prev, [key]: !prev[key] }
      // กันไม่ให้ปิดครบทุกเส้นพร้อมกัน
      if (!next.income && !next.outflow && !next.shortfall) return prev
      return next
    })
  }

  function shiftYear(delta: number) {
    const mm = selectedMonth.slice(5, 7) || '01'
    onSelectMonth(`${year + delta}-${mm}`)
  }

  const activeIdx = hoveredIdx !== null ? hoveredIdx : selectedIdx >= 0 ? selectedIdx : 0
  const activePoint = series[activeIdx] ?? null
  const hoveredPoint = hoveredIdx !== null ? series[hoveredIdx] ?? null : null
  const tooltipX = hoveredIdx !== null ? geometry.xOf(hoveredIdx) : 0
  const tooltipAlignRight = hoveredIdx !== null && hoveredIdx >= 7
  const hasAnyData = annualTotals.income > 0 || annualTotals.outflow > 0

  return (
    <section className="card dash-chart-card" aria-label={`กราฟรายรับ รายจ่าย และยอดหาเพิ่ม รายเดือน ปี ${year}`}>
      <div className="dash-chart-head">
        <div className="dash-chart-title-group">
          <div className="dash-chart-title-row">
            <h2>รายรับ · รายจ่าย · หาเพิ่ม รายเดือน</h2>
            <div className="dash-year-stepper" role="group" aria-label="สลับปีของกราฟ">
              <button
                type="button"
                className="dash-year-btn"
                aria-label={`ดูปี ${year - 1}`}
                onClick={() => shiftYear(-1)}
              >
                ‹
              </button>
              <span className="dash-year-label">{year}</span>
              <button
                type="button"
                className="dash-year-btn"
                aria-label={`ดูปี ${year + 1}`}
                onClick={() => shiftYear(1)}
              >
                ›
              </button>
            </div>
          </div>
          <small className="text-muted">
            {isSharedBook
              ? 'เฉพาะรายการในสมุดแชร์ · คลิกเดือนบนกราฟเพื่อสลับเดือน'
              : includePersonalCashflow
                ? 'รวมเงินเดือน+OT และค่างวด/บิลประจำ · คลิกเดือนบนกราฟเพื่อดูรายละเอียด'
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
                <span className={`dash-legend-mark is-${s.shape}`} style={{ '--mark-color': s.colorVar } as React.CSSProperties} aria-hidden="true" />
                <span>{s.label}</span>
              </button>
            )
          })}
        </div>
      </div>

      <div className="dash-chart-kpis">
        <div className="dash-chart-kpi">
          <span className="dash-chart-kpi-label">
            <i className="dash-kpi-dot is-income" aria-hidden="true" />
            รายได้ทั้งปี {year}
          </span>
          <strong className="income">{mask(`฿${baht(annualTotals.income)}`)}</strong>
        </div>
        <div className="dash-chart-kpi">
          <span className="dash-chart-kpi-label">
            <i className="dash-kpi-dot is-outflow" aria-hidden="true" />
            รายจ่ายทั้งปี {year}
          </span>
          <strong className="expense">{mask(`฿${baht(annualTotals.outflow)}`)}</strong>
        </div>
        <div className="dash-chart-kpi">
          <span className="dash-chart-kpi-label">
            <i className="dash-kpi-dot is-shortfall" aria-hidden="true" />
            ต้องหาเพิ่มรวม
          </span>
          <div className="dash-chart-kpi-inline">
            <strong className={annualTotals.shortfall > 0 ? 'dash-shortfall-text' : 'income'}>
              {annualTotals.shortfall > 0 ? mask(`฿${baht(annualTotals.shortfall)}`) : mask('฿0.00')}
            </strong>
            <small className="text-muted">
              {annualTotals.deficitMonths > 0 ? `${annualTotals.deficitMonths} เดือนติดลบ` : 'สมดุลทุกเดือน'}
            </small>
          </div>
        </div>
      </div>

      {activePoint && (
        <div className="dash-chart-mobile-bar" aria-live="polite">
          <span className="dash-mobile-month">
            {activePoint.shortLabel} {year}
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
        className="dash-chart-stage"
        onMouseLeave={() => setHoveredIdx(null)}
      >
        <svg
          className="dash-chart-svg"
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          role="img"
          aria-label={`กราฟเส้นรายรับ รายจ่าย และยอดต้องหาเพิ่ม 12 เดือน ประจำปี ${year}`}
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
          </defs>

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
              x={geometry.xOf(selectedIdx) - Math.min(28, geometry.stepX * 0.38)}
              y={PAD_TOP - 4}
              width={Math.min(56, geometry.stepX * 0.76)}
              height={PLOT_H + 8}
              rx={10}
              className="dash-selected-band"
            />
          )}

          {/* เส้นเล็งแนวตั้ง (Crosshair) ตอนชี้หรือโฟกัส */}
          {hoveredIdx !== null && (
            <line
              x1={geometry.xOf(hoveredIdx)}
              x2={geometry.xOf(hoveredIdx)}
              y1={PAD_TOP - 4}
              y2={BASELINE_Y}
              className="dash-crosshair"
            />
          )}

          {/* เงาไล่เฉดใต้เส้นโค้ง */}
          {hasAnyData && visible.outflow && (
            <path d={geometry.outflowArea} fill={`url(#${uid}-grad-outflow)`} />
          )}
          {hasAnyData && visible.income && (
            <path d={geometry.incomeArea} fill={`url(#${uid}-grad-income)`} />
          )}
          {hasAnyData && visible.shortfall && (
            <path d={geometry.shortfallArea} fill={`url(#${uid}-grad-shortfall)`} />
          )}

          {/* เส้นโค้งหลักทั้ง 3 เส้น */}
          {visible.outflow && (
            <path d={geometry.outflowLine} className="dash-line is-outflow" />
          )}
          {visible.income && (
            <path d={geometry.incomeLine} className="dash-line is-income" />
          )}
          {visible.shortfall && (
            <path d={geometry.shortfallLine} className="dash-line is-shortfall" />
          )}

          {/* จุดข้อมูลแต่ละเดือน */}
          {series.map((p, idx) => {
            const isHover = hoveredIdx === idx
            const isSel = selectedIdx === idx
            const emphasis = isHover || isSel
            const cx = geometry.xOf(idx)
            const incY = geometry.incomePts[idx].y
            const outY = geometry.outflowPts[idx].y
            const shoY = geometry.shortfallPts[idx].y

            return (
              <g key={p.month} className="dash-point-group">
                {visible.outflow && (
                  <>
                    {isHover && <circle cx={cx} cy={outY} r={10} className="dash-halo is-outflow" />}
                    <circle
                      cx={cx}
                      cy={outY}
                      r={isHover ? 5.2 : isSel ? 4.4 : 3.2}
                      className={`dash-dot is-outflow ${emphasis ? 'is-emphasis' : ''}`}
                    />
                  </>
                )}
                {visible.income && (
                  <>
                    {isHover && <circle cx={cx} cy={incY} r={10} className="dash-halo is-income" />}
                    <circle
                      cx={cx}
                      cy={incY}
                      r={isHover ? 5.2 : isSel ? 4.4 : 3.2}
                      className={`dash-dot is-income ${emphasis ? 'is-emphasis' : ''}`}
                    />
                  </>
                )}
                {visible.shortfall && (
                  <>
                    {isHover && <circle cx={cx} cy={shoY} r={10} className="dash-halo is-shortfall" />}
                    <path
                      d={diamondPath(cx, shoY, isHover ? 6 : isSel ? 5 : 3.8)}
                      className={`dash-dot is-shortfall ${emphasis ? 'is-emphasis' : ''}`}
                    />
                  </>
                )}

                {/* ป้ายเดือนแกน X */}
                {isSel && (
                  <rect
                    x={cx - 21}
                    y={BASELINE_Y + 9}
                    width={42}
                    height={21}
                    rx={10.5}
                    className="dash-x-pill"
                  />
                )}
                <text
                  x={cx}
                  y={BASELINE_Y + 23.5}
                  textAnchor="middle"
                  className={`dash-axis-label dash-x-label ${isSel ? 'is-selected' : ''} ${isHover ? 'is-hovered' : ''}`}
                >
                  {p.shortLabel}
                </text>

                {/* พื้นที่คลิก/ชี้/โฟกัสของแต่ละเดือน */}
                <rect
                  x={cx - geometry.stepX / 2}
                  y={PAD_TOP - 8}
                  width={Math.max(24, geometry.stepX)}
                  height={PLOT_H + PAD_BOTTOM}
                  fill="transparent"
                  className="dash-hit-col"
                  role="button"
                  tabIndex={0}
                  aria-label={`${p.shortLabel} ${year}: รายได้ ${hideNumbers ? 'ซ่อนอยู่' : `${baht(p.income)} บาท`}, รายจ่าย ${hideNumbers ? 'ซ่อนอยู่' : `${baht(p.outflow)} บาท`}${p.shortfall > 0 ? `, ต้องหาเพิ่ม ${hideNumbers ? 'ซ่อนอยู่' : `${baht(p.shortfall)} บาท`}` : ''}`}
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
        </svg>

        {/* Tooltip ลอยแบบ Frosted Glass (เดสก์ท็อป) */}
        {hoveredPoint && hoveredIdx !== null && (
          <div
            className={`dash-chart-tooltip ${tooltipAlignRight ? 'is-left' : 'is-right'}`}
            style={{ left: `${(tooltipX / VIEW_W) * 100}%` }}
            role="status"
          >
            <div className="dash-tooltip-head">
              <strong>{hoveredPoint.shortLabel} {year}</strong>
              <span className="dash-tooltip-hint">
                {hoveredPoint.month === selectedMonth ? 'เดือนที่เลือก' : 'คลิกเพื่อดูเดือนนี้'}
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
    </section>
  )
}
