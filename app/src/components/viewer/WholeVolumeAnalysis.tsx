import { ScanButton } from './ScanButton'
import { useEffect, useMemo, useState } from 'react'
import { useApp } from '../../store'
import { getSliceGeometry, type Volume, type VolumePlane } from '../../lib/volume'
import { reviewedVolumeReads } from '../../lib/volumeReview'
import { volumeCoverage, type SliceRead } from '../../lib/volumeAnalysis'
import { volumeFingerprint } from '../../lib/volumeJobIdentity'
import { analysisPlane, auditVolumeJob, HOSTED_SAMPLE_SLICES, pauseVolumeJob, startVolumeJob, subscribeVolumeJob, type VolumeJob } from '../../lib/volumeJobs'
import { SERVER_MODE } from '../../lib/session'

const planes: VolumePlane[] = ['axial', 'coronal', 'sagittal']
const EMPTY_READS: SliceRead[] = []
const duration = (ms: number) => {
  const seconds = Math.max(0, Math.round(ms / 1000))
  return seconds >= 3600 ? `${Math.floor(seconds / 3600)} h ${Math.floor(seconds % 3600 / 60)} min` : seconds >= 60 ? `${Math.floor(seconds / 60)} min ${seconds % 60} s` : `${seconds} s`
}
export function WholeVolumeAnalysis({ volume, modality, title, center, width, onNavigate, onReads }: {
  volume: Volume; modality: string; title: string; center: number; width: number
  onReads: (reads: SliceRead[], plane: VolumePlane) => void
  onNavigate: (plane: VolumePlane, index: number, window: { center: number; width: number }) => void
}) {
  const settings = useApp((s) => s.settings)
  const connection = useApp((s) => s.connection)
  // Skanda reads axial slices (reformatted when the scan was acquired in another plane).
  const { plane, count } = useMemo(() => analysisPlane(volume, settings.model), [volume, settings.model])
  const acquiredPlane = useMemo(() => planes.find((p) => getSliceGeometry(volume, p).axis === 2)!, [volume])
  const [identity, setIdentity] = useState('')
  const [job, setJob] = useState<VolumeJob | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [confirmRestart, setConfirmRestart] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    let active = true, unsubscribe: (() => void) | undefined
    void (async () => {
      try {
        const id = `${await volumeFingerprint(volume)}:${modality.toUpperCase()}`
        const restored = await auditVolumeJob(id,volume)
        if (!active) return
        setIdentity(id); setJob(restored); setLoading(false)
        unsubscribe = subscribeVolumeJob(id, setJob)
      } catch {
        if (active) { setLoading(false); setLoadError('Could not restore saved review data. Reload this page before starting another review.') }
      }
    })()
    // A running job lives outside this component and continues through in-app navigation.
    return () => { active = false; unsubscribe?.() }
  }, [volume, modality])
  const reads = job?.reads ?? EMPTY_READS
  const running = job?.status === 'running'
  const snapshot = job?.snapshot
  const reviews = job?.reviews
  const displayReads = useMemo(() => reviewedVolumeReads({ reads, reviews }), [reads, reviews])
  useEffect(() => { onReads(displayReads, plane) }, [displayReads, plane, onReads])
  useEffect(() => {
    if (!running) return
    const interval = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(interval)
  }, [running])
  const coverage = volumeCoverage(reads, count, job?.sample)
  // A sampled read (hosted site) sets out to read only its sample; a new one would sample the same way.
  const planned = job?.sample?.length ?? (SERVER_MODE ? Math.min(count, HOSTED_SAMPLE_SLICES) : count)
  const changed = !!snapshot && (snapshot.center !== center || snapshot.width !== width || snapshot.model !== settings.model || snapshot.settings.baseUrl !== settings.baseUrl)
  const elapsed = (job?.elapsedMs ?? 0) + (running ? Math.max(0, now - (job?.runStartedAt ?? now)) : 0)
  const durations = reads.filter((r) => r.analysis && !r.analysis.truncated && r.analysis.durationMs > 0).map((r) => r.analysis!.durationMs)
  const estimatedRemaining = durations.length >= 2 ? durations.slice(-5).reduce((sum, ms) => sum + ms, 0) / Math.min(5, durations.length) * (coverage.total - coverage.completed) : null
  const run = (restart = false) => {
    if (!identity || running) return
    void startVolumeJob({ identity, volume, title, modality, settings, center, width, restart }).catch(reason => setLoadError(reason instanceof Error ? reason.message : 'Could not start this review.'))
  }
  const status = loading ? 'Restoring saved review…' : !job ? 'Not analyzed' : running ? 'Analysis running' : coverage.complete ? 'Analysis complete' : job.status === 'error' ? 'Analysis stopped' : 'Analysis paused'
  return <section className="volume-analysis" aria-label="Whole volume analysis">
    <div className="volume-analysis-heading"><h3>Volume analysis</h3><ScanButton className="btn btn-primary btn-sm" disabled={loading || !!loadError || running || connection !== 'online' || coverage.complete} onClick={() => run()}>{loading ? 'Restoring…' : coverage.complete ? 'Analysis complete' : running ? 'Analyzing…' : job ? 'Resume analysis' : 'Analyze volume'}</ScanButton></div>
    <p role="status"><strong>{status}</strong>{job ? ` · ${coverage.completed}/${coverage.total} ${coverage.sampled ? `sampled slices (of ${count})` : 'slices'} analyzed` : ''}</p>
    {/* Why it stopped, where it is seen: directly under the status, not below the method notes. */}
    {!running && job?.error && <p role="alert" className="volume-analysis-error">{job.error}</p>}
    {!!reads.flatMap(read=>read.analysis?.findings??[]).filter(f=>f.validationIssues?.length).length && <p className="volume-review-note">Some model claims failed source-consistency checks and are withheld from overlays and reports. Review the flagged findings below.</p>}
    {job && <progress aria-label="Volume analysis coverage" max={coverage.total} value={coverage.completed} style={{ width: '100%', accentColor: 'var(--accent)' }} />}
    {job && !coverage.complete && <p className="volume-review-note">Incomplete coverage: {coverage.total - coverage.completed} {coverage.sampled ? 'sampled ' : ''}slices still need a complete response.</p>}
    {running && <><p role="status">{job?.progress}</p><p>Elapsed {duration(elapsed)}{estimatedRemaining !== null ? ` · About ${duration(estimatedRemaining)} remaining, based on recent slices` : ' · Estimating remaining time after two slices'}</p><ScanButton className="btn btn-sm" onClick={() => pauseVolumeJob(identity)}>Pause analysis</ScanButton></>}
    {!running && job && <p>Elapsed {duration(elapsed)} · {coverage.complete ? 'Review findings before clinical use.' : 'Resume retries failed or incomplete slices.'}</p>}
    <details className="volume-analysis-method"><summary>Analysis scope &amp; storage</summary>
      <p>{`${planned < count ? `${planned} of ${count}` : count} ${plane === acquiredPlane ? `acquired ${plane}` : `${plane} (reformatted from the ${acquiredPlane} acquisition)`} slices${planned < count ? ', evenly spaced (a sampled read: each read uses shared GPU time),' : ','} analyzed`} independently at W {snapshot?.width ?? width} / L {snapshot?.center ?? center}. One window and one series; no combined 3D model interpretation.</p>
      <p>{snapshot?.model || settings.model} · Results are saved in this browser. Analysis continues during in-app navigation; closing or refreshing pauses it at the last saved slice.</p>
    </details>
    {connection !== 'online' && !running && <ScanButton className="btn btn-sm" onClick={() => useApp.getState().openSheet('settings')}>Connect model</ScanButton>}
    {loadError && <p role="alert">{loadError}</p>}
    {job?.notice && <p className="volume-review-note">{job.notice}</p>}
    {job?.storageError && <p role="alert">{job.storageError}</p>}
    {changed && <p>View or model changed. Resume keeps the original model, endpoint and window. Restart uses current settings.</p>}
    {!running && job && (confirmRestart
      ? <div className="volume-restart-confirm" role="group" aria-label="Confirm restart">
          <p>Start a new review of every slice with the current settings? The previous saved review stays in this browser.</p>
          <div><ScanButton className="btn btn-sm" onClick={() => setConfirmRestart(false)}>Cancel</ScanButton><ScanButton className="btn btn-primary btn-sm" disabled={connection !== 'online'} onClick={() => { setConfirmRestart(false); run(true) }}>Restart analysis</ScanButton></div>
        </div>
      : <ScanButton className="btn btn-sm" onClick={() => setConfirmRestart(true)} disabled={connection !== 'online'}>Restart volume analysis</ScanButton>)}
    {reads.length > 0 && <div className="volume-analysis-result">
      <details><summary>Raw slice results ({reads.length})</summary>{reads.map((r) => <article key={r.index}>
        <ScanButton className="btn btn-sm" onClick={() => onNavigate(plane, r.index, snapshot!)}>View {plane} slice {r.index + 1}</ScanButton>
        {r.error ? <p role="alert">{r.error}</p> : <p>{r.analysis?.impression || 'No impression returned'}</p>}
        {r.analysis?.truncated && <p>Incomplete response. Resume analysis to retry this slice.</p>}
      </article>)}</details>
    </div>}
  </section>
}
