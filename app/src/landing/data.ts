import { benchmarks } from './benchmarks.generated'

export const img = (name: string) => `/landing/${name}.webp`

export type Faq = [question: string, answer: string, link?: { label: string; href: string }]
export const faqs: Faq[] = [
  ['What is Skanda V1?', 'Skanda V1 is the model the hosted RadGenis workspace serves: the run 4b checkpoint of the Skanda reader (Qwen3-VL-30B-A3B with SAM 2.1 outlines). It reads chest X-rays and CT and MRI slices, writes a structured report and outlines each finding. On held-out cases it names the right finding type 39% of the time on chest X-ray, 68% on CT and 84% on MRI, and clears 76%, 91% and 94% of normal cases. Its weights are private; the earlier run 3 is open source as Skanda-0.', { label: 'See the benchmarks', href: '/benchmarks' }],
  ['How were MedGemma and MAIRA-2 compared?', 'All three models read the same 111 held-out ChestX-Det films, labelled and boxed by three radiologists, and were scored by the same script (benchmark/score.py). Skanda read every film twice, so its figures are the mean of both reads. Intervals are Wilson 95%.'],
  ['Are the scans and heatmaps on this page real?', 'The chest films, the brain-tumour MRI and the SOOP stroke MRI overlays are crops of real model output recorded in the app (the cardiomegaly film and the tumour MRI were read live on radgenis.com in November 2026); the MRI reference is the dataset\'s own lesion mask. The CT and MR head teaching volumes carry no labelled finding, so their heatmaps are marked as illustrative. Skull radiographs are reconstructed from the public CT volume.'],
  ['Where does Skanda fall short?', 'On the pre-registered confirmatory set Skanda V1 outlined 23.5% of chest X-ray findings and 36% overall. In the earlier X-ray comparison, runs 2–3 found 2 of 10 pneumothoraces and few small nodules, where MedGemma found all 10; Skanda V1 has no separate pneumothorax figure yet. In the labelled CT/MRI fault report, five of six positive-slice boxes missed their reference region entirely. Every model finding stays a draft until a clinician reviews it.', { label: 'Read the fault report', href: 'https://github.com/Hitheshkaranth/VoxelRadAI_Terminal/blob/main/docs/validation/2026-11-02-labeled-case-failure-report.md' }],
  ['Is RadGenis a diagnostic device?', 'No. It is a research and evaluation workspace. It has not been clinically validated, and any clinical use needs independent validation and review by a qualified professional.'],
  ['How do I get access?', 'The hosted workspace is invite-only: request access with the form below and we will reply by email, or sign in if your organization already has an account. To run a Skanda model yourself, download the open-source Skanda-0 weights (bf16, int8 or int4) from Hugging Face and follow the Skanda reader guide. Skanda V1, the model served in the hosted workspace, is not part of the open release. For anything else, open an issue on GitHub.', { label: 'Request access', href: '#access' }],
]

export const models = benchmarks
export type ModelKey = (typeof benchmarks)[number]['key']
export const modelColor: Record<ModelKey, string> = { skanda: 'var(--sk-blue)', medgemma: '#8f8f8f', maira: 'var(--sk-amber)' }
