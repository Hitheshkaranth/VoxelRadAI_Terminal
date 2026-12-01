import { ChevronLeft, KeyRound, RotateCw, UserPlus } from 'lucide-react'
import { ShellButton } from './ShellButton'
import { AdminRecovery } from './AccountSecurity'
import { useEffect, useState, type FormEvent } from 'react'
import { useSession } from '../../lib/session'

interface AdminUser { id: string; email: string; role: 'admin' | 'clinician'; createdAt: string; lastSeenAt: string | null; disabled?: boolean; approval?: 'pending' | 'approved'; signupSource?: 'admin' | 'password' | 'google'; emailVerified?: boolean; fullName?: string; organization?: string; jobRole?: string }
const PAGE_SIZE = 25
export function AdminUsers() {
  const currentUser = useSession((state) => state.user)
  const [users, setUsers] = useState<AdminUser[]>([])
  const [total, setTotal] = useState(0)
  const [offset, setOffset] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<'admin' | 'clinician'>('clinician')
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [manage, setManage] = useState<AdminUser | null>(null)
  const [resetPassword, setResetPassword] = useState('')
  const [adminPassword, setAdminPassword] = useState('')
  const [manageError, setManageError] = useState('')
  const [approving, setApproving] = useState('')
  const approve = async (user: AdminUser) => {
    if (approving) return
    setApproving(user.id); setError('')
    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(user.id)}`, { method: 'PATCH', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ approval: 'approved' }) })
      if (!response.ok && response.status !== 404) throw new Error('The account could not be approved. Please try again.')
      refreshUsers()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'The account could not be approved.') }
    finally { setApproving('') }
  }
  const pending = users.filter((user) => user.approval === 'pending').length
  const refreshUsers = () => { setLoading(true); setError(''); setAttempt((value) => value + 1) }
  const showPage = (next: number) => { setLoading(true); setError(''); setOffset(next) }
  const changeUser = async (patch: { disabled: boolean } | { password: string; currentPassword: string }) => {
    if (!manage || saving) return
    setSaving(true); setManageError('')
    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(manage.id)}`, { method: 'PATCH', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) })
      if (!response.ok) throw new Error(response.status === 403 ? ('password' in patch ? 'Your administrator password is incorrect.' : 'This account change is not permitted.') : response.status === 429 ? 'Too many attempts. Try again in 15 minutes.' : 'The account could not be updated. Please try again.')
      setManage(null); setResetPassword(''); setAdminPassword(''); refreshUsers()
    } catch (reason) { setManageError(reason instanceof Error ? reason.message : 'The account could not be updated.') }
    finally { setSaving(false) }
  }
  useEffect(() => {
    const controller = new AbortController()
    void fetch(`/api/admin/users?limit=${PAGE_SIZE}&offset=${offset}`, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' }, signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error(response.status === 403 ? 'An administrator account is required.' : 'Accounts could not be loaded. Try again.')
      const data = await response.json()
      if (!Array.isArray(data.users) || !Number.isSafeInteger(data.total) || data.total < 0 || !data.users.every((user: AdminUser) => typeof user.id === 'string' && typeof user.email === 'string' && ['admin', 'clinician'].includes(user.role))) throw new Error('The server returned an invalid account list.')
      if (!controller.signal.aborted) { setUsers(data.users); setTotal(data.total) }
    }).catch((reason: unknown) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Accounts could not be loaded.') }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [offset, attempt])
  const createUser = async (event: FormEvent) => {
    event.preventDefault()
    if (saving) return
    setSaving(true); setMessage('')
    try {
      const response = await fetch('/api/admin/users', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email.trim(), password, role, currentPassword: adminPassword }) })
      if (!response.ok) throw new Error(response.status === 409 ? 'An account with this email already exists.' : response.status === 403 ? 'Your administrator password is incorrect, or this account is not an administrator.' : response.status === 429 ? 'Too many attempts. Try again in 15 minutes.' : 'Account could not be created. Check the fields and try again.')
      setEmail(''); setPassword(''); setAdminPassword(''); setRole('clinician'); setMessage('Account created. Give the credentials to the intended user through your approved secure channel.'); setOffset(0); refreshUsers()
    } catch (reason) { setMessage(reason instanceof Error ? reason.message : 'Account could not be created.') }
    finally { setSaving(false) }
  }
  return <section className="admin-users" aria-labelledby="admin-users-heading">
    <h3 className="admin-heading" id="admin-users-heading">User accounts</h3>
    <p className="admin-note">Manage access to this server. Administrators can view organization activity and create accounts. People who sign up appear here first and cannot open the workspace until you approve them; approving emails them. Disable an account to decline it.</p>
    {pending > 0 && <p className="admin-note" role="status"><b>{pending} {pending === 1 ? 'account is' : 'accounts are'} waiting for approval.</b></p>}
    {error && <div><p className="admin-error" role="alert">{error}</p><ShellButton className="btn" onClick={refreshUsers}><RotateCw aria-hidden="true" />Retry accounts</ShellButton></div>}
    {loading ? <p role="status" className="admin-note">Loading accounts...</p> : !error && <>
      <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th scope="col">Account</th><th scope="col">Role</th><th scope="col">Last sign-in</th><th scope="col">Access</th></tr></thead><tbody>{users.map((user) => <tr key={user.id}><td>{user.fullName ? <><b>{user.fullName}</b><br /></> : null}{user.email}{user.id === currentUser?.id && <small> (you)</small>}{(user.organization || user.jobRole) && <><br /><small>{[user.jobRole, user.organization].filter(Boolean).join(' · ')}</small></>}{user.signupSource && user.signupSource !== 'admin' && <><br /><small>Signed up {user.signupSource === 'google' ? 'with Google' : 'with email'}{user.signupSource === 'password' && !user.emailVerified ? ' · email not confirmed yet' : ''}</small></>}</td><td>{user.role === 'admin' ? 'Administrator' : 'Clinician'}</td><td>{user.lastSeenAt && Number.isFinite(Date.parse(user.lastSeenAt)) ? new Date(user.lastSeenAt).toLocaleDateString() : 'Never'}</td><td>{user.approval === 'pending' && !user.disabled ? <span className="admin-actions"><ShellButton className="btn btn-primary" disabled={!!approving} onClick={() => { void approve(user) }}>{approving === user.id ? 'Approving…' : 'Approve'}</ShellButton><ShellButton className="btn" disabled={saving} onClick={() => { setManage(user); setResetPassword(''); setManageError('') }}>Manage</ShellButton></span> : <ShellButton className="btn" disabled={saving} onClick={() => { setManage(user); setResetPassword(''); setManageError('') }}>{user.disabled ? 'Disabled' : 'Manage'}</ShellButton>}</td></tr>)}</tbody></table></div>
      <div className="admin-pagination"><span>{total ? `${offset + 1}-${Math.min(offset + users.length, total)} of ${total}` : 'No accounts'}</span><ShellButton className="btn" disabled={offset === 0} onClick={() => showPage(Math.max(0, offset - PAGE_SIZE))}><ChevronLeft aria-hidden="true" />Previous</ShellButton><ShellButton className="btn" disabled={offset + PAGE_SIZE >= total} onClick={() => showPage(offset + PAGE_SIZE)}>Next</ShellButton></div>
    </>}
    {manage && <section className="admin-create"><h3 className="admin-heading">Manage {manage.email}</h3><p className="admin-note">Disabling an account or resetting its password ends its active sessions.</p>
      <ShellButton className="btn" disabled={saving || manage.id === currentUser?.id} onClick={() => { void changeUser({ disabled: !manage.disabled }) }}>{manage.disabled ? 'Enable account' : 'Disable account'}</ShellButton>
      {manage.id === currentUser?.id && <p className="admin-note">You cannot disable your own account.</p>}
      <form onSubmit={(event) => { event.preventDefault(); void changeUser({ password: resetPassword, currentPassword: adminPassword }) }}><label>New password<input type="password" autoComplete="new-password" minLength={12} required value={resetPassword} onChange={(event) => setResetPassword(event.target.value)} disabled={saving || manage.id === currentUser?.id} /></label><label>Your administrator password<input type="password" autoComplete="current-password" required value={adminPassword} onChange={(event) => setAdminPassword(event.target.value)} disabled={saving || manage.id === currentUser?.id} /></label><ShellButton className="btn" disabled={saving || manage.id === currentUser?.id} type="submit"><KeyRound aria-hidden="true" />Reset password</ShellButton></form>{manage.id === currentUser?.id && <p className="admin-note">Change your own password from Account security.</p>}
      {manageError && <p role="alert" className="admin-error">{manageError}</p>}
      {!manage.disabled && <AdminRecovery key={manage.id} userId={manage.id} />}
      <ShellButton className="btn" disabled={saving} onClick={() => { setManage(null); setResetPassword(''); setAdminPassword('') }}>Close account controls</ShellButton>
    </section>}
    <details className="admin-create"><summary>Create an account</summary><form onSubmit={(event) => { void createUser(event) }}>
      <label>Email address<input type="email" autoComplete="off" required value={email} onChange={(event) => setEmail(event.target.value)} disabled={saving} /></label>
      <label>Initial password<input type="password" autoComplete="new-password" required minLength={12} value={password} onChange={(event) => setPassword(event.target.value)} disabled={saving} /><small>At least 12 characters. No email is sent automatically.</small></label>
      <label>Your administrator password<input type="password" autoComplete="current-password" required value={adminPassword} onChange={(event) => setAdminPassword(event.target.value)} disabled={saving} /><small>Confirms it is you before creating an account.</small></label>
      <label>Role<select value={role} onChange={(event) => setRole(event.target.value as 'admin' | 'clinician')} disabled={saving}><option value="clinician">Clinician</option><option value="admin">Administrator</option></select></label>
      {role === 'admin' && <p className="admin-note">This account will be able to create users and view organization analytics.</p>}
      <ShellButton type="submit" className="btn btn-primary" disabled={saving}><UserPlus aria-hidden="true" />{saving ? 'Creating account...' : 'Create account'}</ShellButton>
      {message && <p role="status" className="admin-note">{message}</p>}
    </form></details>
  </section>
}
