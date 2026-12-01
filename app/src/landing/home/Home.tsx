import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Accordion } from 'radix-ui'
import { ArrowRight, ArrowUpRight, Brain, Check, FileImage, Menu, Minus, Play, Plus, ScanLine, Server, Stethoscope, Microscope, X, BookOpen, Package, Globe } from 'lucide-react'
import { track } from '@vercel/analytics'
import { faqs, img } from '../data'
import { anchor, useReveal } from '../helpers'
import { BrandIcon, type Brand } from '../../components/BrandIcon'
import { BUILDS, downloadCommand } from '../../lib/openModels'
import { ParticleField } from './ParticleField'
import { HeroScan } from './HeroScan'

const repo = 'https://github.com/Hitheshkaranth/VoxelRadAI_Terminal/blob/main/'
const failureReport = `${repo}docs/validation/2026-11-02-labeled-case-failure-report.md`
const readerGuide = `${repo}docs/reading-with-skanda.md`

/* ------------------------------------------------------------------ shared */

/** Small rectangular button: dark gradient for the primary action, pale grey for the secondary one. */
export function Btn({ href, children, tone = 'dark', arrow = false, onClick }: { href: string; children: ReactNode; tone?: 'dark' | 'light'; arrow?: boolean; onClick?: () => void }) {
  return <a className={`rg-btn rg-btn-${tone}`} href={href} onClick={onClick}>{children}{arrow && <ArrowRight size={15} strokeWidth={1.8} aria-hidden="true" />}</a>
}

/** Fades and un-blurs its children once they scroll into view. */
export function Reveal({ as: Tag = 'div', className, children, ...rest }: { as?: 'div' | 'header' | 'article'; className?: string; children: ReactNode; id?: string }) {
  const ref = useReveal<HTMLDivElement>()
  return <Tag ref={ref} className={`rg-reveal ${className ?? ''}`} {...rest}>{children}</Tag>
}

function Wordmark({ light = false }: { light?: boolean }) {
  return <span className="rg-wordmark" data-light={light}><img src="/skanda-mark.png" alt="" width={22} height={22} />RadGenis</span>
}

/* ------------------------------------------------------------------ nav */

// Site pages, as on the reference: the home page stays short and the depth lives on these.
const links = [['Technology', '/technology'], ['Impact', '/impact'], ['Research', '/benchmarks'], ['About', '/about'], ['Docs', '/docs']] as const

export function HomeNav() {
  const [scrolled, setScrolled] = useState(false)
  const [open, setOpen] = useState(false)
  const sheet = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const on = () => setScrolled(scrollY > 24)
    on()
    addEventListener('scroll', on, { passive: true })
    return () => removeEventListener('scroll', on)
  }, [])
  useEffect(() => { if (open) sheet.current?.showModal(); else sheet.current?.close() }, [open])
  return <header className="rg-nav" data-scrolled={scrolled}>
    <div className="rg-nav-bar">
      <a href={anchor('#top')} aria-label="RadGenis home"><Wordmark /></a>
      <nav aria-label="Main">{links.map(([label, href]) => <a key={href} href={anchor(href)} aria-current={typeof location !== 'undefined' && href === location.pathname ? 'page' : undefined}>{label}</a>)}</nav>
      <div className="rg-nav-end">
        <Btn href="/workspace" tone="light" arrow>Sign in</Btn>
        <Btn href={anchor('#access')}>Request access</Btn>
        <button type="button" className="rg-nav-menu" aria-label="Open menu" onClick={() => setOpen(true)}><Menu size={20} /></button>
      </div>
    </div>
    <dialog ref={sheet} className="rg-sheet" aria-label="Menu" onClose={() => setOpen(false)}>
      <div className="rg-sheet-top"><Wordmark /><button type="button" aria-label="Close menu" onClick={() => setOpen(false)}><X size={22} /></button></div>
      <ol>{links.map(([label, href], i) => <li key={href}><a href={anchor(href)} onClick={() => setOpen(false)}><span>{String(i + 1).padStart(2, '0')}</span>{label}<ArrowUpRight size={18} /></a></li>)}</ol>
      <div className="rg-row"><Btn href={anchor('#access')} arrow onClick={() => setOpen(false)}>Request access</Btn><Btn href="/workspace" tone="light">Sign in</Btn></div>
    </dialog>
  </header>
}

/* ------------------------------------------------------------------ 1 · hero */

export function HomeHero() {
  const section = useRef<HTMLElement>(null)
  return <section ref={section} className="rg-hero" id="top" aria-labelledby="hero-title">
    <div className="rg-hero-pin">
      <div className="rg-hero-copy">
        <h1 id="hero-title">Grounded<br />Radiology</h1>
        <hr />
        <div className="rg-hero-foot">
          <p className="rg-lead">Skanda V1 reads X-ray, CT and MRI, drafts the report and points to the pixels behind every finding.</p>
          <div className="rg-row"><Btn href="#technology" arrow>How Skanda reads</Btn><Btn href="/demo" tone="light">Try the demo</Btn></div>
          <a className="rg-hero-note" href="/skanda-0"><BrandIcon name="huggingface" size={15} />Skanda-0 is open source · bf16, int8 and int4<ArrowUpRight size={13} /></a>
          <p className="rg-hero-scroll" aria-hidden="true"><span />Scroll through the scan</p>
        </div>
      </div>
      <HeroScan section={section} />
    </div>
  </section>
}

/* ------------------------------------------------------------------ 2 · film */

const chapters = [['0:00', 'Import', 0], ['0:06', 'Read a CT', 6.3], ['0:28', 'Analyse', 27.7], ['0:41', 'Review', 40.7], ['0:49', 'Report', 49.2], ['1:03', 'Deliver', 63.2], ['1:16', 'Live X-ray read', 75.6], ['1:31', 'Live CT read', 91], ['1:50', 'Live MRI read', 110]] as const

export function HomeFilm() {
  const video = useRef<HTMLVideoElement>(null)
  const [started, setStarted] = useState(false)
  const play = (at?: number) => {
    const v = video.current
    if (!v) return
    if (at !== undefined) v.currentTime = at
    void v.play()
    if (!started) { setStarted(true); track('demo_play', { at: at ?? 0 }) }
  }
  return <section className="rg-section rg-film" id="demo" aria-labelledby="film-title">
    <Reveal as="header" className="rg-head">
      <h2 id="film-title">Turning pixels into<br />findings you can check.</h2>
      <p className="rg-lead">A report is only as useful as the evidence behind it. Watch a study go through the workspace, from import to a protected share, then live Skanda V1 reads of a chest X-ray, a chest CT and a brain MRI on radgenis.com, recorded on December 2, 2026.</p>
    </Reveal>
    <Reveal className="rg-film-frame">
      {!started && <img className="rg-film-cover" src="/landing/home/reader.webp" alt="A clinician reviewing a chest film in the RadGenis workspace, with Skanda's recorded cardiomegaly outline on screen" loading="lazy" />}
      <video ref={video} src="/landing/workspace-tour.mp4" poster="/landing/workspace-tour-poster.jpg" preload="none" playsInline controls={started} onPlay={() => setStarted(true)} aria-label="A study going through the RadGenis workspace, from import to a protected share" />
      {!started && <button type="button" className="rg-film-play" onClick={() => play()}><span><Play size={16} fill="currentColor" /></span>Play the walkthrough · 2:00</button>}
    </Reveal>
    <ol className="rg-chapters" aria-label="Chapters">{chapters.map(([t, label, at]) => <li key={t}><button type="button" onClick={() => play(at)}><b>{t}</b>{label}</button></li>)}</ol>
  </section>
}

/* ------------------------------------------------------------------ 3 · stack tabs */

const int8 = BUILDS.find((b) => b.recommended) ?? BUILDS[0]
const layers = [
  { key: 'Workspace', title: 'Reading workspace', text: 'A browser workspace for X-ray, CT and MRI: multiplanar volumes, window presets, measurements and a structured report. Every finding Skanda drafts sits beside the source image until a clinician accepts, edits or rejects it.', cta: ['Try the demo', '/demo'], media: <img src="/landing/home/monitor.webp" alt="The RadGenis workspace on a monitor, reading a held-out chest CT volume" loading="lazy" className="rg-contain" /> },
  { key: 'Skanda V1', title: 'Skanda V1', text: 'The model the hosted workspace serves: Qwen3-VL-30B-A3B with SAM 2.1 outlines. It names each finding, places a box, draws an outline and writes the draft, in about 6 seconds a read. Both screens show reads recorded in the app.', cta: ['See the benchmarks', '/benchmarks'], media: <img src="/landing/home/workstation.webp" alt="Two monitors with recorded Skanda V1 reads: a cardiomegaly outline on a chest film and an infarct box on a diffusion MRI" loading="lazy" /> },
  { key: 'Open weights', title: 'Skanda-0, open source', text: `The earlier run 3 is published on Hugging Face in bf16, int8 and int4 under CC BY-NC 4.0. The int8 build is ${int8.size} and effectively lossless; serve it yourself and connect it to the workspace.`, cta: ['Get Skanda-0', '/skanda-0'], media: <pre className="rg-term" aria-label="Download command"><span># int8 · {int8.size}</span>{`\n$ ${downloadCommand(int8.repo)}\n`}<span>{'\n# then serve it and set the model\n# address in workspace settings'}</span></pre> },
] as const

export function HomeStack() {
  const section = useRef<HTMLElement>(null)
  const [state, setState] = useState({ index: 0, progress: 0 })
  useEffect(() => {
    const el = section.current
    if (!el) return
    let frame = 0
    const update = () => {
      frame = 0
      const r = el.getBoundingClientRect()
      const span = Math.max(1, r.height - innerHeight)
      const p = Math.min(0.9999, Math.max(0, -r.top / span)) * layers.length
      setState({ index: Math.floor(p), progress: p % 1 })
    }
    const on = () => { if (!frame) frame = requestAnimationFrame(update) }
    update()
    addEventListener('scroll', on, { passive: true })
    addEventListener('resize', on)
    return () => { cancelAnimationFrame(frame); removeEventListener('scroll', on); removeEventListener('resize', on) }
  }, [])
  const go = (n: number) => {
    const el = section.current
    if (!el) return
    const span = el.offsetHeight - innerHeight
    scrollTo({ top: el.offsetTop + (span * (n + 0.05)) / layers.length, behavior: 'smooth' })
  }
  return <section ref={section} className="rg-stack" id="technology" aria-labelledby="stack-title" style={{ ['--steps' as string]: layers.length }}>
    <div className="rg-stack-sticky">
      <div className="rg-stack-head">
        <div><h2 id="stack-title">RadGenis is built to keep<br />every read reviewable.</h2><p className="rg-lead">From the first pixel to the clinician’s sign-off: one workspace, one grounded model, open weights.</p></div>
        <div className="rg-tabs" role="tablist" aria-label="Layers">{layers.map((l, n) => <button key={l.key} type="button" role="tab" aria-selected={n === state.index} onClick={() => go(n)}><span>{String(n + 1).padStart(2, '0')}</span>{l.key}<i style={{ transform: `scaleX(${n < state.index ? 1 : n === state.index ? state.progress : 0})` }} /></button>)}</div>
      </div>
      <div className="rg-stack-body">
        <div className="rg-stack-media">{layers.map((l, n) => <div key={l.key} data-on={n === state.index}>{l.media}</div>)}</div>
        <div className="rg-stack-text">{layers.map((l, n) => <article key={l.key} data-on={n === state.index} aria-hidden={n !== state.index}>
          <div className="rg-stack-inline" aria-hidden="true">{l.media}</div><h3>{l.title}</h3><p>{l.text}</p><Btn href={l.cta[1]} arrow>{l.cta[0]}</Btn>
        </article>)}</div>
      </div>
    </div>
  </section>
}

/* ------------------------------------------------------------------ 4 · evidence */

const stats = [
  { value: '691', label: 'held-out benchmark cases', scan: 'mr-axial-high', alt: 'axial MR head' },
  { value: '2,584', label: 'pre-registered confirmatory cases', scan: 'mr-sagittal', alt: 'sagittal MR head' },
  { value: '3×', label: 'radiologists per chest film', scan: 'cxr-69598', alt: 'chest film' },
]
const scanSources = stats.map((s) => img(s.scan))
const badges: [ReactNode, string][] = [
  [<BrandIcon key="q" name="qwen" size={26} mono />, 'Qwen3-VL'], [<BrandIcon key="m" name="meta" size={26} mono />, 'SAM 2'],
  [<Microscope key="x" size={26} strokeWidth={1.4} />, 'TorchXRayVision'], [<Stethoscope key="c" size={26} strokeWidth={1.4} />, 'ChestX-Det'],
  [<Brain key="b" size={26} strokeWidth={1.4} />, 'MSD · ISLES'], [<ScanLine key="d" size={26} strokeWidth={1.4} />, 'DeepLesion'],
  [<FileImage key="f" size={26} strokeWidth={1.4} />, 'DICOM'], [<Server key="o" size={26} strokeWidth={1.4} />, 'Orthanc'],
]
const tiles = [['39%', 'Chest X-ray', 'right finding type named'], ['68%', 'CT', 'right finding type named'], ['84%', 'MRI', 'right finding type named']] as const

export function HomeEvidence() {
  const [active, setActive] = useState(0)
  const [cycle, setCycle] = useState(0)
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const t = setTimeout(() => setActive((n) => (n + 1) % stats.length), 5200)
    return () => clearTimeout(t)
  }, [active, cycle])
  return <section className="rg-section rg-evidence" id="evidence" aria-labelledby="evidence-title">
    <Reveal as="header" className="rg-head rg-center"><h2 id="evidence-title">Measured on held-out cases,<br />not on demos</h2></Reveal>
    <div className="rg-stats" role="tablist" aria-label="Evaluation">{stats.map((s, n) => <button key={s.value} type="button" role="tab" aria-selected={n === active} onClick={() => { setActive(n); setCycle((c) => c + 1) }}>
      <b>{s.value}</b><span>{s.label}</span>{n === active && <i key={`${active}-${cycle}`} />}
    </button>)}</div>
    <div className="rg-field"><ParticleField sources={scanSources} active={active} label={`Dots gathering into an ${stats[active].alt}`} /></div>

    <ul className="rg-badges" aria-label="Built on and evaluated with">{badges.map(([icon, name]) => <li key={name}><span>{icon}</span>{name}</li>)}</ul>
    <Reveal className="rg-tiles">
      {tiles.map(([v, m, l]) => <div key={m} className="rg-tile"><b>{v}</b><span><strong>{m}</strong> · {l}</span></div>)}
      <a className="rg-tile rg-tile-more" href="/benchmarks">Skanda V1 on held-out cases, with MedGemma and MAIRA-2 <ArrowRight size={14} /></a>
    </Reveal>
    <p className="rg-fine">Skanda V1 also clears 76%, 91% and 94% of normal X-ray, CT and MRI cases. On the confirmatory set it outlined 36% of findings overall, so every finding stays a draft until a clinician signs it off.</p>
  </section>
}

/* ------------------------------------------------------------------ 5 · pricing */

const steps = [
  ['Send the image', 'Your application posts a de-identified X-ray, CT slice or MRI image to Skanda V1 with an organisation API key, as an OpenAI-compatible chat completions request.'],
  ['Get candidate findings', 'Skanda returns candidate findings with boxes and outlines, measurements where it can make them, and a draft report.'],
  ['The radiologist decides', 'Candidates appear in your reporting software, where a radiologist reviews, edits or rejects each one. Nothing is filed without that review.'],
] as const
const tiers = [
  { name: 'Research & evaluation', who: 'For researchers and teams deciding whether Skanda fits their work.', points: ['Hosted workspace access', 'A sandbox API key with about 20 reads a day', 'De-identified images only, for research use'] },
  { name: 'Pilots & integration', who: 'For practices and teleradiology groups trying Skanda’s drafts inside their own reporting software.', points: ['API access for evaluation and supervised pilots, under a research agreement', 'Higher daily read limits, agreed with you', 'Onboarding support for your integration', 'Hosted workspace for your readers'], featured: true },
  { name: 'Enterprise & on-premise', who: 'For organisations that need the model on a dedicated GPU or their own hardware.', points: ['Dedicated GPU capacity or on-premise deployment', 'Served in bf16: about 68 GB of GPU memory while reading, 93 GB at peak', 'Tested on NVIDIA DGX Spark; other GPUs sized on request', 'A signed data agreement for any model-improvement use'] },
]

export function HomePricing() {
  return <section className="rg-section" id="pricing" aria-labelledby="pricing-title">
    <Reveal as="header" className="rg-head rg-head-split">
      <h2 id="pricing-title">Skanda in your software.</h2>
      <p className="rg-lead">Connect Skanda V1 to your application or reporting software through an OpenAI-compatible API. It drafts; your radiologists review every finding in the tools they already use.</p>
    </Reveal>
    <ol className="rg-steps">{steps.map(([t, d], n) => <li key={t}><span>{String(n + 1).padStart(2, '0')}</span><h3>{t}</h3><p>{d}</p></li>)}</ol>
    <Reveal className="rg-plans">{tiers.map((t) => <article key={t.name} className="rg-plan" data-featured={!!t.featured}>
      <h3>{t.name}</h3><p>{t.who}</p>
      <ul>{t.points.map((p) => <li key={p}><Check size={14} aria-hidden="true" />{p}</li>)}</ul>
      <div className="rg-plan-foot"><span>Pricing on request</span><Btn href="#access" tone={t.featured ? 'light' : 'dark'} arrow>Contact us</Btn></div>
    </article>)}</Reveal>
    <p className="rg-fine">RadGenis and Skanda are research and review-support software, not a cleared medical device. Clinical use needs regulatory clearance, such as from CDSCO in India, which has not been obtained. API reads are not used for model training. <a href="/docs">Read the API docs</a>.</p>
  </section>
}

/* ------------------------------------------------------------------ 6 · resources */

const resources = [
  { tag: 'Benchmarks', title: 'Skanda V1 against MedGemma and MAIRA-2', href: '/benchmarks', image: 'cxr-45707-heat' },
  { tag: 'Report', title: 'Where Skanda falls short: the labelled-case fault report', href: failureReport, image: 'soop-47-16-reference' },
  { tag: 'Guide', title: 'Reading with Skanda: serve the model and connect it', href: readerGuide, image: 'lidc-0001-nodule-skanda' },
]

export function HomeResources() {
  return <section className="rg-section" id="resources" aria-labelledby="resources-title">
    <h2 id="resources-title" className="rg-rule-title">Research</h2>
    <div className="rg-resources">
      <a className="rg-feature" id="weights" href="/skanda-0">
        <img src={img('mrtumor1-76-skanda')} alt="" loading="lazy" />
        <span className="rg-feature-card"><span className="rg-tag rg-tag-glass">Open source</span><b>Skanda-0: open weights for grounded radiology</b><small>bf16, int8 and int4 builds on Hugging Face, under CC BY-NC 4.0.</small></span>
      </a>
      <ul>{resources.map((r) => <li key={r.title}><a href={r.href} {...(r.href.startsWith('http') ? { target: '_blank', rel: 'noreferrer' } : {})}>
        <img src={img(r.image)} alt="" loading="lazy" /><span><span className="rg-tag">{r.tag}</span><b>{r.title}</b></span>
      </a></li>)}</ul>
    </div>
  </section>
}

/* ------------------------------------------------------------------ 7 · team */

type Profile = readonly [label: string, href: string, handle: string]
const brandOf: Record<string, Brand> = { GitHub: 'github', 'Hugging Face': 'huggingface', X: 'x' }
export const team: readonly { name: string; role: string; photo: string; bio: string; profiles: readonly Profile[] }[] = [
  { name: 'Hithesh Karanth', role: 'Co-Founder & CTO', photo: '/team/hithesh-karanth.webp', bio: 'Builds the reading workspace, the volume viewer and the Skanda models, from training to benchmarks.', profiles: [['GitHub', 'https://github.com/Hitheshkaranth', '@Hitheshkaranth'], ['Hugging Face', 'https://huggingface.co/hitheshkaranth', 'hitheshkaranth'], ['X', 'https://x.com/HitheshKaranth', '@HitheshKaranth'], ['Website', 'https://hitheshkaranth.dev', 'hitheshkaranth.dev']] },
  { name: 'Dr Skanda Kumar Udupa', role: 'Co-Founder & CMO · Radiologist', photo: '/team/skanda-kumar-udupa.webp', bio: 'Radiologist and clinical lead: sets what the models must find and reviews their outlines and reports.', profiles: [['X', 'https://x.com/skandaudupa14g1', '@skandaudupa14g1']] },
  { name: 'Karishma Karanth', role: 'Co-Founder & COO', photo: '/team/karishma-karanth.webp', bio: 'Runs operations, partnerships and clinical pilots. MBA, University of Leeds, UK (2025).', profiles: [['LinkedIn', 'https://www.linkedin.com/in/karishma-k09/', 'karishma-k09'], ['X', 'https://x.com/Karishmakj67', '@Karishmakj67']] },
]

export function HomeTeam() {
  return <section className="rg-section" id="about" aria-labelledby="team-title">
    <Reveal as="header" className="rg-head rg-head-split">
      <h2 id="team-title">The people behind RadGenis.</h2>
      <p className="rg-lead">A radiologist, an engineer and an operator. The workspace, Skanda V1, the open-source Skanda-0 and every benchmark here are built in-house. <a className="rg-link" href="/skanda-0#cite">Cite Skanda-0</a></p>
    </Reveal>
    <div className="rg-team">{team.map((m) => {
      const plain = m.name.replace(' ', ' ')
      return <article key={m.name}>
        <div className="rg-photo"><img src={m.photo} alt={`Portrait of ${plain}`} width={640} height={800} loading="lazy" decoding="async" /></div>
        <p className="rg-role">{m.role}</p><h3>{m.name}</h3><p>{m.bio}</p>
        <ul className="rg-social">{m.profiles.map(([label, href, handle]) => <li key={label}><a href={href} target="_blank" rel="noreferrer" aria-label={`${plain} on ${label} (${handle})`} title={handle} onClick={() => track('profile_open', { site: label, who: plain })}>
          {brandOf[label] ? <BrandIcon name={brandOf[label]} size={15} mono /> : label === 'LinkedIn' ? <span className="rg-in" aria-hidden="true">in</span> : <Globe size={15} aria-hidden="true" />}
        </a></li>)}</ul>
      </article>
    })}</div>
  </section>
}

/* ------------------------------------------------------------------ 8 · FAQ */

export function HomeFaqs() {
  return <section className="rg-section rg-faqs" id="faqs" aria-labelledby="faq-title">
    <h2 id="faq-title">Questions</h2>
    <Accordion.Root type="single" collapsible className="rg-faq-list">{faqs.map(([q, a, link]) => <Accordion.Item key={q} value={q} className="rg-faq">
      <Accordion.Header><Accordion.Trigger>{q}<Plus size={18} className="rg-faq-open" aria-hidden="true" /><Minus size={18} className="rg-faq-close" aria-hidden="true" /></Accordion.Trigger></Accordion.Header>
      <Accordion.Content className="rg-faq-a"><p>{a}{link && <> <a className="rg-link" href={link.href}>{link.label}</a></>}</p></Accordion.Content>
    </Accordion.Item>)}</Accordion.Root>
  </section>
}

/* ------------------------------------------------------------------ 9 · access band */

const roles = ['Radiologist', 'Radiology resident', 'Radiographer', 'Researcher', 'ML engineer', 'Other']
type FormState = { kind: 'idle' } | { kind: 'sending' } | { kind: 'done' } | { kind: 'error'; message: string }

export function HomeAccess() {
  const [state, setState] = useState<FormState>({ kind: 'idle' })
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const data = Object.fromEntries(['name', 'email', 'organization', 'role', 'useCase', 'website'].map((key) => [key, String(form.get(key) ?? '')]))
    setState({ kind: 'sending' })
    try {
      const response = await fetch('/api/access-requests', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
      if (response.ok) { setState({ kind: 'done' }); track('access_request', { role: data.role || 'unspecified' }); return }
      const body = await response.json().catch(() => ({})) as { error?: string }
      setState({ kind: 'error', message: body.error ?? 'Your request could not be sent. Try again in a moment.' })
    } catch {
      setState({ kind: 'error', message: 'Your request could not be sent. Check your connection and try again.' })
    }
  }
  return <section className="rg-band" id="access" aria-labelledby="access-title">
    <div className="rg-band-copy">
      <h2 id="access-title">Read with<br />visible evidence.</h2>
      <p>The hosted workspace runs Skanda V1 and opens to people one at a time while it is evaluated. Every request is reviewed by hand and answered by email.</p>
      <ul>
        <li><Check size={15} aria-hidden="true" />Research and evaluation only. Please don’t upload identifiable patient data.</li>
        <li><Check size={15} aria-hidden="true" /><span>Want to look first? <a className="rg-link" href="/demo">Open the demo workspace</a>, no account needed.</span></li>
        <li><Check size={15} aria-hidden="true" /><span>Your details are used only to answer this request. See <a className="rg-link" href="/privacy">privacy</a>.</span></li>
      </ul>
    </div>
    {state.kind === 'done'
      ? <div className="rg-form rg-form-done" role="status"><span><Check size={26} /></span><h3>Request received</h3><p>Thanks. We will reply to the email address you gave.</p></div>
      : <form className="rg-form" onSubmit={submit}>
        <div className="rg-form-row">
          <label><span>Name</span><input name="name" required maxLength={120} autoComplete="name" /></label>
          <label><span>Work email</span><input name="email" type="email" required maxLength={254} autoComplete="email" /></label>
        </div>
        <div className="rg-form-row">
          <label><span>Organization</span><input name="organization" required maxLength={160} autoComplete="organization" /></label>
          <label><span>Role</span><select name="role" defaultValue=""><option value="">Choose…</option>{roles.map((r) => <option key={r}>{r}</option>)}</select></label>
        </div>
        <label><span>What would you use it for?</span><textarea name="useCase" required minLength={10} maxLength={1000} rows={3} placeholder="For example: comparing Skanda’s CT outlines with our residents’ reads on teaching cases." /></label>
        <label className="rg-hp" aria-hidden="true">Website<input name="website" tabIndex={-1} autoComplete="off" /></label>
        <div aria-live="polite">{state.kind === 'error' && <p className="rg-form-error" role="alert">{state.message}</p>}</div>
        <button type="submit" className="rg-btn rg-btn-dark" disabled={state.kind === 'sending'}>{state.kind === 'sending' ? 'Sending…' : <>Send request <ArrowRight size={15} /></>}</button>
      </form>}
  </section>
}

/* ------------------------------------------------------------------ footer */

const social: [ReactNode, string, string][] = [
  [<BrandIcon key="gh" name="github" size={18} mono />, 'GitHub', 'https://github.com/Hitheshkaranth/VoxelRadAI_Terminal'],
  [<BrandIcon key="hf" name="huggingface" size={18} mono />, 'Hugging Face', 'https://huggingface.co/hitheshkaranth/Skanda-0'],
  [<BrandIcon key="x" name="x" size={16} mono />, 'X', 'https://x.com/HitheshKaranth'],
  [<BookOpen key="rg" size={18} />, 'Reader guide', readerGuide],
  [<Package key="rel" size={18} />, 'Releases', 'https://github.com/Hitheshkaranth/VoxelRadAI_Terminal/releases'],
]
const columns = [
  ['Product', [['Technology', '/technology'], ['Pricing', '/technology#pricing'], ['Demo', '/demo'], ['API docs', '/docs'], ['Sign in', '/workspace']]],
  ['Company', [['About', '/about'], ['Impact', '/impact'], ['Team', '/about#team'], ['Request access', '/#access'], ['Report an issue', 'https://github.com/Hitheshkaranth/VoxelRadAI_Terminal/issues']]],
  ['Research', [['Benchmarks', '/benchmarks'], ['Skanda-0', '/skanda-0'], ['Known limitations', failureReport], ['Image provenance', '/landing/provenance.json'], ['Privacy', '/privacy'], ['Terms', '/terms']]],
] as const

export function HomeFooter() {
  return <footer className="rg-footer">
    <div className="rg-footer-brand">
      <Wordmark light />
      <p>Grounded radiology, visible evidence.</p>
      <ul className="rg-footer-social">{social.map(([icon, name, href]) => <li key={name}><a href={href} target="_blank" rel="noreferrer" aria-label={name} title={name}>{icon}</a></li>)}</ul>
    </div>
    <div className="rg-footer-cols">
      {columns.map(([title, items]) => <div key={title}><h3>{title}</h3><ul>{items.map(([label, href]) => <li key={label}><a href={anchor(href)}>{label}</a></li>)}</ul></div>)}
      <p className="rg-footer-copy"><span>© 2026 RadGenis</span><span>Research and evaluation use only. Not a diagnostic device.</span></p>
    </div>
  </footer>
}
