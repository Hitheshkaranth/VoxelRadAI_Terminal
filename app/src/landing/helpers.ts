// Hooks and helpers shared by the public pages. Kept apart from the components so React fast refresh works.
import { useEffect, useRef } from 'react'

/** Adds data-in once the element scrolls into view; CSS drives the reveal. */
export function useReveal<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { el.dataset.in = 'true'; io.disconnect() } }, { rootMargin: '0px 0px -12% 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return ref
}

export const pct = (v: number, digits = 0) => `${v.toFixed(digits)}%`
export const frac = (k: number, n: number) => `${Number.isInteger(k) ? k : k.toFixed(1)} / ${Number.isInteger(n) ? n : n.toFixed(1)}`

/** In-page anchors (#benchmarks) resolve to the landing page when used on /skanda-0 or /benchmarks. */
export const onLanding = () => typeof location === 'undefined' || location.pathname === '/'
export const anchor = (href: string) => (href.startsWith('#') && !onLanding() ? `/${href}` : href)

export function usePageMeta(title: string, description: string) {
  useEffect(() => {
    document.title = title
    document.querySelector('meta[name="description"]')?.setAttribute('content', description)
    document.querySelector('link[rel="canonical"]')?.setAttribute('href', `https://radgenis.com${location.pathname}`)
  }, [title, description])
}
