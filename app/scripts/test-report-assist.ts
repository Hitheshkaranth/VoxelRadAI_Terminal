import assert from 'node:assert/strict'
import { impressionFromFindings, sameClinicalContent, tidySections, tidyText } from '../src/lib/reportAssist.ts'

// Impression: only affirmed abnormal statements, section prefixes dropped, critical results first
const findings = [
  'Lungs: Left lower zone consolidation. No pneumothorax.',
  'Pleura: Small right pleural effusion measuring 12 mm.',
  'Heart and mediastinum: Heart size is normal. Trachea is central.',
  'Bones: No acute fracture.',
].join('\n')
const one = impressionFromFindings(findings)
assert.ok(one.ok)
if (one.ok) {
  assert.equal(one.statements, 2)
  // the sized statement ranks before the unsized one; nothing negated or normal comes through
  assert.equal(one.text, '1. Small right pleural effusion measuring 12 mm.\n2. Left lower zone consolidation.')
  assert.ok(!/pneumothorax|fracture|normal|central/i.test(one.text))
}

// A critical result leads; a contrast clause keeps only its affirmed half
const critical = impressionFromFindings('Mild cardiomegaly. No effusion, but there is a large left pneumothorax.')
assert.ok(critical.ok)
if (critical.ok) {
  assert.equal(critical.critical, 1)
  assert.equal(critical.text, '1. There is a large left pneumothorax.\n2. Mild cardiomegaly.')
}

// Single statement: a plain sentence. Every word of the impression comes from Findings.
const single = impressionFromFindings('Lungs: acute infarct in the left MCA territory; no haemorrhage')
assert.ok(single.ok)
if (single.ok) assert.equal(single.text, 'Acute infarct in the left MCA territory.')

// A comma before a denial ends the clause
const comma = impressionFromFindings('Lungs: left lower zone consolidation, no pneumothorax.')
assert.ok(comma.ok)
if (comma.ok) assert.equal(comma.text, 'Left lower zone consolidation.')

// Unreviewed AI candidates (the draft's marked lines) stay out; a draft of only those is refused with the reason
const draft = impressionFromFindings('1. Left lower zone pleural effusion. [unreviewed AI candidate]\n2. Right upper zone consolidation.')
assert.ok(draft.ok)
if (draft.ok) { assert.equal(draft.text, 'Right upper zone consolidation.'); assert.equal(draft.unreviewed, 1) }
// Section-by-section drafts put several marked statements on one line; only those are removed
const inline = impressionFromFindings('Lungs: Right mid zone consolidation. [unreviewed AI candidate] Left basal atelectasis.\nPleura: Pleural effusion. [unreviewed AI candidate]')
assert.ok(inline.ok)
if (inline.ok) { assert.equal(inline.text, 'Left basal atelectasis.'); assert.equal(inline.unreviewed, 2) }
const blank = impressionFromFindings('Lines and devices: [___]\nLungs: Left consolidation.')
assert.equal(blank.ok, false)
if (!blank.ok) assert.match(blank.reason, /"Lines and devices"/)
const onlyAi = impressionFromFindings('1. Cardiomegaly. [unreviewed AI candidate]')
assert.equal(onlyAi.ok, false)
if (!onlyAi.ok) assert.match(onlyAi.reason, /unreviewed AI candidate/)

// Refusals: normal-only findings, empty findings, and unfilled template fields
assert.equal(impressionFromFindings('Lungs are clear. Heart size is normal. No effusion.').ok, false)
assert.equal(impressionFromFindings('  ').ok, false)
assert.equal(impressionFromFindings('Nodule measures [size mm*].').ok, false)

// Tidy: spacing, units, ×, capitals and full stops, never the numbers, sides or negations
assert.equal(tidyText('left  lower zone opacity 3x4cm ,no effusion'), 'Left lower zone opacity 3 × 4 cm, no effusion.')
assert.equal(tidyText('Lungs:\nclear . heart normal..'), 'Lungs:\nClear. Heart normal.')
assert.equal(tidyText('CTR 55 %'), 'CTR 55%.')
assert.equal(tidyText('1. Nodule 5mm in the right lobe'), '1. Nodule 5 mm in the right lobe.')
assert.equal(tidyText('Grade [I/II] lesion'), 'Grade [I/II] lesion.')
for (const sample of ['left  lower zone opacity 3x4cm ,no effusion', 'Lungs:\nclear . heart normal..', 'no pneumothorax.right effusion 1.5 cm'])
  assert.equal(sameClinicalContent(sample, tidyText(sample)), null)

// The content check catches real changes
assert.equal(sameClinicalContent('Nodule 5 mm.', 'Nodule 6 mm.'), 'a number changed')
assert.equal(sameClinicalContent('Left effusion.', 'Right effusion.'), 'a side (left/right) changed')
assert.equal(sameClinicalContent('No effusion.', 'Effusion.'), 'a negation changed')
assert.equal(sameClinicalContent('Size [___] mm.', 'Size mm.'), 'a template field changed')

// Sections: unchanged and empty sections are skipped
const tidy = tidySections({ findings: 'right effusion 12mm', impression: 'Right effusion.', recommendations: '' })
assert.deepEqual(tidy.changes.map((c) => [c.section, c.after]), [['findings', 'Right effusion 12 mm.']])
assert.deepEqual(tidy.refused, [])

console.log('Report assists: extractive impression and wording tidy (content preserved) passed')
