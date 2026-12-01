// In-app confirmation in place of window.confirm: a native dialog freezes the page (and any automation driving it)
// and ignores the workspace theme. confirmAction() opens the one ConfirmHost dialog and resolves true or false.

export interface ConfirmOptions {
  title: string
  message: string
  confirmLabel: string
  /** Red confirm button for actions that delete or revoke. */
  destructive?: boolean
}
export interface ConfirmRequest extends ConfirmOptions { id: number; resolve: (ok: boolean) => void }

let current: ConfirmRequest | null = null
let seq = 1
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export function confirmAction(options: ConfirmOptions): Promise<boolean> {
  // A second request while one is open answers the first with "no" rather than stacking dialogs.
  current?.resolve(false)
  return new Promise((resolve) => {
    const request: ConfirmRequest = { ...options, id: seq++, resolve: (ok) => { if (current === request) { current = null; emit() } resolve(ok) } }
    current = request
    emit()
  })
}
export const confirmSnapshot = () => current
export function subscribeConfirm(fn: () => void): () => void { listeners.add(fn); return () => listeners.delete(fn) }
