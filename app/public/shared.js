// Share links carry their token in the URL fragment (#…), which browsers never send to the server,
// so it cannot appear in request logs. The token goes to the API in a POST body instead.
const status = document.getElementById('status')
const frame = document.getElementById('report')
const token = location.hash.slice(1)
const fail = (message) => { status.textContent = message; frame.hidden = true }
if (!/^[A-Za-z0-9_-]{43}$/.test(token)) fail('This share link is incomplete. Copy the full link, including everything after “#”.')
else open()

// A passcode link answers 401 with passcode: true; the code then goes in the same POST body as the token.
const form = document.getElementById('code')
const input = document.getElementById('code-input')
const codeError = document.getElementById('code-error')
function askForCode(message) {
  status.hidden = true
  form.hidden = false
  codeError.textContent = message || ''
  input.value = ''
  input.focus()
}
form.addEventListener('submit', (event) => {
  event.preventDefault()
  if (!/^\d{6}$/.test(input.value)) { codeError.textContent = 'The passcode is 6 digits.'; return }
  form.querySelector('button').disabled = true
  open(input.value).finally(() => { form.querySelector('button').disabled = false })
})

let unlocked
function open(passcode) {
  return fetch('/api/shared', { method: 'POST', credentials: 'omit', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(passcode ? { token, passcode } : { token }) })
    .then(async (response) => {
      const data = (response.headers.get('content-type') || '').includes('json') ? await response.json().catch(() => ({})) : {}
      if (data.passcode === true && (response.status === 401 || response.status === 429)) return askForCode(passcode || response.status === 429 ? data.error : '')
      if (!response.ok || typeof data.html !== 'string') throw new Error(typeof data.error === 'string' ? data.error : 'This share link is unavailable or expired.')
      // The snapshot renders in a fully sandboxed frame: no scripts, no same-origin access, its own strict CSP.
      form.hidden = true
      unlocked = passcode
      document.getElementById('bar').hidden = data.copyable !== true
      frame.srcdoc = data.html
      frame.hidden = false
      status.hidden = true
    })
    .catch((error) => { form.hidden = true; status.hidden = false; fail(error instanceof Error ? error.message : 'This share link is unavailable or expired.') })
}
// Pasting a different link into the same tab only changes the fragment; reload so it is read.
addEventListener('hashchange', () => location.reload())

// Copy the shared scans into the recipient's own account as a new study, then open it in their workspace.
// Needs the recipient to be signed in; the passcode already entered goes along with the token.
const copyButton = document.getElementById('copy')
const note = document.getElementById('copy-note')
copyButton.addEventListener('click', () => {
  copyButton.disabled = true
  note.textContent = 'Copying the scans into your workspace…'
  fetch('/api/shared/import', { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(unlocked ? { token, passcode: unlocked } : { token }) })
    .then(async (response) => {
      const data = (response.headers.get('content-type') || '').includes('json') ? await response.json().catch(() => ({})) : {}
      if (response.status === 201 && typeof data.id === 'string') { note.textContent = 'Copied. Opening your workspace…'; location.assign('/workspace?open=' + encodeURIComponent(data.id)); return }
      if (response.status === 401 && data.passcode !== true) {
        note.innerHTML = ''
        note.append('Sign in to RadGenis first, then come back to this tab and press the button again. ')
        const a = document.createElement('a'); a.href = '/workspace'; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Sign in (opens a new tab)'
        note.append(a)
        return
      }
      note.textContent = typeof data.error === 'string' ? data.error : 'The scans could not be copied. Try again.'
    })
    .catch(() => { note.textContent = 'The scans could not be copied. Check your connection and try again.' })
    .finally(() => { copyButton.disabled = false })
})
