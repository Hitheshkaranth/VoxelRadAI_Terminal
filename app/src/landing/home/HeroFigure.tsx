import { useEffect, useRef } from 'react'
import meta from './heroFigure.json'
import './iso.css' // the anatomy kit's ISO_CSS (scripts/ is not deployed)

// The hero's slice-reading rig (art built by scripts/hero-figure/build.mjs). Scroll drives one number, p from 0 to 1;
// everything on screen is a pure function of it. Moving parts are pre-built groups moved by screen translations
// (an isometric projection is affine); horizontal parts are re-sorted by height whenever their order changes.

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const seg = (p: number, a: number, b: number) => clamp((p - a) / (b - a))
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const [BX, BY, BZ] = meta.basis
const shift = (x: number, y: number, z: number) => `translate(${(x * BX[0] + y * BY[0] + z * BZ[0]).toFixed(2)} ${(x * BX[1] + y * BY[1] + z * BZ[1]).toFixed(2)})`

interface Pose {
  gap: number; ringZ: number; sheet: number; out: number; down: number; draw: number; card: number
}
/** The choreography: spread the stack, sweep the ring up through it, take slice 16 to the light box, draw the recorded box, print. */
function poseAt(p: number): Pose {
  return {
    gap: lerp(meta.gapRest, meta.gapOpen, ease(seg(p, 0.02, 0.28))),
    ringZ: lerp(meta.ring.home, meta.ring.park, ease(seg(p, 0.24, 0.58))),
    sheet: seg(p, 0.22, 0.27) * (1 - seg(p, 0.56, 0.61)),
    out: ease(seg(p, 0.6, 0.7)),
    down: ease(seg(p, 0.7, 0.78)),
    draw: ease(seg(p, 0.78, 0.88)),
    card: ease(seg(p, 0.86, 0.98)),
  }
}
const plateZ = (pose: Pose, i: number) => meta.z0 + i * pose.gap

function readoutAt(p: number, pose: Pose) {
  if (p < 0.02) return `${meta.plates} of 26 DWI slices · SOOP sub-47`
  if (p < 0.27) return 'Spreading the stack'
  if (p < 0.6) {
    const level = pose.ringZ + meta.ring.h / 2
    let best = 0
    for (let i = 1; i < meta.plates; i++) if (Math.abs(plateZ(pose, i) - level) < Math.abs(plateZ(pose, best) - level)) best = i
    return `Scanning · slice ${meta.slices[best]} of 26`
  }
  if (p < 0.78) return 'Slice 16 to the light box'
  if (p < 0.9) return 'Skanda V1 box · recorded read'
  return 'Draft report · a clinician reviews it'
}

/** Scroll progress through the hero: while the hero is pinned (wide screens), how far its tall section has scrolled;
 * otherwise, how far the figure has travelled up through the viewport. */
function progressOf(section: HTMLElement, figure: HTMLElement) {
  if (getComputedStyle(section).getPropertyValue('--rg-pinned').trim() === '1') {
    const r = section.getBoundingClientRect()
    return clamp(-r.top / Math.max(1, r.height - innerHeight))
  }
  const r = figure.getBoundingClientRect(), start = innerHeight * 0.85
  return clamp((start - r.top) / (start + r.height * 0.35))
}

export function HeroFigure({ section }: { section: React.RefObject<HTMLElement | null> }) {
  const host = useRef<HTMLDivElement>(null)
  const readout = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const el = host.current
    if (!el) return
    let cancelled = false, frame = 0, shown = -1
    let kick = () => {}
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    void fetch('/landing/home/hero-figure.svg').then((r) => r.text()).then((svg) => {
      if (cancelled) return
      el.innerHTML = svg
      const q = <T extends Element>(s: string) => el.querySelector<T>(s)
      const sorted = q<SVGGElement>('[data-sorted]')!
      const plates = Array.from({ length: meta.plates }, (_, i) => q<SVGGElement>(`[data-plate="${i}"]`)!)
      const ring = [...el.querySelectorAll<SVGGElement>('[data-move="ring"]')]
      const sheet = q<SVGGElement>('[data-item="sheet"]')!
      const items = {
        sheet, ringFront: q<SVGGElement>('[data-item="ringFront"]')!, yoke: q<SVGGElement>('[data-item="yoke"]')!,
        light: q<SVGGElement>('[data-item="light"]')!, printer: q<SVGGElement>('[data-item="printer"]')!, card: q<SVGGElement>('[data-item="card"]')!,
      }
      const box = q<SVGPathElement>('.rg-box'), tint = q<SVGPathElement>('.rg-box-tint'), dot = q<SVGCircleElement>('.rg-box-dot')
      const cardBody = q<SVGGElement>('[data-card]')!
      const lightLed = items.light.querySelector('.rg-led'), printLed = items.printer.querySelector('.rg-led')
      let order = ''
      const apply = (p: number) => {
        const pose = poseAt(p)
        const keys: [SVGGElement, number][] = []
        plates.forEach((g, i) => {
          let z = plateZ(pose, i), x = 0, y = 0
          if (i === meta.boxPlate) { x = meta.light.x * pose.out; y = meta.light.y * pose.out; z = lerp(z, meta.light.top, pose.down) }
          g.setAttribute('transform', shift(x, y, z))
          const near = pose.sheet > 0.05 && Math.abs(z + meta.plateThickness / 2 - (pose.ringZ + meta.ring.h / 2)) < 4.5
          g.toggleAttribute('data-hot', near)
          keys.push([g, z + meta.plateThickness])
        })
        const ringShift = shift(0, 0, pose.ringZ)
        ring.forEach((g) => g.setAttribute('transform', ringShift))
        sheet.style.opacity = pose.sheet.toFixed(3)
        keys.push([items.sheet, pose.ringZ + meta.ring.h / 2], [items.ringFront, pose.ringZ + meta.ring.h], [items.yoke, meta.yokeKey], [items.light, meta.lightKey], [items.printer, meta.printerKey], [items.card, meta.cardKey])
        keys.sort((a, b) => a[1] - b[1])
        const next = keys.map(([g]) => g.dataset.item).join()
        if (next !== order) { order = next; for (const [g] of keys) sorted.appendChild(g) }
        if (box) box.style.strokeDashoffset = (1 - pose.draw).toFixed(3)
        if (tint) tint.style.opacity = (pose.draw * 0.07).toFixed(3)
        if (dot) dot.style.opacity = pose.draw > 0.02 ? '1' : '0'
        cardBody.setAttribute('transform', shift(0, meta.cardOut * pose.card, 0))
        lightLed?.toggleAttribute('data-on', pose.down > 0.5)
        items.light.toggleAttribute('data-on', pose.down > 0.5)
        printLed?.toggleAttribute('data-on', pose.card > 0.01 && pose.card < 0.99)
        const text = readoutAt(p, pose)
        if (readout.current && readout.current.textContent !== text) readout.current.textContent = text
      }
      if (reduced) { apply(1); return }
      const target = () => (section.current ? progressOf(section.current, el) : 0)
      let current = target(), last = 0
      const tick = (now: number) => {
        const dt = last ? Math.min((now - last) / 1000, 1 / 20) : 1 / 60
        last = now
        const goal = target()
        current += (goal - current) * (1 - Math.exp(-dt / 0.16))
        if (Math.abs(goal - current) < 0.0004) current = goal
        if (current !== shown) { shown = current; apply(current) }
        frame = current === goal ? 0 : requestAnimationFrame(tick)
      }
      kick = () => { if (!frame) { last = 0; frame = requestAnimationFrame(tick) } }
      apply(current)
      addEventListener('scroll', kick, { passive: true })
      addEventListener('resize', kick)
    }).catch(() => { /* the panel stays empty; the page still reads */ })
    return () => { cancelled = true; cancelAnimationFrame(frame); removeEventListener('scroll', kick); removeEventListener('resize', kick) }
  }, [section])
  return <figure className="rg-hero-panel iso" aria-label="Illustration: how a scan is read in RadGenis">
    <div className="rg-fig-corners" aria-hidden="true"><span>Fig 1</span><span>Reading a stroke MRI</span></div>
    <div ref={host} className="rg-fig-host" />
    <figcaption className="rg-fig-foot"><span>Illustration · SOOP sub-47 DWI · Skanda V1 recorded box</span><span ref={readout} className="rg-fig-readout" aria-live="off">{meta.plates} of 26 DWI slices · SOOP sub-47</span></figcaption>
  </figure>
}
