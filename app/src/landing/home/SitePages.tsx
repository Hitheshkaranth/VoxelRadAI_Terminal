import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, ArrowUpRight, Globe } from 'lucide-react'
import { track } from '@vercel/analytics'
import { BrandIcon, type Brand } from '../../components/BrandIcon'
import { DATASET_COUNT, TRAINING_DATA, TRAINING_TOTAL } from '../../lib/foundations'
import { V1_CONFIRMATORY } from '../../lib/skandaV1'
import { img } from '../data'
import { Btn, HomeFaqs, HomeFooter, HomeNav, HomePricing, Reveal, team } from './Home'
import { HeroFigure } from './HeroFigure'
import { ParticleField } from './ParticleField'
import './home.css'
import './site.css'

// Technology, Impact and About: the depth the home page leaves out, laid out after the reference's own pages.
// Every number here is read from the same sources as the benchmarks page; illustrative photographs are labelled.

const SITE = '/landing/site'
const n = (v: number) => v.toLocaleString('en-US')

function usePageMeta(title: string, description: string) {
  useEffect(() => {
    document.title = title
    document.querySelector('meta[name="description"]')?.setAttribute('content', description)
    document.querySelector('link[rel="canonical"]')?.setAttribute('href', `https://radgenis.com${location.pathname}`)
    const id = decodeURIComponent(location.hash.slice(1))
    if (id) requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }))
  }, [title, description])
}

function Site({ children }: { children: ReactNode }) {
  return <div className="rg-page">
    <a className="rg-skip" href="#main">Skip to content</a>
    <HomeNav />
    <main id="main">{children}</main>
    <HomeFooter />
  </div>
}

/** The grey call-to-action band that closes each page. */
function Band({ title, action = 'Request access', href = '/#access' }: { title: ReactNode; action?: string; href?: string }) {
  return <section className="rg-cta"><h2>{title}</h2><Btn href={href} arrow>{action}</Btn></section>
}

/** Numbered tabs with a progress line that advance on their own while in view (paused on hover, focus or reduced motion). */
function useAutoTabs(ref: React.RefObject<HTMLElement | null>, count: number, msOf: number | ((index: number) => number) = 6500) {
  const [index, setIndex] = useState(0)
  const [cycle, setCycle] = useState(0)
  const [paused, setPaused] = useState(false)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.35 })
    io.observe(el)
    return () => io.disconnect()
  }, [ref])
  const running = visible && !paused
  const ms = typeof msOf === 'function' ? msOf(index) : msOf
  useEffect(() => {
    if (!running || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const t = setTimeout(() => { setIndex((i) => (i + 1) % count); setCycle((c) => c + 1) }, ms)
    return () => clearTimeout(t)
  }, [running, index, cycle, count, ms])
  const pick = (i: number) => { setIndex(i); setCycle((c) => c + 1) }
  const hold = { onPointerEnter: () => setPaused(true), onPointerLeave: () => setPaused(false), onFocus: () => setPaused(true), onBlur: () => setPaused(false) }
  return { index, pick, hold, running, ms, cycle }
}

/** The home page's dot field, cycling through public scans on its own while in view (still under reduced motion). */
function DotScans({ scans, label, ms = 5200 }: { scans: readonly [string, string][]; label: string; ms?: number }) {
  const [active, setActive] = useState(0)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let timer = 0
    const io = new IntersectionObserver(([e]) => {
      clearInterval(timer)
      if (e.isIntersecting) timer = window.setInterval(() => setActive((a) => (a + 1) % scans.length), ms)
    }, { threshold: 0.2 })
    io.observe(el)
    return () => { io.disconnect(); clearInterval(timer) }
  }, [scans.length, ms])
  return <div ref={ref} className="rg-field rg-field-site">
    <ParticleField sources={scans.map(([f]) => img(f))} active={active} label={`${label}: dots gathering into ${scans[active][1]}`} />
    <span className="rg-field-cap">{scans[active][1]}</span>
  </div>
}

/* ================================================================== Technology */

const STAGES = [
  { key: 'Import', title: 'Bring studies in', text: 'Drop PNG, JPEG or DICOM files, open a CT or MRI series as a volume, or search a PACS over DICOMweb and open a series straight from the archive.', image: 'stage-import', alt: 'The study worklist with an empty study ready for images' },
  { key: 'Read', title: 'Read in every plane', text: 'Multiplanar CT and MRI with window presets, a 3D locator, measurements and three-plane layouts, from any browser.', image: 'stage-read', alt: 'A chest CT in the volume viewer with a Skanda outline on a left lung nodule' },
  { key: 'Analyse', title: 'Skanda V1 reads alongside you', text: 'A finding, a box and an outline for each candidate, on a single image or across a whole volume, in about six seconds a read.', image: 'stage-analyse', alt: 'A chest film with Skanda outlines and a findings panel' },
  { key: 'Review', title: 'Every candidate is a decision', text: 'Accept or dismiss each finding. A classifier cross-check flags calls it does not support, and nothing reaches the report unreviewed.', image: 'stage-review', alt: 'Candidate findings with Accept and Dismiss buttons beside the film' },
  { key: 'Report', title: 'Structured reports, faster', text: 'Exam templates with required fields, macros, dictation, a guideline helper, an impression built from your own findings and a wording tidy that never changes a number or a side.', image: 'stage-report', alt: 'The report editor with an impression built from the findings' },
  { key: 'Deliver', title: 'Deliver it safely', text: 'Print on your own letterhead, export FHIR R4 for hospital systems, or share a passcode-protected link that expires and can be revoked.', image: 'stage-deliver', alt: 'The share sheet with what leaves the workspace' },
  { key: 'Measure', title: 'See the work', text: 'Reads, studies and storage by day, month and year, with the daily allowance marked.', image: 'stage-measure', alt: 'Usage charts with sample data' },
] as const

// Clip lengths in seconds (public/landing/site/stage-*.mp4, recorded in the app); each tab runs as long as its clip.
const CLIP: Record<string, number> = { Import: 6.3, Read: 21.3, Analyse: 13, Review: 8.6, Report: 13.9, Deliver: 12.4, Measure: 9 }

function Stages() {
  const section = useRef<HTMLElement>(null)
  const t = useAutoTabs(section, STAGES.length, (i) => CLIP[STAGES[i].key] * 1000 + 600)
  const s = STAGES[t.index]
  return <section ref={section} className="rg-section" id="workspace" aria-labelledby="ws-title" {...t.hold}>
    <Reveal as="header" className="rg-head">
      <span className="rg-tag">Reading workspace</span>
      <h2 id="ws-title">The workspace for<br />grounded reads.</h2>
      <p className="rg-lead">One browser workspace replaces the patchwork of viewer, AI side-panel and report editor: every finding stays beside the pixels behind it until a radiologist signs.</p>
    </Reveal>
    <div className="rg-steps-tabs" role="tablist" aria-label="Workflow">{STAGES.map((st, i) => <button key={st.key} type="button" role="tab" aria-selected={i === t.index} onClick={() => t.pick(i)}>
      {st.key}{i === t.index && t.running && <i key={t.cycle} style={{ animationDuration: `${t.ms}ms` }} />}
    </button>)}</div>
    <div className="rg-stage" role="tabpanel">
      <div className="rg-stage-media"><video key={s.image} src={`${SITE}/${s.image}.mp4`} poster={`${SITE}/${s.image}-poster.jpg`} autoPlay muted playsInline preload="metadata" aria-label={`Recording: ${s.alt}`} /></div>
      <div className="rg-stage-text" key={s.key}>
        <span className="rg-stage-n">{String(t.index + 1).padStart(2, '0')} / {String(STAGES.length).padStart(2, '0')}</span>
        <h3>{s.title}</h3>
        <p>{s.text}</p>
        {s.key === 'Measure' && <small>Sample data, local build.</small>}
        <Btn href="/demo" tone="light" arrow>Try the demo</Btn>
      </div>
    </div>
  </section>
}

const MODEL = [
  { key: 'Architecture', title: 'A vision-language reader with an outline head', text: 'Qwen3-VL-30B-A3B, LoRA-tuned, reads the image and writes a structured report; a SAM 2.1 outline model draws each finding it names. About 3 billion parameters are active per token.' },
  { key: 'Grounding', title: 'Every finding points at its pixels', text: 'Each reported finding carries a box and an outline in image coordinates, so it can be checked against the source instead of trusted.' },
  { key: 'Open weights', title: 'The earlier run is open', text: 'Skanda-0, run 3, is published on Hugging Face in bf16, int8 and int4 under CC BY-NC 4.0. Serve it yourself and connect it to the workspace.' },
] as const

function Model() {
  const section = useRef<HTMLElement>(null)
  const t = useAutoTabs(section, MODEL.length, 7000)
  const m = MODEL[t.index]
  return <section ref={section} className="rg-section" id="model" aria-labelledby="model-title" {...t.hold}>
    <div className="rg-split">
      <Reveal className="rg-split-text">
        <span className="rg-tag">Skanda V1</span>
        <h2 id="model-title">A grounded reader for<br />X-ray, CT and MRI.</h2>
        <p className="rg-lead">The model the hosted workspace serves. It names each finding, places a box, draws an outline and drafts the report.</p>
        <div className="rg-model-tabs" role="tablist" aria-label="Skanda V1">{MODEL.map((x, i) => <button key={x.key} type="button" role="tab" aria-selected={i === t.index} onClick={() => t.pick(i)}>
          <span>{String(i + 1).padStart(2, '0')}</span>{x.key}{i === t.index && t.running && <i key={t.cycle} style={{ animationDuration: `${t.ms}ms` }} />}
        </button>)}</div>
        <div className="rg-model-body" key={m.key}><h3>{m.title}</h3><p>{m.text}</p></div>
        <div className="rg-row"><Btn href="/benchmarks" arrow>See the benchmarks</Btn><Btn href="/skanda-0" tone="light">Skanda-0 weights</Btn></div>
      </Reveal>
      {/* The isometric reading rig (anatomy kit) explains a read: it runs as this section moves up the screen. */}
      <div className="rg-split-figure"><HeroFigure section={section} /></div>
    </div>
  </section>
}

function Data() {
  return <section className="rg-section" id="data" aria-labelledby="data-title">
    <Reveal as="header" className="rg-head">
      <span className="rg-tag">Training data</span>
      <h2 id="data-title">Public, licensed data,<br />split by patient.</h2>
      <p className="rg-lead">Skanda learned from public datasets whose licences allow commercial use. Held-out test cases are never trained on.</p>
    </Reveal>
    <DotScans label="Training modalities" scans={[['cxr-69598', 'a chest X-ray'], ['ct-axial-high', 'an axial CT'], ['mr-coronal', 'a coronal MRI'], ['xr-skull-lateral', 'a lateral skull X-ray'], ['ct-coronal', 'a coronal CT']]} />
    <div className="rg-figures">
      <div><b>{n(TRAINING_TOTAL)}</b><span>labelled training records (Skanda-0)</span><small>{TRAINING_DATA.map((g) => g.modality).join(', ')}</small></div>
      <div><b>{DATASET_COUNT}</b><span>public datasets</span><small>ChestX-Det, NIH ChestX-ray14, DeepLesion, MSD, autoPET, ISLES 2022</small></div>
    </div>
    <div className="rg-pillars">
      <article><h3>Held out</h3><p>Every benchmark case comes from a split the model never saw, and the confirmatory set was fixed before Skanda V1 read it.</p></article>
      <article><h3>Licensed</h3><p>Only datasets whose licences allow commercial use; baseline models were never used as training text.</p></article>
      <article><h3>Reviewed</h3><p>Model findings stay drafts. A radiologist accepts, edits or rejects each one before anything is signed.</p></article>
    </div>
  </section>
}

export function TechnologyPage() {
  usePageMeta('Technology · RadGenis', 'The RadGenis reading workspace, the Skanda V1 grounded model and the open Skanda-0 weights: import, read, analyse, review, report, deliver and measure in one browser workspace.')
  return <Site>
    <section className="rg-hero-dark" aria-labelledby="tech-title">
      <img src={`${SITE}/tech-ring.webp`} alt="" />
      <div>
        <h1 id="tech-title">One workspace. One grounded model.<br />Every read reviewable.</h1>
        <p>The reading workspace, Skanda V1 and the open Skanda-0 weights, built together so every finding can be checked against its pixels.</p>
        <Btn href="/#access" tone="light" arrow>Request access</Btn>
      </div>
    </section>
    <Stages />
    <Model />
    <Data />
    <HomePricing />
    <Band title={<>Read with visible<br />evidence.</>} />
  </Site>
}

/* ================================================================== Impact */

const MRI = 2, ALL = 3 // columns of V1_CONFIRMATORY: chest X-ray, CT, MRI, all
const RESULTS = [
  ['Held-out benchmark cases, three modalities', '691'],
  ['Pre-registered confirmatory cases', n(2584)],
  ['MRI normal cases cleared, confirmatory set', `${V1_CONFIRMATORY.rows[1].values[MRI]}%`],
  ['Finding type agrees when outlined, all cases', `${V1_CONFIRMATORY.rows[5].values[ALL]}%`],
  ['Seconds per read, as served', `${V1_CONFIRMATORY.secondsPerRead[ALL]} s`],
] as const

const FITS = [
  { image: 'impact-remote', title: 'Remote and night reading', text: 'A teleradiologist opens a study with every candidate already boxed and outlined, so the first look starts from evidence, not a blank film.' },
  { image: 'impact-second', title: 'A second reader', text: 'Skanda reads beside the radiologist. Disagreements surface as candidates to accept or dismiss, never as silent edits to the report.' },
  { image: 'impact-teaching', title: 'Teaching and audit', text: 'Residents compare their reads with recorded outlines and reference masks on public cases, slice by slice.' },
]

const READS = [
  { image: 'cxr-41481-skanda', title: 'Cardiomegaly on a chest film', text: 'ChestX-Det cxd_41481. Skanda V1 outlined the enlarged heart and estimated a cardiothoracic ratio of about 0.53, read live.' },
  { image: 'mrtumor1-76-skanda', title: 'Extra-axial tumour on brain MRI', text: '3D Slicer MRBrainTumor1. A whole-volume read outlined the enhancing tumour beside the midline as an extra-axial lesion.' },
  { image: 'lidc-0001-nodule-skanda', title: 'Lung nodule on chest CT', text: 'LIDC-IDRI case 0001, marked by four radiologists. Skanda outlined it as a left-lung tumour at the marked location.' },
  { image: 'soop-47-16-skanda', title: 'Acute infarct on diffusion MRI', text: 'SOOP sub-47, axial slice 16. Skanda V1 boxed the left-hemisphere infarct; the dataset’s lesion mask is the reference.' },
]

export function ImpactPage() {
  usePageMeta('Impact · RadGenis', 'Where grounded radiology reads fit (remote reading, second reads and teaching) and what Skanda V1 measures on held-out and pre-registered cases.')
  return <Site>
    <section className="rg-hero-split" aria-labelledby="impact-title">
      <div>
        <h1 id="impact-title">Grounded reads for<br />every reading room.</h1>
        <p className="rg-lead">Built in India for radiologists everywhere: a draft that shows its evidence, measured on cases it never saw.</p>
        <Btn href="/#access" arrow>Request access</Btn>
      </div>
      <figure className="rg-hero-split-media"><img src={`${SITE}/impact-hero.webp`} alt="" /><figcaption>Illustration</figcaption></figure>
    </section>

    <section className="rg-section" aria-labelledby="fit-title">
      <Reveal as="header" className="rg-head rg-head-split"><h2 id="fit-title">Where it fits.</h2><p className="rg-lead">Research and supervised pilots today; every finding is a draft for a radiologist. Photographs are illustrations, not customer sites.</p></Reveal>
      <div className="rg-fits">{FITS.map((f) => <article key={f.title}>
        <div className="rg-fit-photo"><img src={`${SITE}/${f.image}.webp`} alt="" loading="lazy" /></div>
        <h3>{f.title}</h3><p>{f.text}</p>
      </article>)}</div>
    </section>

    <section className="rg-section" aria-labelledby="results-title">
      <h2 id="results-title" className="rg-rule-title">Results on cases it never saw</h2>
      <DotScans label="Held-out cases" scans={[['soop-47-16', 'a diffusion MRI, SOOP sub-47'], ['ct-sagittal', 'a sagittal CT'], ['mr-axial-high', 'an axial MRI'], ['cxr-69598', 'a held-out chest film']]} />
      <dl className="rg-results">{RESULTS.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <p className="rg-fine">Skanda V1 model card and its pre-registered confirmatory set ({V1_CONFIRMATORY.columns.join(', ')}). Descriptive numbers; the hypothesis tests are still running. Weaknesses are reported beside the wins: chest X-ray outline recall is {V1_CONFIRMATORY.rows[2].values[0]}%. <a href="/benchmarks">All benchmarks</a>.</p>
    </section>

    <section className="rg-section" aria-labelledby="reads-title">
      <h2 id="reads-title" className="rg-rule-title">Recorded reads</h2>
      <div className="rg-cases">{READS.map((r) => <a key={r.title} href="/demo" className="rg-case">
        <div className="rg-case-photo"><img src={img(r.image)} alt="" loading="lazy" /></div>
        <h3>{r.title}</h3><p>{r.text}</p><span>Open the demo <ArrowRight size={14} aria-hidden="true" /></span>
      </a>)}</div>
    </section>

    <Band title={<>Partner with<br />RadGenis.</>} />
  </Site>
}

/* ================================================================== About */

const brandOf: Record<string, Brand> = { GitHub: 'github', 'Hugging Face': 'huggingface', X: 'x' }

function Team() {
  const [i, setI] = useState(0)
  const m = team[i]
  const plain = m.name.replace(' ', ' ')
  return <section className="rg-section" id="team" aria-labelledby="team-title">
    <h2 id="team-title" className="rg-rule-title">Team spotlights</h2>
    <div className="rg-people-tabs" role="tablist" aria-label="Team">{team.map((p, k) => <button key={p.name} type="button" role="tab" aria-selected={k === i} onClick={() => setI(k)}>{p.name.replace(' ', ' ')}</button>)}</div>
    <div className="rg-person" role="tabpanel">
      <div className="rg-person-photo"><img key={m.photo} src={m.photo} alt={`Portrait of ${plain}`} loading="lazy" /></div>
      <div className="rg-person-text" key={m.name}>
        <p className="rg-role">{m.role}</p>
        <h3>{m.name}</h3>
        <p>{m.bio}</p>
        <ul className="rg-social">{m.profiles.map(([label, href, handle]) => <li key={label}><a href={href} target="_blank" rel="noreferrer" aria-label={`${plain} on ${label} (${handle})`} title={handle} onClick={() => track('profile_open', { site: label, who: plain })}>
          {brandOf[label] ? <BrandIcon name={brandOf[label]} size={15} mono /> : label === 'LinkedIn' ? <span className="rg-in" aria-hidden="true">in</span> : <Globe size={15} aria-hidden="true" />}
        </a></li>)}</ul>
      </div>
    </div>
  </section>
}

export function AboutPage() {
  usePageMeta('About · RadGenis', 'RadGenis is built by a radiologist, an engineer and an operator. Why every finding should show its evidence, the team, and answers to common questions.')
  return <Site>
    <section className="rg-hero-split" aria-labelledby="about-title">
      <div>
        <h1 id="about-title">Every finding should<br />show its evidence.</h1>
        <p className="rg-hero-second">We build the tools that make that possible.</p>
      </div>
      <figure className="rg-hero-split-media"><img src={`${SITE}/about-hero.webp`} alt="" /><figcaption>Illustration</figcaption></figure>
    </section>

    <section className="rg-section rg-manifesto-wrap" aria-label="Why RadGenis">
    <DotScans label="Scans" scans={[['mr-sagittal', 'a sagittal MRI'], ['ct-axial-brain', 'an axial brain CT'], ['xr-skull-ap', 'a skull X-ray'], ['mr-axial', 'an axial MRI']]} />
    <div className="rg-manifesto">
      <Reveal><p>A radiology report is a decision someone else acts on. The surgeon, the oncologist and the patient all read it without seeing the scan.</p></Reveal>
      <Reveal><p>AI that writes findings without showing where it saw them asks the radiologist to trust it. We think it should show its work instead: a box, an outline, a region you can check against the film.</p></Reveal>
      <Reveal><p>So we build the workspace, the model and the benchmarks together, publish the failures beside the wins, and keep every finding a draft until a radiologist signs it.</p></Reveal>
    </div>
    </section>

    <Team />

    <section className="rg-mission" aria-labelledby="mission-title">
      <h2 id="mission-title">Radiology deserves tools<br />that show their work.</h2>
      <Btn href="/#access" arrow>Request access</Btn>
      <figure><img src={`${SITE}/about-mission.webp`} alt="" loading="lazy" /><figcaption>Illustration</figcaption></figure>
    </section>

    <HomeFaqs />
    <section className="rg-section rg-links" aria-label="More">
      <a href="/benchmarks">Benchmarks <ArrowUpRight size={14} aria-hidden="true" /></a>
      <a href="/skanda-0">Skanda-0 open weights <ArrowUpRight size={14} aria-hidden="true" /></a>
      <a href="/skanda-0#cite">Cite Skanda-0 <ArrowUpRight size={14} aria-hidden="true" /></a>
    </section>
    <Band title={<>Join us in building<br />grounded radiology.</>} />
  </Site>
}
