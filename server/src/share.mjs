const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const when = t => { const d = new Date(t); return Number.isNaN(d.getTime()) ? 'undated' : `${d.toISOString().replace('T', ' ').slice(0, 16)} UTC` }
export function sharedDocument(study, { includeIdentity = false, includeImages = false } = {}) {
  const report = study.report || {}
  const patient = report.signed && report.patientSnapshot ? report.patientSnapshot : study.patient || {}
  const fields = ['technique','comparison','findings','impression','recommendations']
  const identity = includeIdentity ? `<p>Patient: ${escape(patient.name)}<br>Patient ID: ${escape(patient.patientId)}<br>Referring physician: ${escape(patient.referringPhysician)}</p>` : '<p>Patient identity fields omitted. Free text and scan pixels may still identify the patient.</p>'
  // Addenda on the current signed version follow the signed text, each under its own heading.
  const latest = Array.isArray(report.versions) && report.versions.length ? report.versions[report.versions.length - 1].version : 1
  const addenda = report.signed && Array.isArray(report.addenda) ? report.addenda.filter(a => (a.version ?? latest) === latest).map(a => `<h2>ADDENDUM — ${when(a.signedAt ?? a.createdAt)} — ${escape(a.by || '—')}</h2><p>${escape(a.text)}</p>`).join('') : ''
  const images = includeImages && Array.isArray(study.images) ? study.images.map((image, index) => typeof image.dataUrl === 'string' && /^data:image\/(png|jpeg|webp|gif|bmp);base64,[A-Za-z0-9+/\r\n]*={0,2}$/.test(image.dataUrl) ? `<figure><img src="${escape(image.dataUrl)}" alt="Scan display copy ${index + 1}"><figcaption>Scan ${index + 1} — display copy, not original DICOM or full volume.</figcaption></figure>` : '').join('') : ''
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>RadGenis shared report</title><style>body{font:16px/1.6 system-ui;background:#f3f4f5;color:#20252a;padding:24px;margin:0}main{max-width:850px;margin:auto;background:white;padding:clamp(18px,4vw,48px)}h1{font-size:24px}h2{font-size:18px}p{white-space:pre-wrap;overflow-wrap:anywhere}img{max-width:100%;height:auto}figure{margin:24px 0}aside,figcaption{font-size:14px;color:#4c555d}</style></head><body><main><h1>Radiology report</h1><aside>Shared snapshot · ${report.signed ? 'Locally signed report (identity not independently verified)' : 'Unsigned preliminary draft'}. AI-assisted decision support; qualified review required. This copy does not update. Access may expire; downloaded or captured copies cannot be revoked.</aside>${identity}${fields.map(field => `<h2>${field[0].toUpperCase() + field.slice(1)}</h2><p>${escape(report[field] || 'Not supplied')}</p>`).join('')}${addenda}${images}</main></body></html>`
}

/** What a recipient may copy into their own workspace: the shared scans (display copies) with their AI analysis, never
 *  the sender's report, and patient identity only when the sender chose to include it. Null without scans to copy. */
export function sharedStudy(study, { includeIdentity = false, includeImages = false } = {}) {
  if (!includeImages || !Array.isArray(study.images)) return null
  const images = study.images.filter(image => typeof image?.dataUrl === 'string' && /^data:image\/(png|jpeg|webp|gif|bmp);base64,/.test(image.dataUrl))
  if (!images.length) return null
  const { report: _report, ...rest } = study
  // registryId points into the sender's own patient registry; it never travels.
  const { registryId: _registry, ...patient } = study.patient || {}
  const copy = images.map(image => image.status === 'analyzing' ? { ...image, status: 'idle' } : image)
  return { ...rest, patient: includeIdentity ? patient : { ...patient, name: '', patientId: '', referringPhysician: '' }, images: copy }
}

/** The recipient's own study from a shared copy: a new id, fresh timestamps and a title that says where it came from. */
export function recipientCopy(snapshot, id, now) {
  const { serverRevision: _r, ...rest } = snapshot
  const title = `Shared · ${String(snapshot.title || 'Study')}`.slice(0, 120)
  return { ...rest, id, title, createdAt: now, updatedAt: now }
}
