import test from 'node:test'
import assert from 'node:assert/strict'
import { sharedDocument } from '../src/share.mjs'
test('shared snapshots omit identity by default, escape prose and reject remote/script images', () => {
  const study = { patient: { name: 'Secret', patientId: 'ID-secret' }, report: { findings: '<script>danger</script>' }, images: [{dataUrl:'https://tracker.example/patient'},{dataUrl:'data:image/svg+xml;base64,AAAA'},{dataUrl:'data:image/png;base64,AAAA'}] }
  const plain = sharedDocument(study)
  assert.ok(!plain.includes('Secret')); assert.ok(!plain.includes('<script>')); assert.ok(plain.includes('&lt;script&gt;'))
  assert.ok(!plain.includes('<img'))
  const included = sharedDocument(study,{includeIdentity:true,includeImages:true})
  assert.ok(included.includes('Secret')); assert.ok(included.includes('data:image/png'))
  assert.ok(!included.includes('tracker.example')); assert.ok(!included.includes('image/svg'))
})
test('signed report sharing uses frozen patient snapshot and explicit disclosure choice',()=>{
  const study={patient:{name:'Live patient'},report:{signed:true,patientSnapshot:{name:'Signed patient',patientId:'frozen-id'}}}
  const disclosed=sharedDocument(study,{includeIdentity:true})
  assert.ok(disclosed.includes('Signed patient'));assert.ok(!disclosed.includes('Live patient'))
  assert.ok(!sharedDocument(study).includes('Signed patient'));assert.ok(!sharedDocument(study).includes('frozen-id'))
})
test('shared snapshots append addenda on the current signed version under their own heading',()=>{
  const addenda=[{id:'a',text:'Old <b>note</b>',createdAt:0,by:'Dr A',signedAt:0,version:1},{id:'b',text:'Rib fracture.',createdAt:Date.UTC(2026,0,2,3,4),by:'Dr B',signedAt:Date.UTC(2026,0,2,3,4),version:2}]
  const html=sharedDocument({report:{signed:true,findings:'Signed text',versions:[{version:1},{version:2}],addenda}})
  assert.ok(html.includes('ADDENDUM — 2026-01-02 03:04 UTC — Dr B'));assert.ok(html.includes('Rib fracture.'))
  assert.ok(!html.includes('Old'));assert.ok(html.indexOf('Signed text')<html.indexOf('ADDENDUM'))
  assert.ok(!sharedDocument({report:{signed:false,addenda}}).includes('ADDENDUM'))
})

test('a recipient copy carries the scans and AI findings, never the report, identity or registry link, and validates', async () => {
  const { sharedStudy, recipientCopy } = await import('../src/share.mjs')
  const { validStudy } = await import('../src/studyValidation.mjs')
  const now = Date.now()
  const finding = { id: 'f1', title: 'Pleural effusion', description: 'Dependent opacity', severity: 'significant', location: 'left base', confidence: 0.8 }
  const analysis = { modality: 'X-ray', bodyPart: 'Chest', view: 'PA', imageQuality: 'adequate', impression: 'Effusion', urgency: 'routine', rawText: '{}', model: 'skanda-v1', findings: [finding], pertinentNegatives: [], recommendations: [], differential: [], durationMs: 1000, createdAt: now }
  const image = (id, status) => ({ id, name: `${id}.png`, mime: 'image/png', dataUrl: 'data:image/png;base64,AAAA', status, width: 10, height: 10, addedAt: now, analysis })
  const study = { id: '11111111-1111-4111-8111-111111111111', title: 'Chest', createdAt: now, updatedAt: now,
    patient: { name: 'Secret', patientId: 'ID-1', age: '60', sex: 'Male', studyDate: '2026-12-01', referringPhysician: 'Dr X', indication: 'Cough', clinicalHistory: '', registryId: '22222222-2222-4222-8222-222222222222' },
    images: [image('a', 'done'), image('b', 'analyzing'), { ...image('c', 'done'), dataUrl: 'https://remote.example/x.png' }],
    report: { technique: '', comparison: '', findings: 'Sender report', impression: 'Sender impression', recommendations: '', radiologist: 'Dr Sender', signed: true, generated: false, updatedAt: now } }
  assert.equal(sharedStudy(study, { includeImages: false }), null)
  const snap = sharedStudy(study, { includeImages: true })
  assert.equal(snap.report, undefined)
  assert.equal(snap.patient.name, ''); assert.equal(snap.patient.patientId, ''); assert.equal(snap.patient.referringPhysician, '')
  assert.equal(snap.patient.registryId, undefined); assert.equal(snap.patient.indication, 'Cough')
  assert.deepEqual(snap.images.map(i => [i.id, i.status]), [['a', 'done'], ['b', 'idle']])
  assert.equal(snap.images[0].analysis.findings[0].title, 'Pleural effusion')
  assert.equal(sharedStudy(study, { includeImages: true, includeIdentity: true }).patient.name, 'Secret')
  const copy = recipientCopy(JSON.parse(JSON.stringify(snap)), '33333333-3333-4333-8333-333333333333', now + 5)
  assert.equal(copy.id, '33333333-3333-4333-8333-333333333333'); assert.equal(copy.title, 'Shared · Chest'); assert.equal(copy.createdAt, now + 5)
  assert.ok(validStudy(copy))
  assert.ok(!JSON.stringify(copy).includes('Sender'))
})
