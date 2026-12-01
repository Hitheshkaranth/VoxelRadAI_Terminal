import assert from 'node:assert/strict'
import { fhirStatus, studyToFhir } from '../src/lib/fhirExport.ts'
import type { Finding, ReportDraft, Study } from '../src/types.ts'

const finding = (id: string, patch: Partial<Finding>): Finding => ({ id, title: `Finding ${id}`, description: '', severity: 'moderate', confidence: 0.9, location: 'Right lower zone', ...patch })
const report: ReportDraft = { technique: 'PA chest', comparison: 'None', findings: 'Consolidation in the right lower zone.', impression: 'Right lower zone consolidation.', recommendations: '', radiologist: 'Dr. Ray', signed: false, generated: true, updatedAt: Date.UTC(2026, 9, 1) }
const study = (r: ReportDraft): Study => ({
  id: 'study/1', title: 'Jane Doe chest', createdAt: 0, updatedAt: 0, report: r,
  patient: { name: 'Jane Doe', patientId: 'MRN-1234', age: '54', sex: 'Female', studyDate: '2026-10-01', referringPhysician: '', indication: 'Cough', clinicalHistory: '' },
  images: [{ id: 'img-1', name: 'doe_jane.png', mime: 'image/png', dataUrl: '', width: 1, height: 1, addedAt: 0, status: 'done', analysis: {
    modality: 'Radiograph (X-ray)', bodyPart: 'Chest', view: 'PA', imageQuality: 'Adequate', pertinentNegatives: [], impression: '', recommendations: [], differential: [], urgency: 'routine', rawText: '', model: 'skanda-v1', durationMs: 1, createdAt: 0,
    findings: [finding('a', { title: 'Right lower lobe consolidation', review: 'accepted' }), finding('b', { title: 'Dismissed thing', review: 'dismissed' }), finding('c', { title: 'No pneumothorax', severity: 'normal' })],
  } }],
} as unknown as Study)

const draft = studyToFhir(study(report), { institution: 'Example Imaging', now: Date.UTC(2026, 11, 1) })
const kinds = draft.entry.map((e) => e.resource.resourceType)
assert.deepEqual(kinds, ['Patient', 'DiagnosticReport', 'Observation'])
const [pat, dr, obs] = draft.entry.map((e) => e.resource) as Record<string, any>[]
assert.equal(dr.status, 'preliminary')
assert.equal(dr.conclusion, 'Right lower zone consolidation.')
assert.equal(dr.subject.reference, draft.entry[0].fullUrl)
assert.deepEqual(dr.result, [{ reference: draft.entry[2].fullUrl }])
assert.equal(dr.category[0].coding[0].code, 'RAD')
assert.equal(dr.code.coding[0].code, '18748-4')
assert.equal(pat.gender, 'female')
assert.equal(pat.identifier[0].value, 'MRN-1234')
assert.equal(obs.code.text, 'Right lower lobe consolidation')
assert.ok(/accepted by the reader/.test(obs.note[0].text))
// ids are valid FHIR ids (the study id had a slash)
for (const e of draft.entry) assert.match(e.resource.id, /^[A-Za-z0-9.-]{1,64}$/)
// presentedForm is UTF-8 base64 of the plain-text report
const text = Buffer.from(dr.presentedForm[0].data, 'base64').toString('utf8')
assert.ok(text.includes('Right lower zone consolidation.'))

// Status follows sign-off, corrections and addenda
const signed = { ...report, signed: true, signedAt: Date.UTC(2026, 9, 2), versions: [{}] } as unknown as ReportDraft
assert.equal(fhirStatus(study(signed)), 'final')
assert.equal(fhirStatus(study({ ...signed, versions: [{}, {}] } as unknown as ReportDraft)), 'amended')
assert.equal(fhirStatus(study({ ...signed, addenda: [{}] } as unknown as ReportDraft)), 'appended')
const final = studyToFhir(study(signed)).entry[1].resource as Record<string, any>
assert.equal(final.issued, '2026-10-02T00:00:00.000Z')
assert.deepEqual(final.resultsInterpreter, [{ display: 'Dr. Ray' }])

// Anonymised: no name, identifier, interpreter or patient header text
const anon = studyToFhir(study(signed), { anonymise: true, institution: 'Example Imaging' })
const anonText = JSON.stringify(anon)
assert.ok(!/Jane|MRN-1234|Dr\. Ray|Example Imaging|doe_jane/.test(anonText))
const anonForm = Buffer.from((anon.entry[1].resource as any).presentedForm[0].data, 'base64').toString('utf8')
assert.ok(anonForm.startsWith('TECHNIQUE\nPA chest') && !/Jane|MRN/.test(anonForm))

console.log('FHIR export: bundle, references, status, presentedForm and anonymisation passed')
