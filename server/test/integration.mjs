// Run explicitly against a disposable test deployment; creates test users/studies.
import assert from 'node:assert/strict'
import { randomUUID, randomBytes, createHash } from 'node:crypto'
import { createRequire } from 'node:module'
const baseUrl = process.env.BASE_URL || process.env.TEST_ORIGIN || 'http://localhost:5173'
const origin = process.env.TEST_ORIGIN || baseUrl
if (!process.env.TEST_ADMIN_EMAIL || !process.env.TEST_ADMIN_PASSWORD) throw new Error('Set TEST_ADMIN_EMAIL and TEST_ADMIN_PASSWORD for a disposable deployment')
async function call(path, { method = 'GET', data, cookie, headers = {} } = {}) {
  const response = await fetch(baseUrl + path, { method, headers: { ...headers, Origin: origin, ...(data ? {'Content-Type':'application/json'} : {}), ...(cookie ? {Cookie:cookie} : {}) }, body: data ? JSON.stringify(data) : undefined })
  const type = response.headers.get('content-type') || ''
  const body = type.includes('json') ? await response.json() : await response.text()
  return { status: response.status, body, cookie: response.headers.get('set-cookie')?.split(';')[0] }
}
assert.equal((await call('/api/admin/metrics')).status,401)
assert.equal((await call('/api/auth/check')).status,401)
assert.equal((await fetch(baseUrl+'/api/login',{method:'POST',headers:{Origin:'https://untrusted.example','Content-Type':'application/json'},body:'{}'})).status,403)
assert.equal((await fetch(baseUrl+'/api/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'null'})).status,400)
assert.equal((await fetch(baseUrl+'/api/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({email:'x'.repeat(9000)})})).status,413)
const admin = await call('/api/login',{method:'POST',data:{email:process.env.TEST_ADMIN_EMAIL,password:process.env.TEST_ADMIN_PASSWORD}})
assert.equal(admin.status,200); assert.ok(admin.cookie)
const id = randomUUID(), email = `test-${id}@example.invalid`, password = `Test-${randomUUID()}`
assert.equal((await call('/api/admin/users',{method:'POST',cookie:admin.cookie,data:{email,password,role:'clinician',currentPassword:process.env.TEST_ADMIN_PASSWORD}})).status,201)
// Account creation and password resets require the administrator's own password.
assert.equal((await call('/api/admin/users',{method:'POST',cookie:admin.cookie,data:{email:`x-${email}`,password,role:'admin'}})).status,403)
const clinician = await call('/api/login',{method:'POST',data:{email,password}})
assert.equal(clinician.status,200)
const operational = await call('/api/admin/operations',{cookie:admin.cookie})
assert.equal(operational.status,200); assert.equal(operational.body.scope,'process'); assert.equal(operational.body.database.status,'ready')
assert.equal((await call('/api/admin/operations',{cookie:clinician.cookie})).status,403)
assert.equal((await call('/api/password-recovery',{method:'POST',data:{token:'bad',password}})).status,400)
assert.equal((await call(`/api/admin/users/${clinician.body.user.id}/recovery`,{method:'POST',cookie:clinician.cookie,data:{currentPassword:password}})).status,403)
assert.equal((await call(`/api/admin/users/${clinician.body.user.id}/recovery`,{method:'POST',cookie:admin.cookie,data:{currentPassword:'wrong'}})).status,403)
const recovery = await call(`/api/admin/users/${clinician.body.user.id}/recovery`,{method:'POST',cookie:admin.cookie,data:{currentPassword:process.env.TEST_ADMIN_PASSWORD}})
assert.equal(recovery.status,201); assert.match(recovery.body.token,/^[A-Za-z0-9_-]{43}$/)
const supersedingRecovery = await call(`/api/admin/users/${clinician.body.user.id}/recovery`,{method:'POST',cookie:admin.cookie,data:{currentPassword:process.env.TEST_ADMIN_PASSWORD}})
assert.equal(supersedingRecovery.status,201)
assert.equal((await call('/api/password-recovery',{method:'POST',data:{token:recovery.body.token,password}})).status,400)
// Exhausting one code must not block another user/code behind the same proxy.
for (let attempt=0;attempt<16;attempt++) {
  const response=await call('/api/password-recovery',{method:'POST',data:{token:recovery.body.token,password}})
  assert.ok([400,429].includes(response.status))
  if(attempt===15) assert.equal(response.status,429)
}
const recoveredPassword=`Recovered-${randomUUID()}`
const recoveries=await Promise.all([1,2].map(()=>call('/api/password-recovery',{method:'POST',data:{token:supersedingRecovery.body.token,password:recoveredPassword}})))
assert.deepEqual(recoveries.map(row=>row.status).sort(),[200,400])
assert.equal((await call('/api/auth/check',{cookie:clinician.cookie})).status,401)
assert.equal((await call('/api/login',{method:'POST',data:{email,password}})).status,401)
const recovered=await call('/api/login',{method:'POST',data:{email,password:recoveredPassword}})
assert.equal(recovered.status,200)
assert.equal((await call('/api/account/password',{method:'POST',cookie:recovered.cookie,data:{currentPassword:'wrong',password}})).status,403)
assert.equal((await call('/api/account/password',{method:'POST',cookie:recovered.cookie,data:{currentPassword:recoveredPassword,password:recoveredPassword}})).status,400)
assert.equal((await call('/api/account/password',{method:'POST',cookie:recovered.cookie,data:{currentPassword:recoveredPassword,password}})).status,200)
assert.equal((await call('/api/auth/check',{cookie:recovered.cookie})).status,401)
const restored=await call('/api/login',{method:'POST',data:{email,password}})
assert.equal(restored.status,200); clinician.cookie=restored.cookie
assert.equal((await call('/api/admin/metrics',{cookie:clinician.cookie})).status,403)
const metrics = await call('/api/admin/metrics',{cookie:admin.cookie})
assert.equal(metrics.status,200); assert.ok(metrics.body.users.total>=2); assert.equal(metrics.body.jobs.available,false)
assert.equal((await call('/api/admin/users?offset=NaN',{cookie:admin.cookie})).status,400)
assert.equal((await call('/api/studies?limit=Infinity',{cookie:clinician.cookie})).status,400)
assert.equal((await call('/api/studies',{method:'POST',cookie:clinician.cookie,data:{id:'bad',images:[],title:'bad'}})).status,400)
const study = {id:randomUUID(),title:'Integration fixture',createdAt:Date.now(),updatedAt:Date.now(),patient:{name:'Do not expose',patientId:'test-id',age:'',sex:'',studyDate:'',referringPhysician:'',indication:'',clinicalHistory:''},images:[],report:{technique:'',comparison:'',findings:'<script>unsafe</script>',impression:'',recommendations:'',radiologist:'',signed:false,generated:false,updatedAt:Date.now()}}
assert.equal((await call('/api/studies',{method:'POST',cookie:clinician.cookie,data:study})).status,200)
assert.equal((await call(`/api/studies/${study.id}`,{cookie:admin.cookie})).status,404)
assert.equal((await call(`/api/studies/${study.id}`,{cookie:clinician.cookie})).body.study.id,study.id)
// Optimistic concurrency: a save naming an old revision (or "new" for an existing study) is refused.
const saved = await call(`/api/studies/${study.id}`,{cookie:clinician.cookie}); assert.ok(Number.isInteger(saved.body.revision))
assert.equal((await call('/api/studies',{method:'POST',cookie:clinician.cookie,data:study,headers:{'X-Study-Revision':'new'}})).status,409)
const bumped = await call('/api/studies',{method:'POST',cookie:clinician.cookie,data:study,headers:{'X-Study-Revision':String(saved.body.revision)}})
assert.equal(bumped.status,200); assert.equal(bumped.body.revision,saved.body.revision+1)
const stale = await call('/api/studies',{method:'POST',cookie:clinician.cookie,data:study,headers:{'X-Study-Revision':String(saved.body.revision)}})
assert.equal(stale.status,409); assert.equal(stale.body.code,'stale')
assert.equal((await call('/api/studies',{method:'POST',cookie:clinician.cookie,data:study,headers:{'X-Study-Revision':'abc'}})).status,400)
// Signed versions are append-only on the server.
const sections = {technique:'',comparison:'',findings:'<script>unsafe</script>',impression:'',recommendations:''}
const signedStudy = {...study,report:{...study.report,signed:true,signedAt:Date.now(),versions:[{version:1,signedAt:Date.now(),signedBy:'Integration',sections}]}}
assert.equal((await call('/api/studies',{method:'POST',cookie:clinician.cookie,data:signedStudy,headers:{'X-Study-Revision':String(bumped.body.revision)}})).status,200)
const dropped = await call('/api/studies',{method:'POST',cookie:clinician.cookie,data:study})
assert.equal(dropped.status,409); assert.equal(dropped.body.code,'signed-history')
const listed = await call('/api/studies?limit=1&offset=0',{cookie:clinician.cookie})
assert.equal(listed.body.studies.length,1); assert.ok(!('payload' in listed.body.studies[0]))
assert.equal((await call(`/api/studies/${study.id}/shares`,{method:'POST',cookie:clinician.cookie,data:{expiresInHours:0,includeIdentity:false,includeImages:false}})).status,400)
assert.equal((await call(`/api/studies/${study.id}/shares`,{method:'POST',cookie:admin.cookie,data:{expiresInHours:1,includeIdentity:false,includeImages:false}})).status,404)
const share = await call(`/api/studies/${study.id}/shares`,{method:'POST',cookie:clinician.cookie,data:{expiresInHours:1,includeIdentity:false,includeImages:false}})
assert.equal(share.status,201)
// Links carry the token in the fragment; the viewer POSTs it so it never appears in a request path or log.
const shareUrl = new URL(share.body.share.url)
assert.equal(shareUrl.pathname,'/shared'); assert.match(shareUrl.hash,/^#[A-Za-z0-9_-]{43}$/)
const readShare = url => call('/api/shared',{method:'POST',data:{token:new URL(url).hash.slice(1)}})
const readable = await readShare(share.body.share.url)
assert.equal(readable.status,200); assert.ok(!readable.body.html.includes('Do not expose')); assert.ok(readable.body.html.includes('&lt;script&gt;'))
assert.equal((await call(`/api/shared/${shareUrl.hash.slice(1)}`)).status,200)
assert.equal((await call(`/api/shares/${share.body.share.id}`,{method:'DELETE',cookie:admin.cookie})).status,404)
// Share opens are counted for the owner and recorded in the audit log without an actor.
const shareList = await call(`/api/studies/${study.id}/shares`,{cookie:clinician.cookie})
assert.equal(shareList.body.shares.find(item=>item.id===share.body.share.id).openCount,2)
const opened = await call('/api/admin/audit?type=share.opened&days=1',{cookie:admin.cookie})
assert.equal(opened.status,200); assert.ok(opened.body.events.some(event=>event.subjectId===share.body.share.id && event.actorEmail===null))
assert.ok(opened.body.types.includes('share.opened'))
assert.equal((await call('/api/admin/audit',{cookie:clinician.cookie})).status,403)
assert.equal((await call('/api/admin/audit?type=DROP%20TABLE',{cookie:admin.cookie})).status,400)
assert.equal((await call('/api/admin/audit?days=9999',{cookie:admin.cookie})).status,400)
const auditCsv = await call('/api/admin/audit.csv?days=1',{cookie:admin.cookie})
assert.equal(auditCsv.status,200); assert.match(auditCsv.body,/^time_utc,event,actor_email,actor_id,subject_id\r\n/); assert.ok(auditCsv.body.includes('share.opened'))
const reviewed = {id:randomUUID(),title:'Review fixture',createdAt:Date.now(),updatedAt:Date.now(),patient:{name:'Reviewer Fixture Name',patientId:'review-id',age:'',sex:'',studyDate:'',referringPhysician:'',indication:'',clinicalHistory:''},images:[{id:'img-review',name:'case.png',mime:'image/png',dataUrl:'data:image/png;base64,AAAA',width:1,height:1,addedAt:Date.now(),status:'done',sourceModality:'CT',analysis:{modality:'CT',bodyPart:'Chest',view:'Axial',imageQuality:'Adequate',impression:'Nodule.',urgency:'routine',rawText:'raw model text',model:'skanda-v1',findings:[{id:'f1',title:'Nodule',description:'RUL nodule',severity:'moderate',location:'RUL',confidence:0.7,category:'Lungs',review:'accepted'},{id:'f2',title:'Effusion',description:'Small',severity:'minor',location:'Left',confidence:0.4,category:'Pleura',review:'dismissed'}],pertinentNegatives:[],recommendations:[],differential:[],durationMs:1,createdAt:Date.now()}}]}
assert.equal((await call('/api/studies',{method:'POST',cookie:clinician.cookie,data:reviewed})).status,200)
const reviews = await call('/api/admin/reviews',{cookie:admin.cookie})
assert.equal(reviews.status,200); assert.equal(typeof reviews.body.totals.total,'number'); assert.ok(Array.isArray(reviews.body.byModality))
assert.equal((await call('/api/admin/reviews',{cookie:clinician.cookie})).status,403)
const reviewExport = await call('/api/admin/reviews/export?limit=100',{cookie:admin.cookie})
assert.equal(reviewExport.status,200); assert.ok(Array.isArray(reviewExport.body.records))
assert.ok(!JSON.stringify(reviewExport.body).includes(study.id))
assert.ok(reviews.body.byModel.some(model=>model.name==='skanda-v1' && model.accepted>=1 && model.dismissed>=1))
const exportJson = JSON.stringify(reviewExport.body)
assert.ok(reviewExport.body.records.some(record=>record.model==='skanda-v1' && record.modality==='CT' && record.findings.some(item=>item.review==='dismissed')))
for (const secret of [reviewed.id,'Reviewer Fixture Name','review-id','raw model text','AAAA']) assert.ok(!exportJson.includes(secret), secret)
assert.equal((await call(`/api/studies/${reviewed.id}`,{method:'DELETE',cookie:clinician.cookie})).status,200)
assert.equal((await call(`/api/shares/${share.body.share.id}`,{method:'DELETE',cookie:clinician.cookie})).status,200)
assert.equal((await readShare(share.body.share.url)).status,404)
assert.equal((await call(`/api/shared/${shareUrl.hash.slice(1)}`)).status,404)
// Passcode links: the code is returned once, never listed, required to open, and rate-limited per link.
assert.equal((await call(`/api/studies/${study.id}/shares`,{method:'POST',cookie:clinician.cookie,data:{expiresInHours:1,includeIdentity:false,includeImages:false,passcode:'yes'}})).status,400)
const locked = await call(`/api/studies/${study.id}/shares`,{method:'POST',cookie:clinician.cookie,data:{expiresInHours:1,includeIdentity:false,includeImages:false,passcode:true}})
assert.equal(locked.status,201); assert.match(locked.body.share.passcode,/^\d{6}$/)
const lockedToken = new URL(locked.body.share.url).hash.slice(1)
const needCode = await call('/api/shared',{method:'POST',data:{token:lockedToken}})
assert.equal(needCode.status,401); assert.equal(needCode.body.passcode,true); assert.equal(needCode.body.html,undefined)
const wrongCode = String((Number(locked.body.share.passcode) + 1) % 1000000).padStart(6,'0')
assert.equal((await call('/api/shared',{method:'POST',data:{token:lockedToken,passcode:wrongCode}})).status,401)
assert.equal((await call('/api/shared',{method:'POST',data:{token:lockedToken,passcode:'12ab'}})).status,401)
const rightCode = await call('/api/shared',{method:'POST',data:{token:lockedToken,passcode:locked.body.share.passcode}})
assert.equal(rightCode.status,200); assert.equal(typeof rightCode.body.html,'string')
assert.equal((await call(`/api/shared/${lockedToken}`)).status,404) // the legacy path cannot skip the code
const lockedList = (await call(`/api/studies/${study.id}/shares`,{cookie:clinician.cookie})).body.shares.find(item=>item.id===locked.body.share.id)
assert.equal(lockedList.passcode,true); assert.equal(JSON.stringify(lockedList).includes(locked.body.share.passcode),false)
for (let attempt = 0; attempt < 8; attempt++) await call('/api/shared',{method:'POST',data:{token:lockedToken,passcode:wrongCode}})
assert.equal((await call('/api/shared',{method:'POST',data:{token:lockedToken,passcode:locked.body.share.passcode}})).status,429)
// A recipient copies a share with scans into their own account; shares without scans and signed-out callers cannot.
const scanStudy = {...study,id:randomUUID(),report:undefined,images:[{id:'img-1',name:'scan.png',mime:'image/png',dataUrl:'data:image/png;base64,iVBORw0KGgo=',status:'done',width:1,height:1,addedAt:Date.now()}]}
assert.equal((await call('/api/studies',{method:'POST',cookie:clinician.cookie,data:scanStudy})).status,200)
const withScans = await call(`/api/studies/${scanStudy.id}/shares`,{method:'POST',cookie:clinician.cookie,data:{expiresInHours:1,includeIdentity:false,includeImages:true}})
const scansToken = new URL(withScans.body.share.url).hash.slice(1)
assert.equal((await call('/api/shared',{method:'POST',data:{token:scansToken}})).body.copyable,true)
assert.equal((await call('/api/shared/import',{method:'POST',data:{token:scansToken}})).status,401)
const imported = await call('/api/shared/import',{method:'POST',cookie:admin.cookie,data:{token:scansToken}})
assert.equal(imported.status,201)
const copied = await call(`/api/studies/${imported.body.id}`,{cookie:admin.cookie})
assert.equal(copied.body.study.images.length,1); assert.equal(copied.body.study.patient.name,''); assert.equal(copied.body.study.report,undefined)
const noScans = await call(`/api/studies/${study.id}/shares`,{method:'POST',cookie:clinician.cookie,data:{expiresInHours:1,includeIdentity:false,includeImages:false}})
assert.equal((await call('/api/shared/import',{method:'POST',cookie:admin.cookie,data:{token:new URL(noScans.body.share.url).hash.slice(1)}})).status,409)
if (process.env.DATABASE_URL) {
  const pg = createRequire(`${process.cwd()}/package.json`)('pg'); const db = new pg.Pool({connectionString:process.env.DATABASE_URL})
  const unknownCode = randomBytes(32).toString('base64url')
  assert.equal((await call('/api/password-recovery',{method:'POST',data:{token:unknownCode,password}})).status,400)
  const unknownBucket = createHash('sha256').update(`recovery-token:${unknownCode}`).digest('hex')
  assert.equal((await db.query('SELECT count(*)::int AS total FROM login_attempts WHERE key_hash=$1',[unknownBucket])).rows[0].total,0)
  const expiringRecovery = await call(`/api/admin/users/${clinician.body.user.id}/recovery`,{method:'POST',cookie:admin.cookie,data:{currentPassword:process.env.TEST_ADMIN_PASSWORD}})
  assert.equal(expiringRecovery.status,201)
  await db.query("UPDATE password_recovery_tokens SET expires_at=now()-interval '1 second' WHERE user_id=$1 AND consumed_at IS NULL",[clinician.body.user.id])
  assert.equal((await call('/api/password-recovery',{method:'POST',data:{token:expiringRecovery.body.token,password}})).status,400)
  const expiring = await call(`/api/studies/${study.id}/shares`,{method:'POST',cookie:clinician.cookie,data:{expiresInHours:1,includeIdentity:false,includeImages:false}})
  assert.equal(expiring.status,201)
  await db.query("UPDATE share_grants SET expires_at=now()-interval '1 second' WHERE id=$1",[expiring.body.share.id])
  assert.equal((await readShare(expiring.body.share.url)).status,404)
  // Idle sessions end even before their absolute expiry.
  const idle = await call('/api/login',{method:'POST',data:{email:process.env.TEST_ADMIN_EMAIL,password:process.env.TEST_ADMIN_PASSWORD}})
  assert.equal((await call('/api/auth/check',{cookie:idle.cookie})).status,200)
  await db.query("UPDATE sessions SET last_used_at=now()-interval '2 hours' WHERE token_hash=$1",[createHash('sha256').update(idle.cookie.split('=')[1]).digest('hex')])
  assert.equal((await call('/api/auth/check',{cookie:idle.cookie})).status,401)
  await db.end()
}
assert.equal((await call(`/api/studies/${study.id}`,{method:'DELETE',cookie:clinician.cookie})).status,200)
assert.equal((await call('/api/logout',{method:'POST',cookie:clinician.cookie})).status,200)
assert.equal((await call('/api/auth/check',{cookie:clinician.cookie})).status,401)
const signedAgain = await call('/api/login',{method:'POST',data:{email,password}})
const userId = signedAgain.body.user.id
const disabledRecovery = await call(`/api/admin/users/${userId}/recovery`,{method:'POST',cookie:admin.cookie,data:{currentPassword:process.env.TEST_ADMIN_PASSWORD}})
assert.equal(disabledRecovery.status,201)
assert.equal((await call(`/api/admin/users/${userId}`,{method:'PATCH',cookie:admin.cookie,data:{disabled:true}})).status,200)
assert.equal((await call('/api/password-recovery',{method:'POST',data:{token:disabledRecovery.body.token,password}})).status,400)
assert.equal((await call('/api/auth/check',{cookie:signedAgain.cookie})).status,401)
assert.equal((await call('/api/login',{method:'POST',data:{email,password}})).status,401)
const nextPassword = `Reset-${randomUUID()}`
assert.equal((await call(`/api/admin/users/${userId}`,{method:'PATCH',cookie:admin.cookie,data:{disabled:false,password:nextPassword,currentPassword:process.env.TEST_ADMIN_PASSWORD}})).status,200)
assert.equal((await call('/api/login',{method:'POST',data:{email,password}})).status,401)
assert.equal((await call('/api/login',{method:'POST',data:{email,password:nextPassword}})).status,200)
const [racingLogin,racingReset] = await Promise.all([
  call('/api/login',{method:'POST',data:{email,password:nextPassword}}),
  call(`/api/admin/users/${userId}`,{method:'PATCH',cookie:admin.cookie,data:{password:`Final-${randomUUID()}`,currentPassword:process.env.TEST_ADMIN_PASSWORD}}),
])
assert.equal(racingReset.status,200); assert.ok([200,401].includes(racingLogin.status))
if(racingLogin.cookie) assert.equal((await call('/api/auth/check',{cookie:racingLogin.cookie})).status,401)
const limitedEmail=`rate-${randomUUID()}@example.invalid`
for(let attempt=0;attempt<16;attempt++) {
  const blocked=await call('/api/login',{method:'POST',data:{email:limitedEmail,password:'Invalid test password'}})
  assert.equal(blocked.status,attempt<15?401:429)
}
console.log('Integration passed: login, RBAC, recovery single-use/concurrency, password-change revocation, operations, owner isolation, inert sharing, revocation, deletion and logout.')
