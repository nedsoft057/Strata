import { useEffect, useRef } from 'react'
import { stocks } from '../prices.js'

// A slowly turning planet cut open to show its strata (crust, upside, floor),
// with every Strata stock orbiting it and the three characters riding along.
const COL = { crust: '#ECEEF1', up: '#C8893A', floor: '#7E9BBA', core: '#5E7A99', dot: '#9A8F7E', ink: '#141A22' }

function load(src) {
  return new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src })
}

export default function Planet() {
  const wrap = useRef(null)
  const canvas = useRef(null)

  useEffect(() => {
    const cv = canvas.current, box = wrap.current
    const ctx = cv.getContext('2d')
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let raf = 0, running = true, visible = true, W = 0, H = 0, dpr = 1
    let logos = [], cast = {}

    // fibonacci sphere for the dotted surface
    const N = 1100, pts = []
    for (let i = 0; i < N; i++) {
      const y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(1 - y * y), th = i * 2.399963
      pts.push([Math.cos(th) * r, y, Math.sin(th) * r])
    }

    const size = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1)
      W = box.clientWidth; H = Math.round(W * (W < 700 ? 1.05 : 0.62))
      cv.width = W * dpr; cv.height = H * dpr; cv.style.height = H + 'px'
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }

    function roundImg(img, x, y, s, alpha) {
      ctx.save(); ctx.globalAlpha = alpha
      ctx.shadowColor = 'rgba(20,26,34,.22)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 6
      const r = s * 0.28
      ctx.beginPath(); ctx.roundRect(x - s / 2, y - s / 2, s, s, r); ctx.fillStyle = '#fff'; ctx.fill()
      ctx.shadowColor = 'transparent'; ctx.clip()
      if (img) ctx.drawImage(img, x - s / 2, y - s / 2, s, s)
      ctx.restore()
    }

    function draw(t) {
      ctx.clearRect(0, 0, W, H)
      const cx = W / 2, cy = H * (W < 700 ? 0.56 : 0.54), R = Math.min(W, H) * (W < 700 ? 0.3 : 0.36)
      const rot = t * 0.00012, orbitT = t * 0.00009
      const ox = R * (W < 700 ? 1.5 : 1.78), oy = R * 0.44, tilt = -0.14

      // orbit positions (depth decides front/back)
      const orbit = stocks.map((s, i) => {
        const a = orbitT + (i / stocks.length) * Math.PI * 2
        const x = Math.cos(a) * ox, z = Math.sin(a)
        const y = z * oy
        return { s, i, x: cx + x * Math.cos(tilt) - y * Math.sin(tilt), y: cy + x * Math.sin(tilt) + y * Math.cos(tilt), z }
      })
      const ua = orbitT * 1.6 + 0.6, upside = { x: Math.cos(ua) * ox * 1.1, z: Math.sin(ua) }
      upside.y = upside.z * oy * 1.1
      upside.sx = cx + upside.x * Math.cos(tilt) - upside.y * Math.sin(tilt)
      upside.sy = cy + upside.x * Math.sin(tilt) + upside.y * Math.cos(tilt) - R * 0.05

      // orbit path
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(tilt)
      ctx.beginPath(); ctx.ellipse(0, 0, ox, oy, 0, 0, Math.PI * 2)
      ctx.strokeStyle = 'rgba(20,26,34,.12)'; ctx.setLineDash([3, 7]); ctx.lineWidth = 1.2; ctx.stroke(); ctx.restore()

      const ls = Math.max(28, R * 0.19)
      const back = orbit.filter((o) => o.z < 0)
      back.forEach((o) => roundImg(logos[o.i], o.x, o.y, ls * (0.78 + 0.22 * (1 + o.z)), 0.55))
      if (upside.z < 0 && cast.upside) drawCast(cast.upside, upside.sx, upside.sy, R * 0.44, 0.7, Math.sin(ua) > 0)

      // planet body with soft shading
      const g = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R)
      g.addColorStop(0, '#F7F3EC'); g.addColorStop(1, '#DCD4C6')
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill()

      // rotating dotted surface
      for (const [px, py, pz] of pts) {
        const x = px * Math.cos(rot) + pz * Math.sin(rot), z = -px * Math.sin(rot) + pz * Math.cos(rot)
        if (z < 0.05) continue
        const sx = cx + x * R, sy = cy - py * R
        // keep the cut-away wedge clear
        const ang = Math.atan2(sy - cy, sx - cx)
        if (ang > -0.55 && ang < 1.05 && Math.hypot(sx - cx, sy - cy) < R * 0.999) continue
        ctx.globalAlpha = 0.25 + z * 0.55
        ctx.fillStyle = COL.dot; ctx.beginPath(); ctx.arc(sx, sy, 0.6 + z * 1.3, 0, Math.PI * 2); ctx.fill()
      }
      ctx.globalAlpha = 1

      // the cut: concentric strata facing the viewer
      const a0 = -0.55, a1 = 1.05
      const ring = (r, c) => { ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, r, a0, a1); ctx.closePath(); ctx.fillStyle = c; ctx.fill() }
      ring(R, COL.crust); ring(R * 0.86, COL.up); ring(R * 0.55, COL.floor); ring(R * 0.24, COL.core)
      // seams
      ctx.strokeStyle = 'rgba(20,26,34,.18)'; ctx.lineWidth = 1
      ;[0.86, 0.55, 0.24].forEach((k) => { ctx.beginPath(); ctx.arc(cx, cy, R * k, a0, a1); ctx.stroke() })
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a0) * R, cy + Math.sin(a0) * R); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a1) * R, cy + Math.sin(a1) * R)
      ctx.strokeStyle = 'rgba(20,26,34,.28)'; ctx.lineWidth = 1.5; ctx.stroke()
      // rim light
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(20,26,34,.08)'; ctx.lineWidth = 1; ctx.stroke()

      // characters on the planet: floor sits on top, crust stands on the left shoulder
      const bob = reduce ? 0 : Math.sin(t * 0.002) * R * 0.012
      if (cast.floor) drawCast(cast.floor, cx - R * 0.12, cy - R * 0.97 + bob, R * 0.46, 1)
      if (cast.crust) drawCast(cast.crust, cx - R * 0.9, cy + R * 0.5 - bob, R * 0.46, 1)

      orbit.filter((o) => o.z >= 0).forEach((o) => roundImg(logos[o.i], o.x, o.y, ls * (0.78 + 0.22 * (1 + o.z)), 1))
      if (upside.z >= 0 && cast.upside) drawCast(cast.upside, upside.sx, upside.sy, R * 0.44, 1, Math.sin(ua) > 0)
    }

    // characters are anchored at their feet (bottom centre)
    function drawCast(img, x, y, h, alpha, flip = false) {
      const w = h * (img.width / img.height)
      ctx.save(); ctx.globalAlpha = alpha; ctx.translate(x, y)
      if (flip) ctx.scale(-1, 1)
      ctx.drawImage(img, -w / 2, -h, w, h); ctx.restore()
    }

    const loop = (t) => { if (running && visible) draw(t); raf = requestAnimationFrame(loop) }
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting }, { rootMargin: '100px' })
    io.observe(box)
    const ro = new ResizeObserver(() => { size(); if (reduce) draw(0) })
    ro.observe(box)
    size()
    Promise.all([
      Promise.all(stocks.map((s) => load(`/logos/${s.symbol}.png`))),
      load('/scenes/orbit-floor.webp'), load('/scenes/orbit-upside.webp'), load('/scenes/orbit-crust.webp'),
    ]).then(([l, f, u, c]) => {
      logos = l; cast = { floor: f, upside: u, crust: c }
      if (reduce) draw(8000); else raf = requestAnimationFrame(loop)
    })
    return () => { running = false; cancelAnimationFrame(raf); io.disconnect(); ro.disconnect() }
  }, [])

  return (
    <div className="planet" ref={wrap}>
      <canvas ref={canvas} role="img" aria-label="A turning planet cut open to show three layers, crust, upside and floor, with thirteen stock logos orbiting it" />
    </div>
  )
}
