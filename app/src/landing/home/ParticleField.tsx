import { useEffect, useRef } from 'react'

const COUNT = 4200

/** Sample `count` points from an image, weighted towards bright pixels, as fractions of the image (0..1). */
export function sample(image: HTMLImageElement, count: number): Float32Array {
  const size = 180
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(image, 0, 0, size, size)
  const { data } = ctx.getImageData(0, 0, size, size)
  const lum = new Float32Array(size * size)
  for (let i = 0; i < lum.length; i++) lum[i] = (data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11) / 255
  // Edges carry the anatomy (gyri, ribs, the skull's outline); brightness alone would fill the head evenly.
  const weights = new Float32Array(size * size)
  let total = 0
  for (let y = 1; y < size - 1; y++) for (let x = 1; x < size - 1; x++) {
    const i = y * size + x
    const l = lum[i]
    if (l < 0.12) continue
    const edge = Math.hypot(lum[i + 1] - lum[i - 1], lum[i + size] - lum[i - size])
    const w = (edge > 0.05 ? Math.min(1, edge * 3) ** 1.6 : 0) + l ** 4 * 0.12
    weights[i] = w
    total += w
  }
  const points = new Float32Array(count * 2)
  for (let p = 0; p < count; p++) {
    let r = Math.random() * total
    let i = 0
    while (i < weights.length - 1 && (r -= weights[i]) > 0) i++
    points[p * 2] = ((i % size) + Math.random()) / size
    points[p * 2 + 1] = (Math.floor(i / size) + Math.random()) / size
  }
  return points
}

/** A field of dots that gathers into the active scan, the way the reference's stats band forms its figures. */
export function ParticleField({ sources, active, label }: { sources: string[]; active: number; label: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const state = useRef<{ shapes: Float32Array[]; target: number; kick: () => void }>({ shapes: [], target: active, kick: () => {} })

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')!
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    const pos = new Float32Array(COUNT * 2)
    const speed = new Float32Array(COUNT)
    for (let i = 0; i < COUNT; i++) { pos[i * 2] = Math.random(); pos[i * 2 + 1] = Math.random(); speed[i] = 0.025 + Math.random() * 0.05 }
    let width = 0, height = 0, frame = 0, visible = false, gathered = false, cancelled = false
    const resize = () => {
      const dpr = Math.min(2, devicePixelRatio || 1)
      width = canvas.clientWidth; height = canvas.clientHeight
      canvas.width = width * dpr; canvas.height = height * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    const draw = (t: number) => {
      frame = 0
      const shape = state.current.shapes[state.current.target]
      const box = Math.min(height * 0.94, width * 0.62)
      const ox = (width - box) / 2, oy = (height - box) / 2
      ctx.clearRect(0, 0, width, height)
      ctx.fillStyle = '#2b2b2b'
      for (let i = 0; i < COUNT; i++) {
        let x = pos[i * 2], y = pos[i * 2 + 1]
        if (shape && gathered) {
          // Positions are kept in canvas fractions; the scan's points are mapped into a centred square first.
          const tx = (ox + shape[i * 2] * box) / width, ty = (oy + shape[i * 2 + 1] * box) / height
          const k = reduced ? 1 : speed[i]
          x += (tx - x) * k; y += (ty - y) * k
          pos[i * 2] = x; pos[i * 2 + 1] = y
        }
        const wobble = reduced ? 0 : Math.sin(t / 900 + i) * 0.6
        ctx.globalAlpha = 0.3 + (i % 5) * 0.1
        ctx.fillRect(x * width + wobble, y * height + wobble, 1.2, 1.2)
      }
      if (visible && !reduced) frame = requestAnimationFrame(draw)
    }
    const start = () => { if (!frame) frame = requestAnimationFrame(draw) }
    state.current.kick = start
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      if (visible) { if (entry.intersectionRatio > 0.25) gathered = true; start() }
    }, { threshold: [0, 0.3] })
    const ro = new ResizeObserver(() => { resize(); start() })
    resize()
    Promise.all(sources.map((src) => new Promise<Float32Array>((resolve, reject) => {
      const image = new Image()
      image.onload = () => resolve(sample(image, COUNT))
      image.onerror = reject
      image.src = src
    }))).then((shapes) => { if (!cancelled) { state.current.shapes = shapes; start() } }).catch(() => { /* the field stays scattered */ })
    io.observe(canvas)
    ro.observe(canvas)
    return () => { cancelled = true; cancelAnimationFrame(frame); io.disconnect(); ro.disconnect() }
  }, [sources])

  // A new target restarts the loop (and, with reduced motion, draws the one frame it needs).
  useEffect(() => { state.current.target = active; state.current.kick() }, [active])

  return <canvas ref={canvasRef} className="rg-particles" role="img" aria-label={label} />
}
