import { useRef, useState, useCallback, useEffect } from 'react'

const pct = (x, d = 1) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(d)}%`

/**
 * The vault at settlement, drawn as rock layers. Each layer is who owns that slice
 * of the vault at a given stock move. Layers always stack to the full vault value,
 * which is the conservation rule made visible.
 */
export default function StrataChart({ layers, range = [-0.5, 0.5], move, onMove, yMax, yMin = 0, marks = [] }) {
  const [narrow, setNarrow] = useState(() => window.matchMedia('(max-width: 760px)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 760px)')
    const on = () => setNarrow(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  const W = narrow ? 400 : 760, H = narrow ? 300 : 340, padL = 22, padR = 24, padT = 16, padB = 34
  const ref = useRef(null)
  const [drag, setDrag] = useState(false)
  const [lo, hi] = range
  const N = 160
  const xs = Array.from({ length: N + 1 }, (_, i) => lo + (hi - lo) * i / N)
  const sx = (m) => padL + (m - lo) / (hi - lo) * (W - padL - padR)
  const sy = (v) => padT + (1 - (Math.max(yMin, v) - yMin) / (yMax - yMin)) * (H - padT - padB)

  const stacks = xs.map((m) => {
    let acc = 0
    return layers.map((L) => { const v0 = acc; acc += Math.max(0, L.value(1 + m)); return [v0, acc] })
  })
  const paths = layers.map((L, li) => {
    const top = xs.map((m, i) => `${sx(m)},${sy(stacks[i][li][1])}`)
    const bot = xs.map((m, i) => `${sx(m)},${sy(stacks[i][li][0])}`).reverse()
    return { ...L, d: `M${top.join('L')}L${bot.join('L')}Z` }
  })

  const toMove = useCallback((clientX) => {
    const r = ref.current.getBoundingClientRect()
    const x = (clientX - r.left) / r.width * W
    return Math.max(lo, Math.min(hi, lo + (x - padL) / (W - padL - padR) * (hi - lo)))
  }, [lo, hi])

  const ticks = []
  const step = (hi - lo) > 0.6 || narrow ? ((hi - lo) > 0.6 ? 0.25 : 0.1) : 0.1
  for (let t = Math.ceil(lo / step) * step; t <= hi + 1e-9; t += step) ticks.push(+t.toFixed(2))

  return (
    <svg
      ref={ref} viewBox={`0 0 ${W} ${H}`} className="strata-chart" role="img"
      aria-label="Vault value at settlement split by owner"
      onPointerDown={(e) => { setDrag(true); e.currentTarget.setPointerCapture(e.pointerId); onMove(toMove(e.clientX)) }}
      onPointerMove={(e) => drag && onMove(toMove(e.clientX))}
      onPointerUp={() => setDrag(false)}
    >
      <defs>
        {paths.map((p) => (
          <pattern key={p.key} id={`grain-${p.key}`} width="6" height="6" patternUnits="userSpaceOnUse">
            <rect width="6" height="6" fill={p.color} />
            <circle cx="1.5" cy="1.5" r=".6" fill="rgba(255,255,255,.10)" />
            <circle cx="4.5" cy="4" r=".5" fill="rgba(0,0,0,.14)" />
          </pattern>
        ))}
      </defs>
      {paths.map((p) => <path key={p.key} d={p.d} fill={`url(#grain-${p.key})`} />)}
      {paths.map((p) => <path key={p.key + 'e'} d={p.d} fill="none" stroke="rgba(14,20,29,.55)" strokeWidth="1" />)}
      <path
        d={`M${xs.map((m) => `${sx(m)},${sy(1 + m)}`).join('L')}`}
        fill="none" stroke="var(--chalk)" strokeWidth="1.25" strokeDasharray="4 4" opacity=".7"
      />
      {marks.map((m) => (
        <g key={m.label}>
          <line x1={sx(m.at)} x2={sx(m.at)} y1={padT} y2={H - padB} stroke="var(--chalk)" strokeOpacity=".25" />
          <text x={sx(m.at) + 4} y={padT + 10} className="mark">{m.label}</text>
        </g>
      ))}
      <line x1={sx(0)} x2={sx(0)} y1={padT} y2={H - padB} stroke="var(--chalk)" strokeOpacity=".18" />
      {ticks.map((t) => (
        <text key={t} x={sx(t)} y={H - 12} textAnchor="middle" className="tick">{t === 0 ? 'Today' : pct(t, 0)}</text>
      ))}
      <g className="probe" transform={`translate(${sx(move)},0)`}>
        <line y1={padT - 6} y2={H - padB} stroke="var(--signal)" strokeWidth="2" />
        <rect x="-26" y={H - padB + 2} width="52" height="18" rx="9" fill="var(--signal)" />
        <text y={H - padB + 15} textAnchor="middle" className="probe-label">{pct(move, 0)}</text>
      </g>
    </svg>
  )
}
