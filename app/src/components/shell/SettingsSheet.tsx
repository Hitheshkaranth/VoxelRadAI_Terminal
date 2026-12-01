import { ShellButton } from './ShellButton'
import { TrainingConsent } from './TrainingConsent'
import { cancelImages, cancelReport } from '../../lib/analysis'
import { resetVolumeJobs } from '../../lib/volumeJobs'
import { resolveModelUrl } from '../../lib/modelTransport'
import { ChangePasswordForm } from './AccountSecurity'
import { OrganizationSignIn } from './OrganizationSignIn'
import { SavedVolumesSheet } from './SavedVolumesSheet'
import { PacsImportSheet } from './PacsImportSheet'
import packageInfo from '../../../package.json'
// OWNER: Agent 5. SettingsSheet — Model / Connection / Report / Appearance / Data / About.
import { Children, cloneElement, isValidElement, useId, useCallback, useEffect, useState, type ReactNode } from 'react'
import { AlertCircle, Cloud, HardDrive, RotateCcw, Server, Trash2 } from 'lucide-react'
import { clearWorkspace } from '../../lib/workspaceStorage'
import { useApp, DEFAULT_VIEWER, storageInfo } from '../../store'
import { checkConnection } from '../../lib/medgemma'
import { checkNow } from '../../lib/connection'
import { mairaHealth, mairaLoad, mairaUnload } from '../../lib/maira'
import { toast } from './toastStore'
import { Sheet } from './Sheet'
import { useShell } from './shellState'
import { AdminPanel } from './AdminPanel'
import { CloudStudiesSheet } from './CloudStudiesSheet'
import { logout, SERVER_MODE, useSession } from '../../lib/session'
import { AccountStoragePanel } from './AccountStorage'
import type { ConnectionState, Settings } from '../../types'
import './shell.css'
import './settings.css'
import { confirmAction } from './confirmStore'

const VERSION = `v${packageInfo.version}`

const CONNECTION_LABEL: Record<ConnectionState, string> = {
  unknown: 'Not connected',
  checking: 'Checking…',
  online: 'Connected',
  offline: 'Offline',
  'model-missing': 'Model id not loaded (exact match required)',
}

const DEFAULT_MAIRA_KINDS = ['effusion', 'nodule / mass', 'atelectasis']
const SETTINGS_SECTIONS = [
  ['account', SERVER_MODE ? 'Account' : 'Workspace'],
  ['model', SERVER_MODE ? 'Model' : 'Model & connection'],
  ['report', 'Report'],
  ['appearance', 'Appearance'],
  ['data', 'Data & storage'],
  ['about', 'About'],
] as const

export function SettingsSheet() {
  const settings = useApp((s) => s.settings)
  const updateSettings = useApp((s) => s.updateSettings)
  const openSheet = useApp((s) => s.openSheet)
  const [section, setSection] = useState<(typeof SETTINGS_SECTIONS)[number][0]>('account')
  const [open] = useState(true)
  const [analyticsOpen, setAnalyticsOpen] = useState(false)
  const [cloudOpen, setCloudOpen] = useState(false)
  const [volumesOpen, setVolumesOpen] = useState(false)
  const [pacsOpen, setPacsOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const user = useSession((state) => state.user)

  const change = (patch: Partial<Settings>) => updateSettings(patch)

  return (
    <>
    <Sheet open={open} onClose={() => openSheet(null)} title="Settings" subtitle="Manage your account, model, and workspace."
      className="sh-sheet--settings"
      footer={<ShellButton type="button" className="btn btn-primary" onClick={() => openSheet(null)}>Done</ShellButton>}>
      <nav className="settings-nav" aria-label="Settings sections">
        {SETTINGS_SECTIONS.map(([id, label]) => <button key={id} type="button" aria-pressed={section === id}
          aria-controls="settings-panel" onClick={() => setSection(id)}>{label}</button>)}
      </nav>
      <section key={section} id="settings-panel" className="settings-panel" aria-label={`${SETTINGS_SECTIONS.find(([id]) => id === section)?.[1]} settings`}>
      {section === 'account' &&
      <Section title={SERVER_MODE ? 'Account & workspace' : 'Local workspace'} desc={SERVER_MODE ? `Signed in as ${user?.email ?? ''}. Image studies remain in this browser until explicitly uploaded.` : 'No sign-in is required in local mode. Studies are stored in this browser, without account access protection or cloud backup.'}>
        <div className="sh-settings-row" style={{ flexWrap: 'wrap' }}>
          {SERVER_MODE && <a className="btn btn-primary" href="/account">Your profile &amp; usage</a>}
          <ShellButton className="btn" onClick={() => setAnalyticsOpen(true)}>{user?.role === 'admin' ? 'Admin & analytics' : 'Workspace analytics'}</ShellButton>
          {SERVER_MODE && <ShellButton className="btn" onClick={() => setCloudOpen(true)}><Cloud aria-hidden="true" />Saved studies</ShellButton>}
          {SERVER_MODE && <ShellButton className="btn" onClick={() => setVolumesOpen(true)}><HardDrive aria-hidden="true" />Saved volumes</ShellButton>}
          {SERVER_MODE && user?.role === 'admin' && <ShellButton className="btn" onClick={() => setPacsOpen(true)}><Server aria-hidden="true" />Import from PACS</ShellButton>}
          {SERVER_MODE && <ShellButton className="btn" disabled={signingOut} onClick={async () => {
            setSigningOut(true)
            try { await logout() } catch (error) { toast(error instanceof Error ? error.message : 'Sign-out failed', 'error'); setSigningOut(false) }
          }}>{signingOut ? 'Signing out…' : 'Sign out'}</ShellButton>}
          {SERVER_MODE && <ShellButton className="btn" disabled={signingOut} title="For shared computers: removes this account's local studies, images and reports from this browser, then signs out." onClick={async () => {
            if (!await confirmAction({ title: 'Clear this browser and sign out?', message: 'Removes all studies, images and reports stored in this browser for this account. Studies you have not saved to the server will be lost.', confirmLabel: 'Clear and sign out', destructive: true })) return
            setSigningOut(true)
            try {
              cancelReport()
              cancelImages(useApp.getState().studies.flatMap((study) => study.images.map((image) => image.id)))
              useShell.getState().closeVolume()
              await resetVolumeJobs()
              await clearWorkspace()
              await logout()
            } catch (error) { toast(error instanceof Error ? error.message : 'Sign-out failed', 'error'); setSigningOut(false) }
          }}>Sign out and clear this device</ShellButton>}
        </div>
        {SERVER_MODE && <SignerNameForm />}
        {SERVER_MODE && <ChangePasswordForm />}
        {SERVER_MODE && <OrganizationSignIn account />}
      </Section>}
      {section === 'account' && SERVER_MODE &&
      <Section title="Server storage" desc="Your allowance on this server for saved scans, patient data, reports, analysis and feedback. Studies kept only in this browser do not count.">
        <AccountStoragePanel />
      </Section>}
      {section === 'model' && SERVER_MODE && <HostedModelStatus />}
      {section === 'model' && !SERVER_MODE && <>
      <Section title="Model" desc={`Connect to the service running ${settings.model}.`}>
        <div className="sh-settings-row" style={{ flexWrap: 'wrap' }}>
          <Field label="Model service URL" fullWidth>
            <input
              className="input"
              value={settings.baseUrl}
              onChange={(e) => change({ baseUrl: e.target.value })}
              placeholder="/lmstudio/v1"
            />
          </Field>
        </div>

        <ModelControls settings={settings} change={change} />

        <Field label="Temperature">
          <input
            className="sh-range"
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={settings.temperature}
            onChange={(e) => change({ temperature: Number(e.target.value) })}
          />
          <div className="sh-field-hint">Lower = more deterministic. 0.2 is a good default.</div>
        </Field>

        <Field label="Max tokens">
          <input
            className="input"
            type="number"
            min={256}
            value={settings.maxTokens}
            onChange={(e) => change({ maxTokens: Number(e.target.value) })}
          />
        </Field>
      </Section>

      <ConnectionControls />

      <SecondReaderControls settings={settings} change={change} />
      </>}

      {section === 'report' &&
      <Section title="Report" desc="Default text prefilled into each report.">
        <Field label="Institution">
          <input
            className="input"
            value={settings.institution}
            onChange={(e) => change({ institution: e.target.value })}
            placeholder="RadGenis"
          />
        </Field>
        <Field label="Default radiologist">
          <input
            className="input"
            value={settings.radiologist}
            onChange={(e) => change({ radiologist: e.target.value })}
            placeholder="Dr. Ray"
          />
        </Field>
      </Section>}

      {section === 'appearance' &&
      <Section title="Appearance">
        <div className="sh-settings-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '12px' }}>
          <Field label="Panel appearance">
            <div className="segmented" role="group" aria-label="Panel appearance">
              {(['glass', 'solid'] as const).map((material) => <ShellButton key={material} type="button" aria-pressed={(settings.material ?? 'glass') === material} onClick={() => change({ material })}>{material === 'glass' ? 'Glass' : 'Solid'}</ShellButton>)}
            </div>
          </Field>
          <Field label="Theme">
            <div className="segmented" role="tablist" aria-label="Theme">
              {(['system', 'light', 'dark'] as const).map((t) => (
                <ShellButton
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={settings.theme === t}
                  onClick={() => change({ theme: t })}
                >
                  {t === 'system' ? 'System' : t[0].toUpperCase() + t.slice(1)}
                </ShellButton>
              ))}
            </div>
          </Field>
        </div>
      </Section>}
      {section === 'data' && <DataControls />}
      {section === 'about' && <AboutSection />}
      </section>
    </Sheet>
    <AdminPanel open={analyticsOpen} onClose={() => setAnalyticsOpen(false)} />
    <CloudStudiesSheet open={cloudOpen} onClose={() => setCloudOpen(false)} />
    <SavedVolumesSheet open={volumesOpen} onClose={() => setVolumesOpen(false)} />
    {SERVER_MODE && user?.role === 'admin' && <PacsImportSheet open={pacsOpen} onClose={() => setPacsOpen(false)} onImported={() => { useShell.getState().closeVolume(); useShell.getState().setMobileView('viewer'); openSheet(null) }} />}
    </>
  )
}

/** The name printed on reports this account signs (signatures always also carry the account email). */
function SignerNameForm() {
  const user = useSession((state) => state.user)
  const [name, setName] = useState(user?.fullName ?? '')
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState('')
  useEffect(() => { setName(user?.fullName ?? '') }, [user?.fullName])
  if (!user) return null
  const save = async () => {
    setSaving(true); setStatus('')
    try {
      const response = await fetch('/api/account/profile', { method: 'PATCH', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fullName: name }) })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Your name could not be saved.')
      useSession.getState().setUser({ ...user, ...(data.user?.fullName ? { fullName: data.user.fullName } : { fullName: undefined }) })
      setStatus('Saved. New signatures use this name.')
    } catch (reason) { setStatus(reason instanceof Error ? reason.message : 'Your name could not be saved.') }
    finally { setSaving(false) }
  }
  return (
    <div className="sh-settings-row" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
      <Field label="Name on signed reports">
        <input className="input" value={name} maxLength={120} placeholder="Dr A Rao" onChange={(e) => setName(e.target.value)} disabled={saving} />
        <div className="sh-field-hint">Reports you sign read “{name.trim() || user.email}{name.trim() ? ` (${user.email})` : ''}”.{status ? ` ${status}` : ''}</div>
      </Field>
      <ShellButton type="button" className="btn" disabled={saving || name.trim() === (user.fullName ?? '')} onClick={() => { void save() }} style={{ height: '28px' }}>{saving ? 'Saving…' : 'Save name'}</ShellButton>
    </div>
  )
}

function ModelControls({ settings, change }: { settings: Settings; change: (p: Partial<Settings>) => void }) {
  const [detecting, setDetecting] = useState(false)
  const [modelIds, setModelIds] = useState<string[]>([])
  const [matchNote, setMatchNote] = useState<string | null>(null)

  const detect = async () => {
    setDetecting(true)
    setModelIds([])
    setMatchNote(null)
    try {
      const url = resolveUrl(settings.baseUrl)
      const res = await fetch(`${url}/models`, { headers: { accept: 'application/json' } })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = await res.json() as { data?: { id?: string }[] }
      const ids = (data.data ?? []).map((m) => m.id).filter((v): v is string => Boolean(v))
      if (!ids.length) throw new Error('No models returned')
      setModelIds(ids)
      // The app needs the exact id; a near match would silently send requests to a different model.
      if (!settings.model) setMatchNote('No model id set — pick one from the list.')
      else if (ids.includes(settings.model)) setMatchNote(`Exact match: “${settings.model}” is loaded.`)
      else setMatchNote(`“${settings.model}” is not loaded under that exact id — pick one from the list.`)
    } catch {
      setModelIds([])
      toast('Could not list models. Check the model service connection.', 'error')
    } finally {
      setDetecting(false)
    }
  }

  return (
    <>
      <div className="sh-settings-row">
        <Field label="Model id">
          <input
            className="input"
            value={settings.model}
            onChange={(e) => change({ model: e.target.value })}
            placeholder="medgemma-27b-it"
          />
        </Field>
        <ShellButton type="button" className="btn btn-primary" disabled={detecting} onClick={detect} style={{ alignSelf: 'flex-end', height: '28px' }}>
          {detecting ? <Spinner /> : <RotateCcw />} Detect
        </ShellButton>
      </div>

      {modelIds.length > 0 && (
        <div className="sh-settings-row">
          <Field label="Detected models" hint={matchNote ?? undefined}>
            <select
              className="select"
              value={modelIds.includes(settings.model) ? settings.model : ''}
              onChange={(e) => {
                change({ model: e.target.value })
                setMatchNote(`Exact match: “${e.target.value}” is loaded.`)
              }}
            >
              {!modelIds.includes(settings.model) && <option value="" disabled>Select a model…</option>}
              {modelIds.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </Field>
        </div>
      )}
    </>
  )
}

const HOSTED_STATUS: Record<ConnectionState, { title: string; detail: string }> = {
  unknown: { title: 'Checking the connection…', detail: 'RadGenis is contacting the model service.' },
  checking: { title: 'Checking the connection…', detail: 'RadGenis is contacting the model service.' },
  online: { title: 'Connected to Skanda V1', detail: 'Reads are sent securely through RadGenis. Nothing to set up.' },
  offline: { title: 'Model service not reachable right now', detail: 'It may be waking up or busy. Reads you start will wait for it; check again in a minute.' },
  'model-missing': { title: 'Connected, Skanda V1 not available yet', detail: 'The service is answering but the model is still loading. Check again in a minute.' },
}

/** Hosted site: the server manages the model route, so Settings only confirms the connection. */
function HostedModelStatus() {
  const connection = useApp((s) => s.connection)
  const [checking, setChecking] = useState(false)
  const recheck = useCallback(async () => {
    setChecking(true)
    try { await checkNow() } finally { setChecking(false) }
  }, [])
  useEffect(() => { void recheck() }, [recheck])
  const shown: ConnectionState = checking ? 'checking' : connection
  const status = HOSTED_STATUS[shown]
  return (
    <Section title="Model connection" desc="RadGenis connects your workspace to the Skanda V1 model for you.">
      <div className="sh-settings-row" role="status" aria-live="polite">
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="sh-about-sub" style={{ color: 'var(--label)', fontWeight: 600 }}><StatusDot status={shown} /> {status.title}</div>
          <div className="sh-field-hint">{status.detail}</div>
        </div>
        <ShellButton type="button" className="btn" disabled={checking} onClick={() => void recheck()} style={{ height: '28px' }}>
          {checking ? <Spinner /> : <RotateCcw />} Check again
        </ShellButton>
      </div>
    </Section>
  )
}

function ConnectionControls() {
  const settings = useApp((s) => s.settings)
  const setConnection = useApp((s) => s.setConnection)
  const [testing, setTesting] = useState(false)
  const [testStatus, setTestStatus] = useState<ConnectionState | null>(null)

  const test = async () => {
    setTesting(true)
    setTestStatus(null)
    const result = await checkConnection(settings)
    setConnection(result)
    setTestStatus(result)
    setTesting(false)
    if (result === 'online') toast('Connection OK', 'success')
  }

  return (
    <Section title="Connection" desc="Test the connection to your model service.">
      <div className="sh-settings-row">
        <div style={{ flex: 1, minWidth: 0 }}>
          {testStatus ? (
            <div className="sh-about-sub">
              <StatusDot status={testStatus} />{' '}
              {CONNECTION_LABEL[testStatus]}
            </div>
          ) : (
            <div className="sh-about-sub">Not tested yet.</div>
          )}
        </div>
        <ShellButton type="button" className="btn btn-primary" disabled={testing} onClick={test} style={{ height: '28px' }}>
          {testing ? <Spinner /> : <AlertCircle />} Test
        </ShellButton>
      </div>
    </Section>
  )
}

type MairaStatus = Awaited<ReturnType<typeof mairaHealth>>

function mairaLabel(h: MairaStatus | null): string {
  if (!h) return 'Checking…'
  if (!h.running) return 'Not running'
  if (!h.loaded) return 'Running, not loaded'
  return `Loaded (~${h.memGB ? Math.round(h.memGB) : 14} GB${h.device ? `, ${h.device}` : ''})`
}

/**
 * Optional MAIRA-2 second reader. Health is polled when the sheet opens; the model is only ever loaded by
 * the Load button here — never automatically — because it cannot share 24 GB with MedGemma.
 */
function SecondReaderControls({ settings, change }: { settings: Settings; change: (p: Partial<Settings>) => void }) {
  const maira = settings.maira ?? { enabled: false, kinds: DEFAULT_MAIRA_KINDS }
  const [health, setHealth] = useState<MairaStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    setHealth(null)
    try {
      setHealth(await mairaHealth())
    } catch {
      setHealth({ running: false, loaded: false })
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    mairaHealth()
      .catch(() => ({ running: false, loaded: false }))
      .then((h) => {
        if (!cancelled) setHealth(h)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const act = async (fn: typeof mairaLoad, done: string) => {
    setBusy(true)
    setMessage(null)
    try {
      const r = await fn()
      setMessage(r.message ?? (r.ok ? done : 'Request failed.'))
    } catch {
      setMessage('Could not reach the MAIRA-2 service.')
    } finally {
      setBusy(false)
      void refresh()
    }
  }

  return (
    <Section
      title="Second reader (MAIRA-2)"
      desc="Optional second model for the classes MedGemma tends to miss. Its findings are cross-checked by the classifier and labelled as second-reader findings."
    >
      <div className="sh-settings-row">
        <div className="field" style={{ flex: 1, minWidth: 0 }}>
          <label className="field-label" htmlFor="sh-maira-enabled">Use second reader</label>
          <div className="sh-field-hint">Off by default. Runs as a batch over analysed images, not per image.</div>
        </div>
        <input
          id="sh-maira-enabled"
          type="checkbox"
          checked={maira.enabled}
          onChange={(e) => change({ maira: { ...maira, enabled: e.target.checked } })}
          style={{ accentColor: 'var(--accent)', width: 16, height: 16 }}
        />
      </div>
      <div className="sh-settings-row">
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="sh-about-sub">Finding types it may add: {maira.kinds.join(', ') || '—'}</div>
        </div>
      </div>
      <div className="sh-settings-row" style={{ flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 0 }} aria-live="polite">
          <div className="sh-about-sub">Status: {mairaLabel(health)}</div>
          {message && <div className="sh-about-sub">{message}</div>}
        </div>
        <ShellButton type="button" className="btn btn-sm" disabled={busy} onClick={() => void refresh()}>
          <RotateCcw /> Refresh
        </ShellButton>
        {health?.running && !health.loaded && (
          <ShellButton type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => void act(mairaLoad, 'MAIRA-2 loaded.')}>
            {busy ? <Spinner /> : null} Load
          </ShellButton>
        )}
        {health?.loaded && (
          <ShellButton type="button" className="btn btn-sm" disabled={busy} onClick={() => void act(mairaUnload, 'MAIRA-2 unloaded.')}>
            {busy ? <Spinner /> : null} Unload
          </ShellButton>
        )}
      </div>
      <div className="sh-settings-row">
        <div className="sh-disclaimer" style={{ flex: 1 }}>
          <AlertCircle />
          <span>
            MAIRA-2 needs about 14 GB and cannot be loaded while MedGemma 27B is loaded in LM Studio on a 24 GB machine.
            Workflow: analyse the study with MedGemma, unload it in LM Studio, load MAIRA-2 here, run the second reader,
            then unload MAIRA-2 before analysing more images.
          </span>
        </div>
      </div>
    </Section>
  )
}

function formatBytes(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} GB`
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} MB`
  return `${Math.round(n / 1e3)} KB`
}

function DataControls() {
  const studies = useApp((s) => s.studies)
  const [deleting, setDeleting] = useState(false)
  const [storage, setStorage] = useState<Awaited<ReturnType<typeof storageInfo>> | undefined>(undefined)

  useEffect(() => {
    let cancelled = false
    void storageInfo().then((info) => {
      if (!cancelled) setStorage(info)
    })
    return () => {
      cancelled = true
    }
  }, [studies.length])

  const deleteAll = async () => {
    setDeleting(true)
    try {
      // Stop running work first: an in-flight analysis or volume job would otherwise write its results back after the wipe.
      cancelReport()
      cancelImages(useApp.getState().studies.flatMap((study) => study.images.map((image) => image.id)))
      useShell.getState().closeVolume()
      await resetVolumeJobs()
      await clearWorkspace()
      useApp.setState({
        studies: [],
        activeStudyId: null,
        activeImageId: null,
        selectedFindingId: null,
        viewer: DEFAULT_VIEWER,
        sheet: null,
        inspectorTab: 'findings',
      })
      toast('All studies deleted', 'success')
    } finally {
      setDeleting(false)
    }
  }

  const hasStudies = studies.length > 0

  return (
    <>
    <TrainingConsent />
    <Section title="Data" desc="Manage locally stored studies.">
      <div className="sh-settings-row">
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="sh-about-sub">
            {storage === undefined
              ? 'Checking storage…'
              : storage === null
                ? 'Storage usage is not available in this browser.'
                : `Storage: ${formatBytes(storage.usage)} used of ${formatBytes(storage.quota)} · persistent: ${storage.persisted ? 'yes' : 'no (the browser may evict data under storage pressure)'}`}
          </div>
        </div>
      </div>
      {!hasStudies ? (
        <div className="sh-about-sub">No studies stored on this device.</div>
      ) : (
        <div className="sh-delete-confirm">
          <Trash2 />
          <div className="sh-delete-note">
            Permanently delete all {studies.length} study{studies.length === 1 ? '' : 's'} and clear IndexedDB?
          </div>
          <ShellButton type="button" className="btn btn-sm btn-destructive" disabled={deleting} onClick={deleteAll}>
            {deleting ? <Spinner /> : null} Delete all
          </ShellButton>
        </div>
      )}
    </Section>
    </>
  )
}

function AboutSection() {
  return (
    <Section title="About" desc="RadGenis decision support.">
      <div className="sh-about">
        <img className="sh-about-logo" src="/skanda-mark.png" alt="" aria-hidden />
        <div className="sh-about-title">RadGenis</div>
        <div className="sh-about-sub">Version {VERSION}</div>
        <div className="sh-disclaimer">
          <AlertCircle />
          <span>
            RadGenis provides AI-generated decision support only. All findings must be reviewed and verified by a
            qualified radiologist before any clinical decision is made. This tool is not a medical device.
          </span>
        </div>
      </div>
    </Section>
  )
}

function Section({ title, desc, children }: { title: string; desc?: string; children: ReactNode }) {
  return (
    <div className="sh-settings-section">
      <div className="sh-settings-section-head">
        <div className="sh-settings-section-title">{title}</div>
        {desc && <div className="sh-settings-section-desc">{desc}</div>}
      </div>
      {children}
    </div>
  )
}

function Field({ label, hint, children, fullWidth }: { label: string; hint?: string; children: ReactNode; fullWidth?: boolean }) {
  const fieldId = useId()
  return (
    <div className="field" style={fullWidth ? { flex: '1 1 100%' } : undefined}>
      <label className="field-label" htmlFor={fieldId}>{label}</label>
      {Children.map(children, (child) => isValidElement<{ id?: string }>(child) && typeof child.type === 'string' && ['input', 'textarea', 'select'].includes(child.type)
        ? cloneElement(child, { id: fieldId }) : child)}
      {hint && <div className="sh-field-hint">{hint}</div>}
    </div>
  )
}

function StatusDot({ status }: { status: ConnectionState }) {
  const cls =
    status === 'online' ? 'sh-status-dot--online' :
      status === 'model-missing' ? 'sh-status-dot--missing' :
        status === 'checking' ? 'sh-status-dot--checking' : 'sh-status-dot--offline'
  return <span className={`sh-status-dot ${cls}`} />
}

function Spinner() {
  return <span className="spinner" aria-label="Loading" />
}

const resolveUrl = resolveModelUrl
