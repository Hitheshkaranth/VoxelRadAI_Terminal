import { ShellButton } from '../shell/ShellButton'
import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Ban, CheckCircle2, ChevronDown, Clock3, Copy, Download, FileText, Images, Info, KeyRound, Link2, Lock, Mail, MessageCircle, RotateCw, Share2, ShieldCheck, UserRound } from 'lucide-react'
import type { Study } from '../../types'
import { downloadFile } from '../../lib/reportExport'
import { shareReportText, studyShareHtml } from '../../lib/studyShare'
import { SERVER_MODE, useSession } from '../../lib/session'
import { createHostedShare, listHostedShares, revokeHostedShare, type HostedShare, type CreatedShare } from '../../lib/serverShare'
import { Sheet } from '../shell/Sheet'
import { toast } from '../shell/toastStore'
import { StudyConflictError } from '../../lib/studySync'
import './shareStudy.css'

/** The message the WhatsApp and Email buttons prefill: the link and its expiry, never the passcode. */
function shareMessage(link: CreatedShare): string {
  return `Radiology report from RadGenis. Open: ${link.url}\nThe link expires ${new Date(link.expiresAt).toLocaleString()}.${link.passcode ? ' You will receive the passcode separately.' : ''}`
}

export function ShareStudySheet({ study, institution, onClose }: { study: Study; institution: string; onClose: () => void }) {
  const [includeIdentity, setIncludeIdentity] = useState(false)
  const [includeImages, setIncludeImages] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const user = useSession((state) => state.user)
  const hosted = SERVER_MODE && !!user
  const [expiresInHours, setExpiresInHours] = useState(24)
  // On by default: the link alone no longer opens the report; the code travels by another channel.
  const [withCode, setWithCode] = useState(true)
  const [shares, setShares] = useState<HostedShare[]>([])
  const [created, setCreated] = useState<CreatedShare | null>(null)
  const [historyError, setHistoryError] = useState('')
  const [historyLoading, setHistoryLoading] = useState(hosted)
  const [refresh, setRefresh] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!hosted) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [hosted])
  const inFlight = useRef(false)
  const linkInput = useRef<HTMLInputElement>(null)
  const refreshHistory = () => {
    setHistoryLoading(true)
    setHistoryError('')
    setRefresh((value) => value + 1)
  }
  useEffect(() => {
    if (!hosted) return
    const controller = new AbortController()
    void listHostedShares(study.id, controller.signal).then((items) => {
      if (!controller.signal.aborted) setShares(items)
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setHistoryError(error instanceof Error ? error.message : 'Link history could not be loaded.')
    }).finally(() => { if (!controller.signal.aborted) setHistoryLoading(false) })
    return () => controller.abort()
  }, [hosted, study.id, refresh])
  const createLink = async () => {
    if (!confirmed || inFlight.current || !hosted) return
    inFlight.current = true; setBusy(true); setMessage('Uploading study and creating link...'); setCreated(null)
    try {
      const link = await createHostedShare(study, { expiresInHours, includeIdentity, includeImages, passcode: withCode })
      setCreated(link); setMessage(link.passcode ? 'Link created. Send the link and the passcode by different routes (for example the link on WhatsApp, the code by SMS or a call). Neither can be retrieved after closing this sheet.' : 'Link created. Copy it now; it cannot be retrieved after closing this sheet.')
      refreshHistory()
    } catch (error) {
      if (error instanceof StudyConflictError) toast(error.message, 'error')
      setMessage(error instanceof Error ? error.message : 'Link creation failed. Check link history before retrying.')
    }
    finally { inFlight.current = false; setBusy(false) }
  }
  const revoke = async (id: string) => {
    if (inFlight.current) return
    inFlight.current = true; setBusy(true); setMessage('Revoking link...')
    try {
      await revokeHostedShare(id)
      if (created?.id === id) setCreated(null)
      setShares((items) => items.map((item) => item.id === id ? { ...item, revokedAt: Date.now() } : item))
      setMessage('Link revoked. Previously downloaded copies are unaffected.')
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not revoke link. Try again.') }
    finally { inFlight.current = false; setBusy(false) }
  }
  const copyLink = async () => {
    if (!created) return
    try { await navigator.clipboard.writeText(created.url); setMessage('Link copied. Anyone with this link can view the shared copy until it expires or is revoked.') }
    catch { linkInput.current?.focus(); linkInput.current?.select(); setMessage('Copy is unavailable here. The link is selected; copy it manually.') }
  }
  const options = { includeIdentity, includeImages }
  const file = useMemo(() => new File([studyShareHtml(study, institution, { includeIdentity, includeImages })], 'radgenis-report.html', { type: 'text/html' }), [study, institution, includeIdentity, includeImages])
  let canShare = false
  try {
    canShare = typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })
  } catch { /* Restricted browser contexts still offer the download action. */ }
  const share = async () => {
    if (!confirmed || inFlight.current || !canShare) return
    inFlight.current = true
    setBusy(true); setMessage('')
    try {
      await navigator.share({ files: [file], title: 'Radiology report' })
      setMessage('Report handed to your selected app.')
    } catch (error) {
      setMessage(error instanceof DOMException && error.name === 'AbortError' ? 'Sharing cancelled. No file was sent by RadGenis.' : 'Sharing was unavailable. Download the file and attach it in your approved messaging service.')
    } finally { inFlight.current = false; setBusy(false) }
  }
  return <Sheet open onClose={onClose} title="Share report & scans" subtitle="Choose exactly what leaves this workspace.">
    <div className="share-study">
      <p className="share-study-notice"><Info size={18} className="share-notice-icon" aria-hidden="true" /><span><strong>{hosted ? 'Share a file or create a link' : 'File sharing is available'}</strong>{hosted ? ' Creating a link uploads the full study, including patient details and all stored images, to your organization server. The options below limit what the recipient sees. Anyone with the link can view that copy until expiry or revocation.' : ' Hosted links require a server deployment and a signed-in account. Files you send cannot be expired or revoked here.'}</span></p>
      <fieldset disabled={busy}>
        <legend>Include in the shared copy</legend>
        <label><input type="checkbox" checked={includeIdentity} onChange={e => { setIncludeIdentity(e.target.checked); setConfirmed(false) }} /><span className="share-opt-icon" aria-hidden="true"><UserRound size={16} /></span><span>Patient identity<small>Name, patient ID and referring physician. Off by default.</small></span></label>
        <label><input type="checkbox" checked={includeImages} disabled={!study.images.length} onChange={e => { setIncludeImages(e.target.checked); setConfirmed(false) }} /><span className="share-opt-icon" aria-hidden="true"><Images size={16} /></span><span>Scan display copies · {study.images.length}<small>Images stored with this study, not original DICOM or full CT/MRI volumes. A signed-in RadGenis recipient can copy them, with Skanda's findings, into their own workspace to report on; your report is not copied.</small></span></label>
      </fieldset>
      {hosted && <label className="share-study-confirm share-code-option"><input type="checkbox" checked={withCode} disabled={busy} onChange={(e) => { setWithCode(e.target.checked); setConfirmed(false) }} /><span className="share-opt-icon" aria-hidden="true"><KeyRound size={16} /></span><span>Require a passcode<small>A 6-digit code the recipient enters to open the link. Send it separately, by SMS or a call.</small></span></label>}
      {hosted && <label className="share-expiry"><span className="share-expiry-label"><span className="share-opt-icon" aria-hidden="true"><Clock3 size={16} /></span>Link expires after</span><select className="input" disabled={busy} value={expiresInHours} onChange={(event) => { setExpiresInHours(Number(event.target.value)); setConfirmed(false) }}><option value={1}>1 hour</option><option value={24}>24 hours</option><option value={72}>3 days</option><option value={168}>7 days</option></select></label>}
      <details><summary><FileText size={16} aria-hidden="true" />Preview report text<ChevronDown size={16} className="share-chev" aria-hidden="true" /></summary><pre>{shareReportText(study, institution, options)}</pre></details>
      <p className="share-warning"><AlertTriangle size={16} aria-hidden="true" /><span>Free text and text burned into scans may contain identifying information even with patient identity off. Review the report and selected scans before sending.</span></p>
      <label className="share-study-confirm"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e => setConfirmed(e.target.checked)} /><span className="share-opt-icon" aria-hidden="true"><ShieldCheck size={16} /></span><span>I reviewed the contents and intend to share this copy with my recipient.</span></label>
      <div className="share-study-actions">
        {hosted && <ShellButton className="btn btn-primary" disabled={!confirmed || busy} onClick={createLink}><Link2 size={16} />Upload &amp; create link</ShellButton>}
        <ShellButton className={`btn ${hosted ? '' : 'btn-primary'}`} disabled={!confirmed || busy} onClick={() => { downloadFile(file.name, file, file.type); setMessage('Download started. Attach the HTML file using your approved sharing service.') }}><Download size={16} />Download file</ShellButton>
        {canShare && <ShellButton className="btn" disabled={!confirmed || busy} onClick={share}><Share2 size={16} />{busy ? 'Opening share…' : 'Choose app'}</ShellButton>}
      </div>
      <p className="share-study-meta">HTML document · {(file.size / 1024).toFixed(0)} KB · opens in a browser</p>
      <p role="status" aria-live="polite">{message}</p>
      {created && <section className="share-created" aria-label="New share link"><label htmlFor="created-share-link"><Link2 size={14} aria-hidden="true" />New link - expires {new Date(created.expiresAt).toLocaleString()}</label><input id="created-share-link" className="input" ref={linkInput} readOnly value={created.url} onFocus={(event) => event.currentTarget.select()} />{created.passcode && <p className="share-code"><span><KeyRound size={14} aria-hidden="true" />Passcode</span><b aria-label={`Passcode ${created.passcode.split('').join(' ')}`}>{created.passcode}</b><ShellButton className="btn btn-sm" onClick={() => { void navigator.clipboard?.writeText(created.passcode ?? '').then(() => setMessage('Passcode copied. Send it by a different route from the link.'), () => setMessage('Copy is unavailable here; read the passcode out instead.')) }}><Copy size={14} />Copy code</ShellButton></p>}<div className="share-study-actions"><ShellButton className="btn" disabled={busy} onClick={copyLink}><Copy size={16} />Copy link</ShellButton><a className="btn" href={`https://wa.me/?text=${encodeURIComponent(shareMessage(created))}`} target="_blank" rel="noreferrer"><MessageCircle size={16} aria-hidden="true" />WhatsApp</a><a className="btn" href={`mailto:?subject=${encodeURIComponent('Radiology report')}&body=${encodeURIComponent(shareMessage(created))}`}><Mail size={16} aria-hidden="true" />Email</a><ShellButton className="btn" disabled={busy} onClick={() => revoke(created.id)}><Ban size={16} />Revoke this link</ShellButton></div><small>This is a snapshot. Later report changes are not included. WhatsApp and Email send the link only, never the passcode.</small></section>}
      {hosted && <section className="share-history" aria-label="Share link history"><div className="share-history-heading"><h3>Link history</h3><ShellButton className="btn" disabled={busy || historyLoading} onClick={refreshHistory}><RotateCw size={14} />Refresh</ShellButton></div><p className="share-study-meta">Links can be revoked here. Their secret addresses are shown only when created.</p>{historyLoading && <p role="status">Loading links...</p>}{historyError && <p role="alert">{historyError}</p>}{!historyLoading && !historyError && shares.length === 0 && <p>No links have been created for this study.</p>}<ul>{shares.map((item) => <li key={item.id}><span><strong className="share-state" data-state={item.revokedAt ? 'revoked' : item.expiresAt <= now ? 'expired' : 'active'}>{item.revokedAt ? <Ban size={14} aria-hidden="true" /> : item.expiresAt <= now ? <Clock3 size={14} aria-hidden="true" /> : <CheckCircle2 size={14} aria-hidden="true" />}{item.revokedAt ? 'Revoked' : item.expiresAt <= now ? 'Expired' : 'Active'}{item.passcode ? <span className="share-lock"><Lock size={12} aria-hidden="true" />passcode</span> : null}</strong><small>Created {new Date(item.createdAt).toLocaleString()}<br />Expires {new Date(item.expiresAt).toLocaleString()}{item.openCount !== undefined && <><br />{item.openCount === 0 ? 'Not opened yet' : `Opened ${item.openCount} ${item.openCount === 1 ? 'time' : 'times'}${item.lastOpenedAt ? `, last ${new Date(item.lastOpenedAt).toLocaleString()}` : ''}`}</>}</small></span>{!item.revokedAt && item.expiresAt > now && <ShellButton className="btn" disabled={busy} onClick={() => revoke(item.id)} aria-label={`Revoke link created ${new Date(item.createdAt).toLocaleString()}`}><Ban size={14} />Revoke</ShellButton>}</li>)}</ul></section>}
    </div>
  </Sheet>
}
