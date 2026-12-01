import { ShellButton } from '../shell/ShellButton'
import { analysisEligibility } from '../../lib/modality'
// OWNER: Agent 4 (Report). The inspector report editor, sign-off, and print/copy/export bar.
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { AlertTriangle, ArrowLeft, ArrowRightCircle, Check, ClipboardList, Copy, Download, Edit3, EyeOff, FileArchive, FileJson, FileSignature, FileText, GitCompare, LayoutTemplate, Library, ListChecks, ListOrdered, Printer, RefreshCw, RotateCw, ScanLine, Share2, ShieldCheck, Sparkles, SpellCheck, Stethoscope, Undo2 } from 'lucide-react'
import { useActiveStudy, useApp } from '../../store'
import { SERVER_MODE, useSession } from '../../lib/session'
import { cancelReport, generateStudyReport, reportSourceKey, useReportJob } from '../../lib/analysis'
import { excludedFindings, isUnconfirmed } from '../../lib/classifier'
import type { PatientInfo, ReportDraft, ReportFieldKey, Study } from '../../types'
import {
  downloadFile,
  exclusionReason,
  reportPatient,
  reportToPlainText,
  studyFileName,
  studyToJson,
} from '../../lib/reportExport'
import { Sheet } from '../shell/Sheet'
import { impressionFromFindings, tidySections } from '../../lib/reportAssist'
import { studyToFhir } from '../../lib/fhirExport'
import { toast } from '../shell/toastStore'
import { PrintReport } from './PrintReport'
import { ShareStudySheet } from './ShareStudySheet'
import { RichSectionEditor } from './RichSectionEditor'
import { captureSignedReport } from '../../lib/trainingCapture'
import { offerNextStudy } from '../shell/worklistNav'
import { DictationBar } from './DictationBar'
import { archiveName, buildStudyArchive } from '../../lib/studyArchive'
import { undoRegenerate } from '../../lib/reportUndo'
import { TemplatesSheet } from './TemplatesSheet'
import { ReportHistory, SignedReportActions } from './ReportIntegrity'
import { signPatch } from '../../lib/reportVersions'
import { sectionTitle, templateForReport, useTemplates } from '../../lib/reportTemplates'
import { reportQa, uncommunicatedCritical } from '../../lib/reportQa'
import { GuidelineHelper } from './GuidelineHelper'
import { suggestGuidelines, unappliedSuggestions } from '../../lib/guidelineSuggest'
import { CriticalCommsForm } from './CriticalCommsForm'
import { FollowUpsCard } from './FollowUpsCard'
import { signFollowUps, syncFollowUps, undecidedFollowUps } from '../../lib/followUps'
import { ExamLibrarySheet, ExamTemplatePicker } from './ExamTemplates'
import { fieldLabel, mergeTemplateSections, requiredUnfilled, unresolvedFields, type ExamTemplate } from '../../lib/examTemplates'
import { plainToHtml } from '../../lib/richText'
import './report.css'

const REPORT_FIELDS: { key: ReportFieldKey; label: string; icon: ReactNode; emphasis?: boolean }[] = [
  { key: 'technique', label: 'Technique', icon: <ScanLine /> },
  { key: 'comparison', label: 'Comparison', icon: <GitCompare /> },
  { key: 'findings', label: 'Findings', icon: <ListChecks /> },
  { key: 'impression', label: 'Impression', icon: <Stethoscope />, emphasis: true },
  { key: 'recommendations', label: 'Recommendations', icon: <ArrowRightCircle /> },
]

const DISCLAIMER_LINE =
  'AI-generated decision support — findings must be verified by a qualified radiologist before clinical use. Not a diagnosis.'

interface AutoGrowFieldProps {
  value: string
  onChange?: (value: string) => void
  readOnly?: boolean
  placeholder?: string
  label?: string
  hint?: string
  icon?: ReactNode
  emphasis?: boolean
  sectionId?: string
}

/** A textarea that grows to fit its content. Value is the single source of truth; caret stays stable. */
function AutoGrowField({ value, onChange, readOnly, placeholder, label, hint, icon, emphasis, sectionId }: AutoGrowFieldProps) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const fieldId = useId()

  const adjust = useCallback(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [])

  // Re-measure whenever the text changes and whenever the panel width changes (wrapping changes height).
  useLayoutEffect(adjust, [adjust, value])
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(adjust)
    ro.observe(el)
    return () => ro.disconnect()
  }, [adjust])

  return (
    <section id={sectionId} className={`rp-sec${readOnly ? ' rp-sec-ro' : ''}${emphasis ? ' rp-sec-em' : ''}`}>
      {label ? (
        <label className="rp-sec-head" htmlFor={fieldId}>
          {icon}
          {label}
        </label>
      ) : null}
      <textarea
        id={fieldId}
        aria-describedby={hint ? `${fieldId}-hint` : undefined}
        ref={ref}
        className="rp-sec-text"
        rows={1}
        value={value}
        readOnly={readOnly}
        placeholder={placeholder}
        aria-label={label}
        onChange={(e) => onChange?.(e.target.value)}
      />
      {hint ? <div id={`${fieldId}-hint`} className="rp-sec-hint">{hint}</div> : null}
    </section>
  )
}

function initials(name?: string) {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean)
  return parts.length ? (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() : '?'
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** Every image is a plain radiograph (by DICOM modality, or by the analysis when the import had none). */
function radiographOnly(study: Study): boolean {
  return study.images.length > 0 && study.images.every((img) => {
    const modality = img.sourceModality?.trim().toUpperCase()
    if (modality) return modality === 'CR' || modality === 'DX'
    return /radiograph|x-?ray/i.test(img.analysis?.modality ?? '')
  })
}

function samePatient(a: PatientInfo, b: PatientInfo): boolean {
  return (Object.keys(a) as (keyof PatientInfo)[]).every((k) => a[k] === b[k])
}

function StatusChip({ edited, signed, method }: { edited: boolean; signed: boolean; method?: ReportDraft['draftMethod'] }) {
  if (signed) return null
  if (edited) {
    return (
      <span className="rp-pill rp-pill-edited">
        <Check size={12} /> Edited
      </span>
    )
  }
  return (
    <span className="rp-pill rp-pill-draft">
      <FileText size={12} /> {method === 'findings' ? 'Findings draft' : 'AI draft'}
    </span>
  )
}

/** Things a reviewer should know before signing. Empty → sign straight away. */
function signChecklist(study: Study, report: ReportDraft, stale: boolean): string[] {
  const items: string[] = []
  const total = study.images.length
  const analysed = study.images.filter((img) => img.analysis != null)
  if (analysed.length < total) items.push(`${total - analysed.length} of ${total} images not analysed.`)
  const unreviewed = analysed.flatMap((img) =>
    (img.analysis?.findings ?? []).filter((f) => f.severity !== 'normal' && isUnconfirmed(f)),
  )
  if (unreviewed.length)
    items.push(`${plural(unreviewed.length, 'AI finding')} not supported by the classifier cross-check and not yet reviewed (in the draft as unconfirmed).`)
  const truncated = analysed.filter((img) => img.analysis?.truncated)
  if (truncated.length)
    items.push(`${plural(truncated.length, 'analysis', 'analyses')} cut off at the token limit — findings may be incomplete.`)
  const noCheck = analysed.filter((img) => {
    const s = img.analysis?.classifierStatus
    // The hosted site has no classifier service, so "unavailable" is the normal state there, not something to resolve.
    // A classifier that was expected and failed ("error") is always listed.
    return s === 'error' || (s === 'unavailable' && !SERVER_MODE)
  })
  if (noCheck.length) items.push(`Classifier cross-check did not run for ${plural(noCheck.length, 'image')}.`)
  const empty = REPORT_FIELDS.filter((f) => !report[f.key].trim()).map((f) => f.label)
  if (empty.length) items.push(`Empty section${empty.length === 1 ? '' : 's'}: ${empty.join(', ')}.`)
  if (stale) items.push('The draft is out of date: images, reviews or patient details changed since drafting.')
  // Text QA: laterality, sex-specific anatomy, impression coverage, lesion size, critical comms, dictation leftovers.
  items.push(...reportQa(study, report).map((issue) => issue.message))
  const undecided = undecidedFollowUps(syncFollowUps(report))
  if (undecided.length)
    items.push(`${plural(undecided.length, 'follow-up recommendation')} not marked Track or Decline: “${undecided[0].text}”${undecided.length > 1 ? ', …' : ''}`)
  const fields = unresolvedFields(report).filter((f) => !f.field.required)
  if (fields.length)
    items.push(`${plural(fields.length, 'template field')} not filled in: ${fields.slice(0, 3).map((f) => `[${fieldLabel(f.field)}]`).join(', ')}${fields.length > 3 ? ', …' : ''}.`)
  return items
}

/** Items that stop signing outright: required template fields ([value*]) still in the text. */
function signBlockers(report: ReportDraft): string[] {
  return requiredUnfilled(report).map(({ section, field }) => `Required field in ${section}: [${fieldLabel(field)}]`)
}

/** AI findings left out of the draft. Collapsed to a count; expands to each one with a Re-include action. */
function ExcludedBanner({ study, locked }: { study: Study; locked: boolean }) {
  const setFindingReview = useApp((s) => s.setFindingReview)
  const [open, setOpen] = useState(false)
  const excluded = excludedFindings(study).filter((e) => e.finding.severity !== 'normal')
  if (!excluded.length) return null

  return (
    <section className="rp-card rp-excl" aria-label="AI findings excluded from the draft">
      <ShellButton type="button" className="rp-excl-head" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <EyeOff size={14} />
        <span className="rp-excl-title">
          Excluded from draft: {plural(excluded.length, 'AI finding')}
        </span>
        <span className="rp-excl-toggle">{open ? 'hide' : 'view'}</span>
      </ShellButton>
      {open ? (
        <ul className="rp-excl-list">
          {excluded.map(({ imageId, imageName, finding }) => (
            <li key={imageId + finding.id} className="rp-excl-item">
              <div className="rp-excl-body">
                <div className="rp-excl-name">
                  {finding.title || 'Finding'}
                  {finding.source === 'maira2' ? <span className="rp-excl-src"> · MAIRA-2</span> : null}
                </div>
                <div className="rp-excl-meta">
                  {imageName} · {exclusionReason(finding)}
                </div>
              </div>
              {!locked ? (
                <ShellButton
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setFindingReview(study.id, imageId, finding.id, 'accepted')}
                >
                  Re-include
                </ShellButton>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {open && !locked ? (
        <div className="rp-excl-hint">Re-including a finding marks the draft out of date; regenerate to use it.</div>
      ) : null}
    </section>
  )
}

export function ReportPanel() {
  const study = useActiveStudy() as Study | null
  const settings = useApp((s) => s.settings)
  const job = useReportJob()
  // With accounts, a signature names the signed-in account; it is not free text another user could type.
  const sessionUser = useSession((state) => state.user)
  // "Dr A Rao (a.rao@hospital.org)": the account's name from sign-up or Settings → Account, with its email for audit.
  const accountSigner = SERVER_MODE && sessionUser ? (sessionUser.fullName ? `${sessionUser.fullName} (${sessionUser.email})` : sessionUser.email) : undefined
  // Only show a draft's progress or error on the study it was started for.
  const reportJob = study && job.studyId === study.id ? job : { running: false, progressText: undefined, error: undefined }
  const setReport = useApp((s) => s.setReport)
  const updatePatient = useApp((s) => s.updatePatient)
  const openSheet = useApp((s) => s.openSheet)

  const [confirmRegen, setConfirmRegen] = useState(false)
  const [checklist, setChecklist] = useState<string[] | null>(null)
  const [blockers, setBlockers] = useState<string[]>([])
  // Report assists: a preview of an extractive impression or a wording tidy, applied only on confirmation.
  const [assist, setAssist] = useState<
    | { kind: 'impression'; text: string; note: string }
    | { kind: 'tidy'; changes: { section: ReportFieldKey; before: string; after: string }[]; refused: { section: ReportFieldKey; reason: string }[] }
    | null
  >(null)
  const [copied, setCopied] = useState(false)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [anonymise, setAnonymise] = useState(false)

  const report = study?.report ?? null
  const signed = report?.signed ?? false
  const stale = !!(study && report?.sourceKey && report.sourceKey !== reportSourceKey(study))

  const analyzedCount = useMemo(
    () => (study ? study.images.filter((img) => img.analysis != null).length : 0),
    [study],
  )
  const totalCount = study?.images.length ?? 0

  const onFieldChange = useCallback(
    (key: ReportFieldKey) => (html: string, plain: string) => {
      if (!study) return
      // `edited` persists so the Edited / AI draft chip survives reloads. The plain text stays the source for checks and exports.
      setReport(study.id, { [key]: plain, rich: { ...report?.rich, [key]: html }, ...(report?.edited ? {} : { edited: true }) } as Partial<ReportDraft>)
    },
    [study, report, setReport],
  )
  const templates = useTemplates((s) => s.templates)
  const templatesLoaded = useTemplates((s) => s.loaded)
  const loadTemplates = useTemplates((s) => s.load)
  useEffect(() => { if (!templatesLoaded) void loadTemplates() }, [templatesLoaded, loadTemplates])
  const [templatesOpen, setTemplatesOpen] = useState(false)
  const [examPickerOpen, setExamPickerOpen] = useState(false)
  const [examLibraryOpen, setExamLibraryOpen] = useState(false)

  // Replace overwrites the sections the template fills; insert appends its text and keeps existing formatting.
  const applyExamTemplate = useCallback((template: ExamTemplate, mode: 'replace' | 'insert') => {
    if (!study) return
    const merged = mergeTemplateSections(report ?? {}, template, mode)
    const patch: Partial<ReportDraft> = { ...merged, edited: true }
    if (mode === 'insert' && report) {
      const rich = { ...report.rich }
      for (const key of Object.keys(merged) as ReportFieldKey[]) {
        rich[key] = report[key].trim() ? (report.rich?.[key] ?? plainToHtml(report[key])) + plainToHtml(template.sections[key] ?? '') : plainToHtml(merged[key] ?? '')
      }
      patch.rich = rich
    }
    setReport(study.id, patch)
    toast(`Applied “${template.name}”. Tab or F2 moves between [fields].`, 'success')
  }, [study, report, setReport])
  const examSheets = study ? (
    <>
      <ExamTemplatePicker open={examPickerOpen} onClose={() => setExamPickerOpen(false)} study={study} current={report ?? {}}
        onApply={applyExamTemplate} onManage={() => setExamLibraryOpen(true)} />
      <ExamLibrarySheet open={examLibraryOpen} onClose={() => setExamLibraryOpen(false)} />
    </>
  ) : null

  const sign = useCallback((overrides: string[] = []) => {
    if (!study || !report) return
    setChecklist(null)
    // Before setReport: signing bumps updatedAt and would move this study in the worklist order.
    offerNextStudy(study.id)
    // Each sign-off appends an immutable version (text, patient snapshot, overrides) to the report history.
    const signedAt = Date.now()
    // Tracked follow-ups get their due date from this sign-off (an earlier signature's date is kept on re-sign).
    setReport(study.id, { ...signPatch(report, { signedAt, signedBy: accountSigner ?? report.radiologist.trim(), patient: study.patient, overrides }), followUps: signFollowUps(report, signedAt) })
    // Ground truth for model improvement: reviewer decisions and the AI draft beside the signed text.
    const signedStudy = useApp.getState().studies.find((s) => s.id === study.id)
    if (signedStudy) void captureSignedReport(signedStudy)
  }, [study, report, setReport, accountSigner])

  const onSign = useCallback(() => {
    if (!study || !report) return
    const items = signChecklist(study, report, stale)
    const blocked = signBlockers(report)
    setBlockers(blocked)
    if (items.length || blocked.length) setChecklist(items)
    else sign()
  }, [study, report, stale, sign])

  const onRegenerate = useCallback(() => {
    if (!study) return
    setConfirmRegen(false)
    // generateStudyReport keeps the current draft in report.previous for Undo.
    void generateStudyReport(study.id)
  }, [study])

  const onUndoRegenerate = useCallback(() => {
    const restored = study && report ? undoRegenerate(report) : null
    if (!study || !restored) return
    // Undo restores draft text only; history recorded since the snapshot (versions, addenda, critical comms) stays.
    setReport(study.id, restored)
  }, [study, report, setReport])

  const plain = useMemo(() => (study ? reportToPlainText(study, settings) : ''), [study, settings])

  const onCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(plain)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      setCopied(false)
      toast('Clipboard unavailable. Use Text to download the report.', 'error')
    }
  }, [plain])

  const onDownloadTxt = useCallback(() => {
    if (!study) return
    downloadFile(studyFileName(study, 'txt'), plain, 'text/plain')
  }, [study, plain])

  const onDownloadJson = useCallback(() => {
    if (!study) return
    const json = JSON.stringify(studyToJson(study, { anonymise, institution: settings.institution }), null, 2)
    downloadFile(studyFileName(anonymise ? { ...study, title: 'anonymised-study' } : study, 'json'), json, 'application/json')
  }, [study, settings, anonymise])

  // FHIR R4 Bundle (Patient, DiagnosticReport, Observations) for hospital and RIS systems.
  const onDownloadFhir = useCallback(() => {
    if (!study) return
    const bundle = JSON.stringify(studyToFhir(study, { anonymise, institution: settings.institution }), null, 2)
    downloadFile(studyFileName(anonymise ? { ...study, title: 'anonymised-study' } : study, 'fhir.json'), bundle, 'application/fhir+json')
  }, [study, settings, anonymise])

  // On-prem export: this study, or every study in this workspace with the same patient ID, as one ZIP.
  const allStudies = useApp((s) => s.studies)
  const patientStudies = useMemo(() => {
    const id = study?.patient.patientId.trim()
    if (!id) return []
    return allStudies.filter((s) => s.patient.patientId.trim() === id && s.images.length > 0)
      .sort((a, b) => (a.patient.studyDate || '').localeCompare(b.patient.studyDate || '') || a.createdAt - b.createdAt)
  }, [study, allStudies])
  const [archiving, setArchiving] = useState('')
  const onArchive = useCallback(async (scope: 'study' | 'patient') => {
    if (!study || archiving) return
    const studies = scope === 'patient' && patientStudies.length > 1 ? patientStudies : [study]
    setArchiving('Preparing export…')
    try {
      const blob = await buildStudyArchive(studies, settings, setArchiving, (s) => templateForReport(templates, s.report)?.letterhead)
      downloadFile(archiveName(studies), blob, 'application/zip')
      toast(studies.length > 1 ? `Exported ${studies.length} studies for this patient.` : 'Study exported with its report and findings.', 'success')
    } catch (error) {
      toast(error instanceof Error ? `Export failed: ${error.message}` : 'Export failed.', 'error')
    } finally { setArchiving('') }
  }, [study, archiving, patientStudies, settings, templates])

  // Reset transient UI state when the active study changes.
  const studyKey = study?.id ?? ''
  const [prevStudy, setPrevStudy] = useState(studyKey)
  if (prevStudy !== studyKey) {
    setPrevStudy(studyKey)
    setConfirmRegen(false)
    setChecklist(null)
    setCopied(false)
    setPreviewOpen(false)
  }

  if (!study) {
    return (
      <div className="rp-panel">
        <div className="rp-empty">
          <div className="rp-empty-ico">
            <FileText />
          </div>
          <div className="rp-empty-title">No study open</div>
          <div className="rp-empty-text">Select or create a study to view or draft its report.</div>
        </div>
      </div>
    )
  }

  if (!report && study.images.length > 0 && study.images.every((image) => !analysisEligibility(image).supported)) {
    return <div className="rp-panel"><h2 className="preview-heading">Report unavailable</h2><p className="preview-note">These images are available for preview. Analysis supports chest X-rays and CT/MRI images.</p></div>
  }

  if (analyzedCount === 0 && !report) {
    return (
      <div className="rp-panel">
        <div className="rp-empty">
          <div className="rp-empty-ico">
            <FileText />
          </div>
          <div className="rp-empty-title">Draft your report</div>
          <div className="rp-empty-text">
            Analyze at least one image to draft a report. {settings.model} will synthesize all analyzed images and patient
            context into a structured, signable report.
          </div>
          <div className="rp-empty-count">{analyzedCount} of {totalCount} images analyzed</div>
          <ShellButton type="button" className="btn btn-sm" onClick={() => setExamPickerOpen(true)}><LayoutTemplate aria-hidden="true" />Start from exam template</ShellButton>
        </div>
        {examSheets}
      </div>
    )
  }

  if (!report) {
    return (
      <div className="rp-panel">
        <div className="card rp-draft-card">
          {reportJob.running ? (
            <div className="rp-progress">
              <div className="rp-progress-row">
                <div className="spinner" />
                <span className="rp-progress-text">{reportJob.progressText ?? 'Drafting report…'}</span>
              </div>
              <div className="rp-progress-bar">
                <span />
              </div>
            </div>
          ) : (
            <>
              <div className="rp-draft-title">Draft report from analyzed images</div>
              <div className="rp-draft-text">
                Create an editable draft from {analyzedCount} analyzed image{analyzedCount === 1 ? '' : 's'}.
                Unreviewed findings remain marked as possible. No additional GPU request is needed.
                {analyzedCount < totalCount ? ` ${totalCount - analyzedCount} image${totalCount - analyzedCount === 1 ? ' is' : 's are'} not analyzed yet and will be left out.` : ''}
              </div>
            </>
          )}
          {reportJob.error ? <div className="rp-progress-error">{reportJob.error}</div> : null}
          <div className="rp-actions" style={{ marginTop: 'var(--sp-4)' }}>
            <ShellButton
              type="button"
              className="btn btn-primary btn-lg"
              disabled={reportJob.running}
              onClick={() => generateStudyReport(study.id)}
            >
              {reportJob.running ? <div className="spinner" /> : <FileText size={16} />}{' '}
              {reportJob.running ? 'Drafting…' : 'Draft from findings'}
            </ShellButton>
            {!reportJob.running && <ShellButton type="button" className="btn"
              title="Requires available model quota. Falls back to existing findings if quota is exhausted."
              onClick={() => generateStudyReport(study.id, 'model')}><Sparkles aria-hidden="true" />Draft with model</ShellButton>}
            {reportJob.running ? (
              <ShellButton type="button" className="btn btn-destructive" onClick={cancelReport}>
                Cancel
              </ShellButton>
            ) : <ShellButton type="button" className="btn" onClick={() => setExamPickerOpen(true)}><LayoutTemplate aria-hidden="true" />Exam template</ShellButton>}
          </div>
        </div>
        <div className="rp-disclaimer">{DISCLAIMER_LINE}</div>
        {examSheets}
      </div>
    )
  }

  // Report editor. Once signed the header shows the patient details frozen at signing.
  const patient = reportPatient(study)
  const patientChangedSinceSign = signed && !!report.patientSnapshot && !samePatient(report.patientSnapshot, study.patient)
  const updatedLabel = report.updatedAt ? new Date(report.updatedAt).toLocaleString() : ''
  const completedSections = REPORT_FIELDS.filter((field) => report[field.key].trim()).length
  const reviewFindings = study.images.flatMap((img) => img.analysis?.findings ?? []).filter((f) => f.severity !== 'normal')
  const reviewedFindings = reviewFindings.filter((f) => !!f.review).length
  const template = templateForReport(templates, report)
  const sectionLabels = Object.fromEntries(REPORT_FIELDS.map((f) => [f.key, sectionTitle(template, f.key)])) as Record<ReportFieldKey, string>
  // Findings in the dictated text that a guideline helper covers (cheap regex over a few sentences; below the early
  // returns, so no hook). Suggestions already cited in Recommendations drop out.
  const guidelineSuggestions = signed ? [] : unappliedSuggestions(
    suggestGuidelines(`${report.findings}\n${report.impression}`, { indication: patient.indication, technique: report.technique, radiograph: radiographOnly(study) }),
    report.recommendations,
  )

  return (
    <div className="rp-panel">
      <header className="rp-workspace-title"><div><h1>{signed ? 'Signed report' : 'Report draft'}</h1></div></header>
      <div className={`rp-pin${signed ? ' rp-pin-signed' : ''}`} role="note">
        {signed ? <ShieldCheck size={13} /> : <AlertTriangle size={13} />}
        {signed
          ? 'Signed report · AI-assisted decision support'
          : 'Unsigned AI draft — decision support, verify before use'}
      </div>

      <section className="rp-card rp-patient">
        <div className="rp-patient-top">
          <div className="rp-patient-id">
            <div className="rp-avatar" aria-hidden>
              {initials(patient.name)}
            </div>
            <div>
              <div className="rp-patient-name">{patient.name || 'Unnamed patient'}</div>
              <div className="rp-patient-sub">
                {[patient.patientId, [patient.age, patient.sex].filter(Boolean).join(' · ')].filter(Boolean).join('  ·  ') ||
                  'No demographics recorded'}
              </div>
            </div>
          </div>
          <ShellButton type="button" className="btn btn-plain btn-sm" onClick={() => openSheet('patient')}>
            <Edit3 size={14} /> Edit
          </ShellButton>
        </div>
        <div className="rp-meta-row">
          <StatusChip edited={!!report.edited} signed={signed} method={report.draftMethod} />
          <span className="rp-report-meta">
            {patient.studyDate ? `Study ${patient.studyDate} · ` : ''}Updated {updatedLabel}
          </span>
        </div>
        {patientChangedSinceSign ? (
          <div className="rp-patient-note">
            Patient details were changed after signing. The signed report keeps the details shown here; add an addendum or correct the report to change it.
          </div>
        ) : null}
      </section>

      {stale && !signed ? (
        <section className="rp-card rp-banner rp-banner-warn" role="status">
          <AlertTriangle size={15} className="rp-banner-ico" />
          <div className="rp-banner-text">
            Report is out of date: images, reviews or patient details changed since drafting.
          </div>
          <ShellButton type="button" className="btn btn-sm" disabled={reportJob.running} onClick={onRegenerate}>
            <RefreshCw size={13} /> Regenerate
          </ShellButton>
        </section>
      ) : null}

      {reportJob.running ? (
        <section className="rp-card rp-banner" role="status">
          <div className="spinner" />
          <div className="rp-banner-text">{reportJob.progressText ?? 'Drafting report…'}</div>
          <ShellButton type="button" className="btn btn-sm btn-destructive" onClick={cancelReport}>
            Cancel
          </ShellButton>
        </section>
      ) : reportJob.error ? (
        <div className="rp-progress-error">{reportJob.error}</div>
      ) : null}

      {report.previous && !signed && !reportJob.running ? (
        <section className="rp-card rp-banner">
          <RefreshCw size={14} className="rp-banner-ico rp-banner-ico-muted" />
          <div className="rp-banner-text">Draft regenerated. The previous version is kept until you undo or sign.</div>
          <ShellButton type="button" className="btn btn-sm" onClick={onUndoRegenerate}>
            <Undo2 size={13} /> Undo regenerate
          </ShellButton>
        </section>
      ) : null}

      {signed ? (
        <section className="rp-card rp-seal">
          <div className="rp-seal-row">
            <div className="rp-seal-ico">
              <ShieldCheck />
            </div>
            <div className="rp-seal-text">
              <span className="rp-seal-name">Signed by {report.radiologist || 'radiologist'}</span>
              <span className="rp-seal-date">{report.signedAt ? new Date(report.signedAt).toLocaleString() : '—'}</span>
              {report.signOverrides?.length ? (
                <span className="rp-seal-date">Signed past unresolved items: {report.signOverrides.join(' ')}</span>
              ) : null}
            </div>
          </div>
          <SignedReportActions studyId={study.id} report={report} by={accountSigner ?? report.radiologist} />
        </section>
      ) : null}

      <section className="rp-readiness" aria-label="Report progress">
        <span>{completedSections}/{REPORT_FIELDS.length} sections</span>
        <span>{reviewedFindings}/{reviewFindings.length} findings reviewed</span>
        <span>{analyzedCount}/{totalCount} images analyzed</span>
      </section>
      <section className="rp-card tpl-pick" aria-label="Report template">
        <label className="tpl-pick-label">
          Template
          <select
            className="input"
            value={report.templateId && templates.some((t) => t.id === report.templateId) ? report.templateId : ''}
            disabled={signed}
            onChange={(e) => setReport(study.id, { templateId: e.target.value || undefined })}
          >
            <option value="">{templates.find((t) => t.isDefault) ? `Default (${templates.find((t) => t.isDefault)!.name})` : 'Standard header'}</option>
            {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        <ShellButton type="button" className="btn btn-sm" onClick={() => setTemplatesOpen(true)}>Manage</ShellButton>
      </section>
      {!signed ? (
        <section className="rp-card exam-pick" aria-label="Exam template">
          <ShellButton type="button" className="btn btn-sm" onClick={() => setExamPickerOpen(true)}><LayoutTemplate aria-hidden="true" />Apply exam template</ShellButton>
          <ShellButton type="button" className="btn btn-sm btn-plain" onClick={() => setExamLibraryOpen(true)}><Library aria-hidden="true" />Templates &amp; macros</ShellButton>
          <span className="exam-pick-hint">Type .name + Space for a macro · Tab / F2 next field</span>
        </section>
      ) : null}
      {!signed ? <DictationBar key={study.id} disabled={signed} labels={sectionLabels} studyId={study.id} /> : null}
      <nav className="rp-section-nav" aria-label="Report sections">
        {REPORT_FIELDS.map((field) => <ShellButton key={field.key} type="button" onClick={() => {
          const section = document.getElementById(`report-${field.key}`)
          section?.scrollIntoView({ block: 'start', behavior: 'instant' })
          section?.querySelector<HTMLElement>('[contenteditable="true"]')?.focus({ preventScroll: true })
        }}>{sectionLabels[field.key]}</ShellButton>)}
      </nav>

      <AutoGrowField
        value={patient.indication}
        readOnly={signed}
        icon={<ClipboardList />}
        label="Clinical Indication"
        placeholder="No indication recorded — add one here or in patient details."
        hint={!signed && report.sourceKey ? 'Changing the indication marks the draft out of date.' : undefined}
        onChange={(value) => updatePatient(study.id, { indication: value })}
      />

      {REPORT_FIELDS.map((field) => (
        <div key={field.key} className="rp-field-wrap">
          {field.key === 'findings' ? <ExcludedBanner study={study} locked={signed} /> : null}
          <RichSectionEditor
            sectionKey={field.key}
            html={report.rich?.[field.key]}
            plain={report[field.key]}
            icon={field.icon}
            emphasis={field.emphasis}
            label={sectionLabels[field.key]}
            readOnly={signed}
            placeholder={`Add ${sectionLabels[field.key].toLowerCase()}… or dictate`}
            onChange={onFieldChange(field.key)}
          />
          {field.key === 'impression' && !signed ? (
            <div className="rp-assist" aria-label="Report assists">
              <ShellButton type="button" className="btn btn-sm" onClick={() => {
                const result = impressionFromFindings(report.findings)
                if (!result.ok) { toast(result.reason, 'info'); return }
                setAssist({ kind: 'impression', text: result.text, note: `${plural(result.statements, 'abnormal statement')} taken from Findings${result.critical ? `, critical ${result.critical === 1 ? 'result' : 'results'} first` : ''}. Nothing is added that Findings does not say.${result.unreviewed ? ` ${plural(result.unreviewed, 'unreviewed AI candidate')} left out until reviewed.` : ''}` })
              }}><ListOrdered size={14} />Impression from findings</ShellButton>
              <ShellButton type="button" className="btn btn-sm btn-plain" onClick={() => {
                const sections = Object.fromEntries(REPORT_FIELDS.map((f) => [f.key, report[f.key]])) as Record<ReportFieldKey, string>
                const result = tidySections(sections)
                if (!result.changes.length && !result.refused.length) { toast('The wording is already tidy.', 'info'); return }
                setAssist({ kind: 'tidy', ...result })
              }}><SpellCheck size={14} />Tidy wording</ShellButton>
            </div>
          ) : null}
          {field.key === 'recommendations' && !signed ? (
            <GuidelineHelper suggestions={guidelineSuggestions} onInsert={(sentence) => setReport(study.id, {
              recommendations: report.recommendations.trim() ? `${report.recommendations.trimEnd()}\n${sentence}` : sentence, edited: true,
            })} />
          ) : null}
        </div>
      ))}

      <CriticalCommsForm
        comms={report.criticalComms ?? []}
        pending={uncommunicatedCritical(study, report)}
        defaultBy={accountSigner ?? report.radiologist}
        report={{ ...report, signed }}
        onChange={(criticalComms) => setReport(study.id, { criticalComms })}
      />

      <FollowUpsCard
        items={signed ? report.followUps ?? [] : syncFollowUps(report)}
        signed={signed}
        onChange={(followUps) => setReport(study.id, { followUps })}
      />

      {!signed ? (
        <section className="rp-card rp-signoff">
          <div className="rp-sec-head">
            <ShieldCheck />
            Radiologist sign-off
          </div>
          <p className="rp-signoff-hint">Review the draft and enter your name to sign. Signing locks the report and records the patient details.</p>
          <div className="rp-signoff-row">
            <input
              className="input"
              value={accountSigner ?? report.radiologist}
              aria-label="Radiologist name"
              placeholder="Radiologist name"
              readOnly={Boolean(accountSigner)}
              title={accountSigner ? 'Reports are signed by the signed-in account.' : undefined}
              onChange={(e) => setReport(study.id, { radiologist: e.target.value } as Partial<ReportDraft>)}
            />
            <ShellButton
              type="button"
              className="btn btn-primary"
              disabled={!(accountSigner ?? report.radiologist).trim() || reportJob.running}
              onClick={onSign}
            ><FileSignature aria-hidden="true" />
              Sign report
            </ShellButton>
          </div>
          {confirmRegen ? (
            <div className="rp-confirm">
              <span className="rp-confirm-text">
                Replace this report with a new draft from {plural(analyzedCount, 'analyzed image')}? The current draft
                is kept so you can undo.
              </span>
              <div className="rp-confirm-actions">
                <ShellButton type="button" className="btn btn-sm" onClick={() => setConfirmRegen(false)}>
                  Cancel
                </ShellButton>
                <ShellButton type="button" className="btn btn-destructive btn-sm" onClick={onRegenerate}><RotateCw aria-hidden="true" />
                  Regenerate
                </ShellButton>
              </div>
            </div>
          ) : (
            <ShellButton
              type="button"
              className="btn btn-plain btn-sm rp-regen"
              disabled={reportJob.running || analyzedCount === 0}
              onClick={() => setConfirmRegen(true)}
            >
              <RefreshCw size={14} /> Regenerate draft
            </ShellButton>
          )}
        </section>
      ) : null}

      <ReportHistory report={report} labels={sectionLabels} />

      <section className="rp-card rp-export">
        <h2 className="rp-export-title">Export & share</h2>
        <ShellButton type="button" className="btn rp-btn-full" onClick={() => setShareOpen(true)}><Share2 aria-hidden="true" />Share report &amp; scans</ShellButton>
        <ShellButton type="button" className="btn btn-primary btn-lg rp-btn-full" onClick={() => setPreviewOpen(true)}>
          <Printer size={16} /> Preview &amp; Print / PDF
        </ShellButton>
        <div className="rp-export-row">
          <ShellButton type="button" className="btn" onClick={onCopy}>
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? 'Copied' : 'Copy'}
          </ShellButton>
          <ShellButton type="button" className="btn" onClick={onDownloadTxt}>
            <Download size={14} /> Text
          </ShellButton>
          <ShellButton type="button" className="btn" onClick={onDownloadJson}>
            <FileJson size={14} /> JSON
          </ShellButton>
          <ShellButton type="button" className="btn" onClick={onDownloadFhir} title="FHIR R4 Bundle: Patient, DiagnosticReport and finding Observations, for hospital and RIS systems">
            <FileJson size={14} /> FHIR
          </ShellButton>
        </div>
        <div className="rp-archive">
          <ShellButton type="button" className="btn rp-btn-full" disabled={!!archiving} onClick={() => { void onArchive('study') }}>
            <FileArchive size={14} /> {archiving || 'Export study (ZIP: scans, findings, report)'}
          </ShellButton>
          {patientStudies.length > 1 && <ShellButton type="button" className="btn rp-btn-full" disabled={!!archiving} onClick={() => { void onArchive('patient') }}>
            <FileArchive size={14} /> Export all {patientStudies.length} studies for this patient
          </ShellButton>}
          <p className="rp-archive-note">For your own on-prem records: scan images, images with findings drawn on, the report as PDF and text, and study.json with patient details. Contains patient-identifiable data.</p>
        </div>
        <label className="rp-anon">
          <input type="checkbox" checked={anonymise} onChange={(e) => setAnonymise(e.target.checked)} />
          Anonymise JSON and FHIR (removes name, patient ID, referring physician and file names)
        </label>
      </section>

      <div className="rp-disclaimer">{DISCLAIMER_LINE}</div>

      <Sheet
        open={assist != null}
        onClose={() => setAssist(null)}
        title={assist?.kind === 'tidy' ? 'Tidy wording' : 'Impression from findings'}
        subtitle={assist?.kind === 'tidy' ? 'Spacing, units, capitals and full stops only. Every number, side, negation and field is checked to be unchanged.' : assist?.note}
        footer={
          <>
            <ShellButton type="button" className="btn" onClick={() => setAssist(null)}>Cancel</ShellButton>
            <ShellButton type="button" className="btn btn-primary" disabled={assist?.kind === 'tidy' && !assist.changes.length} onClick={() => {
              if (!assist || !study) return
              const patch: Partial<ReportDraft> = assist.kind === 'impression' ? { impression: assist.text } : Object.fromEntries(assist.changes.map((c) => [c.section, c.after]))
              const previous = Object.fromEntries(Object.keys(patch).map((key) => [key, report[key as ReportFieldKey]])) as Partial<ReportDraft>
              setReport(study.id, { ...patch, edited: true })
              setAssist(null)
              toast(assist.kind === 'impression' ? 'Impression replaced from findings.' : 'Wording tidied.', 'success', { label: 'Undo', run: () => setReport(study.id, { ...previous, edited: true }) })
            }}>{assist?.kind === 'impression' && report.impression.trim() ? 'Replace impression' : 'Apply'}</ShellButton>
          </>
        }
      >
        {assist?.kind === 'impression' ? (
          <div className="rp-assist-preview">
            {report.impression.trim() ? <><p className="rp-assist-label">Current</p><pre className="rp-assist-old">{report.impression}</pre></> : null}
            <p className="rp-assist-label">Proposed</p>
            <pre className="rp-assist-new">{assist.text}</pre>
          </div>
        ) : assist?.kind === 'tidy' ? (
          <div className="rp-assist-preview">
            {assist.changes.map((c) => <div key={c.section}>
              <p className="rp-assist-label">{sectionLabels[c.section]}</p>
              <pre className="rp-assist-old">{c.before}</pre>
              <pre className="rp-assist-new">{c.after}</pre>
            </div>)}
            {assist.refused.map((r) => <p key={r.section} className="rp-assist-refused"><AlertTriangle size={14} />{sectionLabels[r.section]} left as it is: {r.reason}.</p>)}
          </div>
        ) : null}
      </Sheet>

      <Sheet
        open={checklist != null}
        onClose={() => setChecklist(null)}
        title="Before you sign"
        subtitle={blockers.length ? 'Fill the required fields first. Tab or F2 in a section jumps to its fields.' : 'These items are unresolved. You can go back and fix them, or sign anyway.'}
        footer={
          <>
            <ShellButton type="button" className={blockers.length ? 'btn btn-primary' : 'btn'} onClick={() => setChecklist(null)}><ArrowLeft aria-hidden="true" />
              Go back
            </ShellButton>
            {!blockers.length && <ShellButton type="button" className="btn btn-primary" onClick={() => sign(checklist ?? [])}>
              Sign anyway
            </ShellButton>}
          </>
        }
      >
        {blockers.length > 0 && <ul className="rp-check-list rp-check-blockers" aria-label="Required before signing">
          {blockers.map((item) => <li key={item} className="rp-check-item"><AlertTriangle size={14} /><span>{item}</span></li>)}
        </ul>}
        <ul className="rp-check-list">
          {(checklist ?? []).map((item) => (
            <li key={item} className="rp-check-item">
              <AlertTriangle size={14} />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </Sheet>

      {previewOpen ? (
        <PrintReport study={study} settings={settings} onClose={() => setPreviewOpen(false)} />
      ) : null}
      <TemplatesSheet open={templatesOpen} onClose={() => setTemplatesOpen(false)} institution={settings.institution} />
      {examSheets}
      {shareOpen ? <ShareStudySheet key={study.id} study={study} institution={settings.institution} onClose={() => setShareOpen(false)} /> : null}
    </div>
  )
}
