// FHIR R4 export of one study's report, for hospital and RIS integration: a collection Bundle with the Patient, a
// DiagnosticReport (status from the sign-off state, impression as conclusion, the full report text as presentedForm)
// and one Observation per AI finding the report draws on. Imported by scripts/test-fhir-export.ts: runtime imports
// need .ts extensions.
import type { PatientInfo, Study } from '../types'
import { DISCLAIMER, reportPatient, reportToPlainText, splitFindings } from './reportExport.ts'

const LOINC = 'http://loinc.org'
const V2_0074 = 'http://terminology.hl7.org/CodeSystem/v2-0074'
const ISO = (ms: number) => new Date(ms).toISOString()

type Resource = Record<string, unknown> & { resourceType: string; id: string }
export interface FhirBundle { resourceType: 'Bundle'; type: 'collection'; timestamp: string; entry: { fullUrl: string; resource: Resource }[] }

/** Base64 of UTF-8 text, in the browser and in Node. */
function base64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary)
}

const GENDER: Record<PatientInfo['sex'], string> = { Male: 'male', Female: 'female', Other: 'other', '': 'unknown' }

/** DiagnosticReport.status: final once signed, amended after a correction, appended when addenda follow it. */
export function fhirStatus(study: Study): 'preliminary' | 'final' | 'amended' | 'appended' {
  const r = study.report
  if (!r?.signed) return 'preliminary'
  if ((r.addenda ?? []).length) return 'appended'
  return (r.versions ?? []).length > 1 ? 'amended' : 'final'
}

/** The report sections without the patient header, for an anonymised export. */
function sectionsText(study: Study): string {
  const r = study.report
  if (!r) return DISCLAIMER
  const parts: [string, string][] = [['TECHNIQUE', r.technique], ['COMPARISON', r.comparison], ['FINDINGS', r.findings], ['IMPRESSION', r.impression], ['RECOMMENDATIONS', r.recommendations]]
  return [...parts.filter(([, t]) => t.trim()).map(([h, t]) => `${h}\n${t.trim()}`), DISCLAIMER].join('\n\n')
}

export function studyToFhir(study: Study, opts: { institution?: string; anonymise?: boolean; now?: number } = {}): FhirBundle {
  const r = study.report
  const p = reportPatient(study)
  const anonymise = !!opts.anonymise
  // FHIR ids allow [A-Za-z0-9-.] up to 64 characters; fullUrls are absolute URIs in RadGenis' own namespace.
  const safe = (id: string) => id.replace(/[^A-Za-z0-9.-]/g, '-').slice(0, 64)
  const urn = (id: string) => `urn:radgenis:${id}`
  const pid = safe(`patient-${study.id}`), rid = safe(`report-${study.id}`)

  const patient: Resource = {
    resourceType: 'Patient', id: pid,
    ...(anonymise ? {} : {
      ...(p.patientId ? { identifier: [{ system: 'urn:radgenis:patient-id', value: p.patientId }] } : {}),
      ...(p.name ? { name: [{ text: p.name }] } : {}),
    }),
    gender: GENDER[p.sex] ?? 'unknown',
  }

  const observations: Resource[] = splitFindings(study).included.map(({ ref, finding }) => ({
    resourceType: 'Observation', id: safe(`finding-${ref.replace('.', '-')}-${study.id}`),
    status: r?.signed ? 'final' : 'preliminary',
    category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/observation-category', code: 'imaging', display: 'Imaging' }] }],
    code: { text: finding.title },
    subject: { reference: urn(pid) },
    ...(finding.location ? { bodySite: { text: finding.location } } : {}),
    ...(finding.description ? { valueString: finding.description } : {}),
    interpretation: [{ text: finding.severity }],
    note: [{ text: `AI candidate finding ${ref}${finding.review === 'accepted' ? ', accepted by the reader' : ''}. Decision support only; the signed report text is authoritative.` }],
  }))

  const report: Resource = {
    resourceType: 'DiagnosticReport', id: rid,
    status: fhirStatus(study),
    category: [{ coding: [{ system: V2_0074, code: 'RAD', display: 'Radiology' }] }],
    code: { coding: [{ system: LOINC, code: '18748-4', display: 'Diagnostic imaging study' }], text: anonymise ? 'Imaging study' : study.title },
    subject: { reference: urn(pid) },
    ...(p.studyDate ? { effectiveDateTime: p.studyDate } : {}),
    ...(r?.signedAt ? { issued: ISO(r.signedAt) } : {}),
    ...(r?.signed && r.radiologist && !anonymise ? { resultsInterpreter: [{ display: r.radiologist }] } : {}),
    ...(opts.institution && !anonymise ? { performer: [{ display: opts.institution }] } : {}),
    ...(observations.length ? { result: observations.map((o) => ({ reference: urn(o.id) })) } : {}),
    ...(r?.impression.trim() ? { conclusion: r.impression.trim() } : {}),
    presentedForm: [{ contentType: 'text/plain; charset=utf-8', language: 'en', data: base64(anonymise ? sectionsText(study) : reportToPlainText(study, { institution: opts.institution ?? '' })), title: 'Radiology report' }],
  }

  return {
    resourceType: 'Bundle', type: 'collection', timestamp: ISO(opts.now ?? Date.now()),
    entry: [patient, report, ...observations].map((resource) => ({ fullUrl: urn(resource.id), resource })),
  }
}
