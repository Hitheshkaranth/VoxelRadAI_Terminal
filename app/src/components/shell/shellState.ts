// OWNER: Agent 5. Shared shell-layout state (collapsible sidebar / inspector) so
// App, Toolbar and Inspector can drive the same animation without store coupling.
import { VOLUME_SAMPLES, type VolumeSource } from '../../lib/volumeSources'
import { withRememberedAcquisition } from '../../lib/volumeAcquisition'
import { create } from 'zustand'
import { useApp } from '../../store'
import { runAnalysis } from '../../lib/analysis'
import { addFilesToActiveStudy } from '../../lib/upload'
import { uid } from '../../store'
import { mayContainDicomSeries } from '../../lib/dicomSeries'
import { splitDicomSeries } from '../../lib/dicomSeriesIntake'
import { toast } from './toastStore'
import { confirmAction } from './confirmStore'

export type MobileView = 'studies' | 'viewer' | 'findings' | 'report'

interface ShellState {
  volumeSource: VolumeSource | null
  openVolume: (source: VolumeSource) => void
  closeVolume: () => void
  mobileView: MobileView
  setMobileView: (view: MobileView) => void
  sidebarCollapsed: boolean
  inspectorCollapsed: boolean
  toggleSidebar: () => void
  toggleInspector: () => void
  setSidebarCollapsed: (v: boolean) => void
  setInspectorCollapsed: (v: boolean) => void
}

const initialVolume = VOLUME_SAMPLES.find((source) => source.id === new URLSearchParams(window.location.hash.slice(1)).get('volume')) ?? null
const compactDesktop = () => window.matchMedia('(min-width: 1024px) and (max-width: 1279px)').matches
function volumeAddress(source: VolumeSource | null) {
  const url = new URL(window.location.href)
  url.hash = source && !source.file ? `volume=${source.id}` : ''
  window.history.replaceState(null, '', url)
}

export const useShell = create<ShellState>()((set, get) => ({
  volumeSource: initialVolume,
  openVolume: (source) => { const volumeSource = withRememberedAcquisition(source); volumeAddress(volumeSource); set({ volumeSource, mobileView: 'viewer' }) },
  closeVolume: () => { volumeAddress(null); set({ volumeSource: null }) },
  mobileView: initialVolume ? 'viewer' : 'studies',
  setMobileView: (mobileView) => {
    if (!get().volumeSource && (mobileView === 'findings' || mobileView === 'report')) useApp.getState().setInspectorTab(mobileView)
    set({ mobileView })
  },
  sidebarCollapsed: false,
  inspectorCollapsed: true,
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed, ...(compactDesktop() && s.sidebarCollapsed ? { inspectorCollapsed: true } : {}) })),
  toggleInspector: () => set((s) => ({ inspectorCollapsed: !s.inspectorCollapsed, ...(compactDesktop() && s.inspectorCollapsed ? { sidebarCollapsed: true } : {}) })),
  setSidebarCollapsed: (v) => set({ sidebarCollapsed: v, ...(compactDesktop() && !v ? { inspectorCollapsed: true } : {}) }),
  setInspectorCollapsed: (v) => set({ inspectorCollapsed: v, ...(compactDesktop() && !v ? { sidebarCollapsed: true } : {}) }),
}))
/**
 * The one "analyse this image" path used by the inspector buttons and ⌘↩. A finished image is re-run with
 * force; when a report has been drafted the reader confirms first, because the draft no longer matches.
 * Returns false when nothing was started.
 */
export function analyzeImageAction(studyId: string, imageId: string): boolean {
  const study = useApp.getState().studies.find((s) => s.id === studyId)
  const image = study?.images.find((i) => i.id === imageId)
  if (!study || !image || image.status === 'analyzing') return false
  if (image.status === 'done') {
    if (study.report) {
      void confirmAction({ title: 'Re-run the analysis?', message: 'The drafted report will be out of date: it was written from the current findings.', confirmLabel: 'Re-run analysis' })
        .then((ok) => { if (ok) runAnalysis(studyId, imageId, { force: true }) })
      return true
    }
    runAnalysis(studyId, imageId, { force: true })
  } else runAnalysis(studyId, imageId)
  return true
}

/** "2 findings · 1 flagged" — the one wording used everywhere a count is shown. */
export function countLabel(active: number, flagged: number): string {
  return `${active} finding${active === 1 ? '' : 's'}${flagged ? ` · ${flagged} flagged` : ''}`
}

/** One routing rule for dropped files, wherever they land: an .nrrd opens as a volume; images join the active study. */
export function routeDroppedFiles(files: File[]): void {
  const volumeFile = files.find((file) => file.name.toLowerCase().endsWith('.nrrd'))
  // A CT/MR DICOM series opens as a volume; X-rays and loose images keep the per-image path.
  if (!volumeFile && mayContainDicomSeries(files)) {
    void openDicomSeriesVolume(files).then(({ opened, rest }) => {
      if (!rest.length) return
      if (!opened) useShell.getState().closeVolume()
      void addFilesToActiveStudy(rest)
    })
    return
  }
  const images = files.filter((file) => file !== volumeFile)
  if (images.length) {
    if (!volumeFile) useShell.getState().closeVolume()
    void addFilesToActiveStudy(images)
  }
  if (volumeFile) useShell.getState().openVolume({ id: uid(), title: volumeFile.name, modality: 'Volume', file: volumeFile })
}

/** Open the largest CT/MR series among `files` as a volume; resolves with the files left for 2D intake. */
export async function openDicomSeriesVolume(files: File[]): Promise<{ opened: boolean; rest: File[] }> {
  try {
    const split = await splitDicomSeries(files)
    if (split.source) {
      useShell.getState().openVolume(split.source)
      toast(`Opened ${split.source.title} as a volume.`, 'success')
    }
    for (const warning of split.warnings) toast(warning, 'info')
    return { opened: !!split.source, rest: split.rest }
  } catch (error) {
    toast(`Could not open the DICOM series as a volume: ${error instanceof Error ? error.message : String(error)}`, 'error')
    return { opened: false, rest: files }
  }
}
