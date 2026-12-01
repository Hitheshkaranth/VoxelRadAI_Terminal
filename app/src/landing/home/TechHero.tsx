import { useEffect, useRef, useState } from 'react'
import { img } from '../data'
import { Btn } from './Home'
import { sample } from './ParticleField'

// The Technology hero: a full-screen field of dots that gathers into public scans (an axial brain MRI, an axial CT,
// a chest film) in turn. The pointer pushes dots aside and they spring back; the figure tilts in depth towards the
// pointer; a scan line sweeps down and lights the dots it passes, the way a read moves through an image.
// Off screen it stops; under reduced motion it draws one still frame.

const COUNT = 9000
const SCANS = [['mr-axial-high', 'Axial MRI'], ['mr-sagittal', 'Sagittal MRI'], ['cxr-69598', 'Chest X-ray']] as const
const HOLD = 6500

export function TechHero() {
  const section = useRef<HTMLElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [scan, setScan] = useState(0)
  const hud = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const el = section.current, cv = canvas.current
    if (!el || !cv) return
    const ctx = cv.getContext('2d')!
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const shapes: Float32Array[] = []
    const depth = new Float32Array(COUNT), size = new Float32Array(COUNT)
    const px = new Float32Array(COUNT), py = new Float32Array(COUNT), vx = new Float32Array(COUNT), vy = new Float32Array(COUNT)
    for (let i = 0; i < COUNT; i++) { depth[i] = Math.random() * 2 - 1; size[i] = 0.7 + Math.random() * 1.1; px[i] = Math.random(); py[i] = Math.random() }
    let w = 0, h = 0, raf = 0, on = false, target = 0, since = performance.now()
    const pointer = { x: -9999, y: -9999, sx: 0.5, sy: 0.5, tx: 0.5, ty: 0.5, inside: false }
    const resize = () => {
      const dpr = Math.min(2, devicePixelRatio || 1)
      w = cv.clientWidth; h = cv.clientHeight
      cv.width = w * dpr; cv.height = h * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    // Place the figure on the right on wide screens (the headline sits left), centred and lower on narrow ones.
    const frame = () => {
      const wide = w > 900
      const s = wide ? Math.min(h * 1.12, w * 0.62) : Math.min(w * 0.98, h * 0.44)
      return { s, cx: wide ? w * 0.66 : w / 2, cy: wide ? h * 0.53 : h * 0.75 }
    }
    const draw = (now: number) => {
      raf = 0
      const shape = shapes[target]
      if (!shape) return
      if (!still && now - since > HOLD) { target = (target + 1) % shapes.length; since = now; setScan(target) }
      pointer.sx += (pointer.tx - pointer.sx) * 0.06; pointer.sy += (pointer.ty - pointer.sy) * 0.06
      const { s, cx, cy } = frame()
      const tiltY = (pointer.sx - 0.5) * 0.9, tiltX = (pointer.sy - 0.5) * -0.6
      const cy1 = Math.cos(tiltY), sy1 = Math.sin(tiltY), cx1 = Math.cos(tiltX), sx1 = Math.sin(tiltX)
      const scanY = still ? 0.5 : ((now - since) / HOLD) * 1.3 - 0.15
      ctx.clearRect(0, 0, w, h)
      const R = 110
      for (let i = 0; i < COUNT; i++) {
        // target in 3D: the scan plane with a little depth, rotated towards the pointer
        const ux = shape[i * 2] - 0.5, uy = shape[i * 2 + 1] - 0.5, uz = depth[i] * 0.06
        const x1 = ux * cy1 + uz * sy1, z1 = -ux * sy1 + uz * cy1
        const y1 = uy * cx1 - z1 * sx1, z2 = uy * sx1 + z1 * cx1
        const persp = 1 / (1 + z2 * 0.9)
        const tx = cx + x1 * s * persp, ty = cy + y1 * s * persp
        let ax = (tx / w - px[i]) * (still ? 1 : 0.055), ay = (ty / h - py[i]) * (still ? 1 : 0.055)
        if (!still) {
          const dx = px[i] * w - pointer.x, dy = py[i] * h - pointer.y, d2 = dx * dx + dy * dy
          if (d2 < R * R) { const f = (1 - Math.sqrt(d2) / R) * 0.012; const d = Math.sqrt(d2) || 1; ax += (dx / d) * f; ay += (dy / d) * f }
          vx[i] = (vx[i] + ax) * 0.82; vy[i] = (vy[i] + ay) * 0.82
          px[i] += vx[i]; py[i] += vy[i]
        } else { px[i] += ax; py[i] += ay }
        const x = px[i] * w, y = py[i] * h
        const lit = Math.max(0, 1 - Math.abs(uy + 0.5 - scanY) * 14)
        const near = pointer.inside ? Math.max(0, 1 - Math.hypot(x - pointer.x, y - pointer.y) / (R * 1.6)) : 0
        const warm = Math.max(lit, near)
        const a = 0.35 + 0.45 * (1 - (z2 + 0.06) * 4) + warm * 0.4
        ctx.fillStyle = warm > 0.05 ? `rgba(233,${Math.round(220 - 58 * warm)},${Math.round(200 - 141 * warm)},${Math.min(1, a)})` : `rgba(226,226,226,${Math.min(1, a) * 0.8})`
        const r = size[i] * persp * (1 + warm * 0.6)
        ctx.fillRect(x - r / 2, y - r / 2, r, r)
      }
      // the scan line itself
      if (!still && scanY > 0 && scanY < 1) {
        const y = cy + (scanY - 0.5) * s, g = ctx.createLinearGradient(cx - s * 0.6, 0, cx + s * 0.6, 0)
        g.addColorStop(0, 'rgba(233,162,59,0)'); g.addColorStop(0.5, 'rgba(233,162,59,.55)'); g.addColorStop(1, 'rgba(233,162,59,0)')
        ctx.fillStyle = g; ctx.fillRect(cx - s * 0.6, y, s * 1.2, 1)
      }
      if (hud.current) hud.current.textContent = pointer.inside ? `x ${Math.round(pointer.x)} · y ${Math.round(pointer.y)}` : 'Move the pointer'
      if (on && !still) raf = requestAnimationFrame(draw)
    }
    const kick = () => { if (!raf) raf = requestAnimationFrame(draw) }
    const move = (e: PointerEvent) => {
      const r = cv.getBoundingClientRect()
      pointer.x = e.clientX - r.left; pointer.y = e.clientY - r.top; pointer.inside = true
      pointer.tx = pointer.x / r.width; pointer.ty = pointer.y / r.height
    }
    const leave = () => { pointer.x = pointer.y = -9999; pointer.inside = false; pointer.tx = pointer.ty = 0.5 }
    el.addEventListener('pointermove', move); el.addEventListener('pointerleave', leave)
    const ro = new ResizeObserver(() => { resize(); kick() }); ro.observe(cv)
    const io = new IntersectionObserver(([e]) => { on = e.isIntersecting; if (on) kick() }); io.observe(el)
    let cancelled = false
    Promise.all(SCANS.map(([f]) => new Promise<HTMLImageElement>((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = img(f) })))
      .then((ims) => { if (cancelled) return; ims.forEach((im) => shapes.push(sample(im, COUNT))); since = performance.now(); kick() })
      .catch(() => {})
    resize()
    return () => { cancelled = true; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); el.removeEventListener('pointermove', move); el.removeEventListener('pointerleave', leave) }
  }, [])

  return <section ref={section} className="rg-tech-hero" aria-labelledby="tech-title">
    <canvas ref={canvas} aria-hidden="true" />
    <div className="rg-tech-hero-copy">
      <span className="rg-tech-kicker">Technology</span>
      <h1 id="tech-title">One workspace.<br />One grounded model.<br /><em>Every read reviewable.</em></h1>
      <p>The reading workspace, Skanda V1 and the open Skanda-0 weights, built together so every finding can be checked against its pixels.</p>
      <div className="rg-row"><Btn href="/#access" tone="light" arrow>Request access</Btn><Btn href="/demo" tone="dark">Try the demo</Btn></div>
    </div>
    <div className="rg-tech-hud" aria-hidden="true">
      <span>{SCANS[scan][1]} · {String(scan + 1).padStart(2, '0')} / {String(SCANS.length).padStart(2, '0')}</span>
      <span ref={hud}>Move the pointer</span>
    </div>
    <p className="rg-tech-src">Dots sampled from public scans: 3D Slicer MRHead and a ChestX-Det film</p>
  </section>
}
