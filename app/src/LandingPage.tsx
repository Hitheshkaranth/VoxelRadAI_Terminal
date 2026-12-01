import { useEffect } from 'react'
import './landing/home/home.css'
import { HomeAccess, HomeEvidence, HomeFaqs, HomeFilm, HomeFooter, HomeHero, HomeNav, HomePricing, HomeResources, HomeStack, HomeTeam } from './landing/home/Home'

/** Public landing page. Visual language after edenmed.com (light canvas, black media panels), with RadGenis content. */
export function LandingPage() {
  useEffect(() => { document.title = 'RadGenis · Grounded radiology with Skanda V1' }, [])
  // The page mounts after the browser's own hash jump, so links like /#pricing from other pages land at the top. Re-run it once.
  useEffect(() => {
    const id = decodeURIComponent(location.hash.slice(1))
    if (!id) return
    const frame = requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }))
    return () => cancelAnimationFrame(frame)
  }, [])
  return <div className="rg-page">
    <a className="rg-skip" href="#main">Skip to content</a>
    <HomeNav />
    <main id="main">
      <HomeHero />
      <HomeFilm />
      <HomeStack />
      <HomeEvidence />
      <HomePricing />
      <HomeResources />
      <HomeTeam />
      <HomeFaqs />
      <HomeAccess />
    </main>
    <HomeFooter />
  </div>
}
