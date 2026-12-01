import { useEffect, useRef } from 'react'
import sweep from './mr-sweep.json'

// The home hero: a real brain MRI (3D Slicer's public MRHead volume) read slice by slice. While the hero is pinned
// on wide screens, scrolling moves through the axial slices from skull base to vertex, with a sagittal locator line and
// the slice number following; on phones, or without a pinned hero, the sweep plays on a loop. Reduced motion: a still.
// The video's first half runs base to vertex on a cosine path (scripts/render-mr-sweep.py), inverted here so scroll
// maps linearly to slice position.

const HALF = sweep.frames / 2 / sweep.fps

export function HeroScan({ section }: { section: React.RefObject<HTMLElement | null> }) {
  const video = useRef<HTMLVideoElement>(null)
  const line = useRef<HTMLSpanElement>(null)
  const label = useRef<HTMLElement>(null)
  useEffect(() => {
    const v = video.current, sec = section.current
    if (!v || !sec) return
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const pinned = () => getComputedStyle(sec).getPropertyValue('--rg-pinned').trim() === '1'
    const show = (fraction: number) => {
      const pos = sweep.start + (sweep.end - sweep.start) * fraction
      if (line.current) line.current.style.top = `${(1 - pos / (sweep.slices - 1)) * 100}%`
      if (label.current) label.current.textContent = `Axial slice ${Math.round(pos)} of ${sweep.slices}`
    }
    let raf = 0, eased = 0
    const tick = () => {
      raf = requestAnimationFrame(tick)
      if (still) { show(0.5); return }
      if (pinned()) {
        if (!v.paused) v.pause()
        const r = sec.getBoundingClientRect()
        const target = Math.min(1, Math.max(0, -r.top / Math.max(1, r.height - innerHeight)))
        eased += (target - eased) * 0.16
        const t = (Math.acos(1 - 2 * eased) / Math.PI) * HALF
        if (Math.abs(v.currentTime - t) > 1 / 48 && v.readyState >= 2 && !v.seeking) v.currentTime = t
        show(eased)
      } else {
        if (v.paused) void v.play().catch(() => {})
        const n = (v.currentTime * sweep.fps) % sweep.frames
        show(0.5 - 0.5 * Math.cos((2 * Math.PI * n) / sweep.frames))
      }
    }
    // Run only while the hero is on screen.
    const io = new IntersectionObserver(([e]) => {
      cancelAnimationFrame(raf)
      if (e.isIntersecting) raf = requestAnimationFrame(tick)
      else v.pause()
    })
    io.observe(sec)
    return () => { io.disconnect(); cancelAnimationFrame(raf) }
  }, [section])
  return <figure className="rg-hero-panel rg-scan" aria-label="A brain MRI read slice by slice: 3D Slicer's public MRHead volume">
    <div className="rg-scan-top"><span>T1 · Axial</span><span>MRHead · 3D Slicer sample</span></div>
    <video ref={video} src="/landing/home/mr-sweep.mp4" poster="/landing/home/mr-sweep-poster.webp" muted playsInline loop preload="auto" aria-hidden="true" />
    <div className="rg-scan-locator" aria-hidden="true"><img src="/landing/home/mr-locator.webp" alt="" /><span ref={line} /></div>
    <figcaption className="rg-scan-foot"><span>Public teaching volume · no findings shown</span><b ref={label}>Axial slice 105 of 256</b></figcaption>
  </figure>
}
