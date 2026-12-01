import { useEffect, useRef, useState } from 'react'
import mri from './mri-hero.json'

// The home hero: a brain MRI with a tumour (3D Slicer's public MRBrainTumor1) in a three-plane reading layout. While
// the hero is pinned on wide screens, scrolling moves the axial view from skull base to vertex; the sagittal and
// coronal locator lines follow the slice. As the sweep reaches the tumour (slices 71-87), the live Skanda V1 read of
// slice 76, recorded on radgenis.com on December 2, 2026, slides in. On phones the sweep loops; reduced motion
// shows the tumour slice still. The video's frames are evenly spaced slices (scripts/render-mri-hero.py).

const DURATION = mri.frames / mri.fps
const START = 76 // the hero opens on the tumour slice with the live read shown
const sliceAt = (fraction: number) => mri.first + (mri.last - mri.first) * fraction
const fractionOf = (slice: number) => (slice - mri.first) / (mri.last - mri.first)
/** Scroll path: hold on the tumour, sweep down to the skull base, then up through the tumour to the vertex. */
const scrollPath = (p: number) => p < 0.08 ? fractionOf(START) : p < 0.45 ? fractionOf(START) * (1 - (p - 0.08) / 0.37) : (p - 0.45) / 0.55
const lineTop = (slice: number) => `${((mri.slices - slice) / (mri.slices - 1)) * 100}%`

export function HeroScan({ section }: { section: React.RefObject<HTMLElement | null> }) {
  const video = useRef<HTMLVideoElement>(null)
  const sag = useRef<HTMLSpanElement>(null)
  const cor = useRef<HTMLSpanElement>(null)
  const label = useRef<HTMLElement>(null)
  const [onTumour, setOnTumour] = useState(true)
  useEffect(() => {
    const v = video.current, sec = section.current
    if (!v || !sec) return
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const pinned = () => getComputedStyle(sec).getPropertyValue('--rg-pinned').trim() === '1'
    let shown = false
    const show = (fraction: number) => {
      const slice = sliceAt(fraction)
      if (sag.current) sag.current.style.top = lineTop(slice)
      if (cor.current) cor.current.style.top = lineTop(slice)
      if (label.current) label.current.textContent = `Axial slice ${Math.round(slice)} of ${mri.slices}`
      const on = slice >= mri.tumour[0] && slice <= mri.tumour[1]
      if (on !== shown) { shown = on; setOnTumour(on) }
    }
    show(fractionOf(START))
    if (still) { v.currentTime = fractionOf(START) * DURATION; return }
    let raf = 0, eased = fractionOf(START)
    const tick = () => {
      raf = requestAnimationFrame(tick)
      if (pinned()) {
        if (!v.paused) v.pause()
        const r = sec.getBoundingClientRect()
        const target = scrollPath(Math.min(1, Math.max(0, -r.top / Math.max(1, r.height - innerHeight))))
        eased += (target - eased) * 0.14
        const t = eased * (DURATION - 1 / mri.fps)
        if (Math.abs(v.currentTime - t) > 1 / 48 && v.readyState >= 2 && !v.seeking) v.currentTime = t
        show(eased)
      } else {
        if (v.paused) void v.play().catch(() => {})
        // The loop plays forward then the browser restarts it; read the slice from the playhead.
        show(Math.min(1, v.currentTime / DURATION))
      }
    }
    const io = new IntersectionObserver(([e]) => {
      cancelAnimationFrame(raf)
      if (e.isIntersecting) raf = requestAnimationFrame(tick)
      else v.pause()
    })
    io.observe(sec)
    return () => { io.disconnect(); cancelAnimationFrame(raf) }
  }, [section])

  return <figure className="rg-hero-panel rg-mri" aria-label="A brain MRI with a tumour, read slice by slice in three planes, with Skanda V1's live read of the tumour slice">
    <div className="rg-mri-top"><span>MRI · T1 · Axial</span><span>MRBrainTumor1 · 3D Slicer sample</span></div>
    <div className="rg-mri-grid">
      <div className="rg-mri-axial">
        <video ref={video} src="/landing/home/mri-tumour-sweep.mp4" poster="/landing/home/mri-tumour-poster.webp" muted playsInline loop preload="auto" aria-hidden="true" />
        <span className="rg-mri-orient rg-mri-r" aria-hidden="true">R</span><span className="rg-mri-orient rg-mri-l" aria-hidden="true">L</span>
        <div className={`rg-mri-read${onTumour ? ' is-on' : ''}`} aria-hidden={!onTumour}>
          <img src="/landing/home/mri-skanda-76.webp" alt="Skanda V1's outline on the tumour, slice 76, from a live read" />
          <div>
            <b>Skanda V1 · live read</b>
            <span>Extra-axial lesion, outlined on slice 76</span>
            <small>Recorded on radgenis.com · Dec 2, 2026 · a draft for review</small>
          </div>
        </div>
      </div>
      <div className="rg-mri-side" aria-hidden="true">
        <div><img src="/landing/home/mri-sagittal.webp" alt="" /><span ref={sag} /><em>Sagittal</em></div>
        <div><img src="/landing/home/mri-coronal.webp" alt="" /><span ref={cor} /><em>Coronal</em></div>
      </div>
    </div>
    <figcaption className="rg-mri-foot"><span>Public research volume · not a patient study</span><b ref={label}>Axial slice {START} of {mri.slices}</b></figcaption>
  </figure>
}
