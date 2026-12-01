import { useEffect } from 'react'
import { useApp } from '../store'
import { SERVER_MODE } from './session'
import { validateTransferredStudy } from './studyTransfer'
import { withServerRevision } from './studySync'
import { markStudySaved } from './autoSave'
import { toast } from '../components/shell/toastStore'
import { useShell } from '../components/shell/shellState'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** /workspace?open=<study id>: opens that study from the signed-in account, for example the copy a recipient just made
 *  from a share link. The parameter is removed from the address once read, so a reload does not repeat it. */
export function useOpenFromLink() {
  const hydrated = useApp((s) => s.hydrated)
  useEffect(() => {
    if (!hydrated || !SERVER_MODE) return
    const params = new URLSearchParams(location.search)
    const id = params.get('open')
    if (!id) return
    params.delete('open')
    history.replaceState(history.state, '', location.pathname + (params.size ? `?${params}` : '') + location.hash)
    if (!UUID.test(id)) return
    void (async () => {
      try {
        const response = await fetch(`/api/studies/${encodeURIComponent(id)}`, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } })
        if (!response.ok) throw new Error(response.status === 404 ? 'That study is not in your account.' : 'The study could not be opened. Open it from Saved studies.')
        const data = await response.json()
        const study = withServerRevision(validateTransferredStudy(data.study), data.revision)
        markStudySaved(study)
        useApp.setState((state) => ({ studies: [study, ...state.studies.filter((item) => item.id !== study.id)] }))
        useApp.getState().selectStudy(study.id)
        useShell.getState().setMobileView('viewer')
        toast(`Opened “${study.title}”. It is your own copy: read, analyse and report on it here.`)
      } catch (reason) {
        toast(reason instanceof Error ? reason.message : 'The study could not be opened.')
      }
    })()
  }, [hydrated])
}
