import { useEffect, useState } from 'react'
import { Sheet } from './Sheet'
import { ShellButton } from './ShellButton'
import { confirmSnapshot, subscribeConfirm } from './confirmStore'

/** The single in-app confirmation dialog; opened through confirmAction(). Closing it answers "no". */
export function ConfirmHost() {
  const [request, setRequest] = useState(confirmSnapshot)
  useEffect(() => subscribeConfirm(() => setRequest(confirmSnapshot())), [])
  if (!request) return null
  return <Sheet open className="sh-confirm" onClose={() => request.resolve(false)} title={request.title} subtitle={request.message}
    footer={<>
      <ShellButton className="btn" onClick={() => request.resolve(false)}>Cancel</ShellButton>
      <ShellButton className={`btn ${request.destructive ? 'btn-destructive' : 'btn-primary'}`} autoFocus onClick={() => request.resolve(true)}>{request.confirmLabel}</ShellButton>
    </>}>{null}</Sheet>
}
