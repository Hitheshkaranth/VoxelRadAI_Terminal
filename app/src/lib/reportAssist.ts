// Report assists that never add clinical content. Both are deterministic text operations on what the radiologist
// wrote, shown as a preview before they apply:
//  * impressionFromFindings: an extractive impression, built only from the abnormal statements in Findings,
//    critical results first. It cannot introduce a diagnosis that is not already written in Findings.
//  * tidyText: spacing, units, multiplication signs, capitals and full stops. sameClinicalContent proves every
//    number, side, negation and template field is unchanged, and the change is refused otherwise.
// Imported by scripts/test-report-assist.ts: runtime imports need .ts extensions.
import { CRITICAL_RESULTS, negatedAt, sentences } from './reportQa.ts'
import { listFields } from './examTemplates.ts'
import { UNREVIEWED } from './findingsReport.ts'

// Terms that describe an abnormality. A clause enters the impression only when one of these is affirmed in it
// (not negated: "No consolidation" stays out). Clauses that only describe normal anatomy are left to Findings.
const ABNORMAL = /\b(opacit\w*|consolidat\w*|effusions?|pneumo\w+|mass(es)?|nodul\w*|lesions?|fractur\w*|infarct\w*|ha?emorrha\w*|bleed\w*|ha?ematoma|o?edema|collapse\w*|atelecta\w*|thicken\w*|enlarg\w*|cardiomegal\w*|dilat\w*|stenos\w*|occlu\w*|herniat\w*|midline shift|calcif\w*|cysts?|cystic|aneurysm\w*|dissect\w*|embol\w*|abscess\w*|collections?|obstruct\w*|perforat\w*|tumou?rs?|metasta\w*|neoplas\w*|carcinoma\w*|degenerat\w*|osteophyt\w*|erosi\w*|sclero\w*|lytic|blastic|hyperintens\w*|hypointens\w*|hyperdens\w*|hypodens\w*|restrict\w*|displac\w*|deformit\w*|malposit\w*|narrow\w*|bulg\w*|protrusion\w*|extrusion\w*|tears?|ruptur\w*|distension|distended|thromb\w*|fibros\w*|bronchiectas\w*|emphysema\w*|scarring|infiltrat\w*|ground[- ]glass|cavit\w*|pneumoni\w*)\b/gi

const PREFIX = /^[A-Z][A-Za-z ,/&()-]{1,48}:\s*/
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const finish = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`)

function affirmedAbnormal(clause: string): boolean {
  for (const m of clause.matchAll(ABNORMAL)) if (!negatedAt(clause, m.index ?? 0, m[0].length)) return true
  return false
}
const isCritical = (clause: string) => CRITICAL_RESULTS.some(({ match }) => {
  const g = new RegExp(match.source, match.flags.includes('g') ? match.flags : `${match.flags}g`)
  for (const m of clause.matchAll(g)) if (!negatedAt(clause, m.index ?? 0, m[0].length)) return true
  return false
})

export type ImpressionResult =
  | { ok: true; text: string; statements: number; critical: number; unreviewed: number }
  | { ok: false; reason: string }

/** The abnormal statements of Findings, as an impression: one sentence, or a numbered list, critical results first. */
export function impressionFromFindings(findings: string): ImpressionResult {
  if (!findings.trim()) return { ok: false, reason: 'Findings is empty. Write the findings first.' }
  // AI candidates nobody has accepted yet are marked in the draft; they stay out of the impression until reviewed.
  // Each marked statement is the sentence just before its marker ("Pleural effusion. [unreviewed AI candidate]"),
  // and a section-by-section draft puts several on one line, so statements are removed one by one, not whole lines.
  let unreviewed = 0
  const marker = UNREVIEWED.replace(/[[\]]/g, '\\$&')
  findings = findings.replace(new RegExp(`(^|(?<=[.!?:]\\s))[^.!?\\n:]*[.!?]?\\s*${marker}`, 'gm'), () => { unreviewed++; return '' })
  const open = listFields(findings)[0]
  if (open) {
    const line = findings.slice(0, open.start).split('\n').pop() ?? ''
    const where = /^\s*([A-Z][A-Za-z ,/&()-]{1,48}):/.exec(line)?.[1]
    return { ok: false, reason: `Findings still has a field to fill${where ? ` in "${where}"` : ''}. Fill it first, then build the impression.` }
  }
  const picked: { text: string; critical: boolean; sized: boolean; order: number }[] = []
  const seen = new Set<string>()
  let order = 0
  for (const sentence of sentences(findings)) {
    const body = sentence.replace(PREFIX, '')
    // Clauses: semicolons, and contrasts ("No effusion, but left basal consolidation").
    // Clauses also break where a comma introduces a denial ("consolidation, no pneumothorax"), so it stays out.
    for (const part of body.split(/;\s*|,?\s*\b(?:but|however|although|whereas)\b\s*|,\s*(?=(?:no|not|without|negative for)\b)/i)) {
      const clause = part.trim().replace(/[.,;:]+$/, '')
      if (clause.length < 3 || !affirmedAbnormal(clause)) continue
      const key = clause.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      picked.push({ text: finish(capital(clause)), critical: isCritical(clause), sized: /\d/.test(clause), order: order++ })
    }
  }
  if (!picked.length) return { ok: false, reason: unreviewed ? `Every abnormal statement in Findings is an unreviewed AI candidate (${unreviewed}). Accept or dismiss them first.` : 'No abnormal statement found in Findings. Write the impression yourself.' }
  picked.sort((a, b) => Number(b.critical) - Number(a.critical) || Number(b.sized) - Number(a.sized) || a.order - b.order)
  const text = picked.length === 1 ? picked[0].text : picked.map((p, i) => `${i + 1}. ${p.text}`).join('\n')
  return { ok: true, text, statements: picked.length, critical: picked.filter((p) => p.critical).length, unreviewed }
}

// ---- tidy ------------------------------------------------------------------------------------------------

const UNITS = 'mm|cm|ml|mL|cc|HU|mg|kg|g|%'

/** Spacing, units, × for dimensions, sentence capitals and closing full stops. Clinical content is untouched. */
export function tidyText(text: string): string {
  return text.split('\n').map((raw) => {
    let line = raw.replace(/[ \t]+/g, ' ').trim()
    if (!line) return ''
    line = line
      .replace(/\s+([,.;:!?])/g, '$1')
      .replace(/([,;:])(?=[A-Za-z])/g, '$1 ')
      .replace(/(?<!\.)\.\.(?!\.)/g, '.')
      .replace(new RegExp(`(\\d)\\s*(${UNITS})(?![A-Za-z])`, "g"), (_, d: string, u: string) => (u === '%' ? `${d}%` : `${d} ${u}`))
      .replace(/(\d)\s*[xX×]\s*(?=\d)/g, '$1 × ')
      .replace(/(^|[.!?]\s+)([a-z])/g, (_, lead: string, c: string) => lead + c.toUpperCase())
    // A sentence line ends in a full stop; headings ("Lungs:"), list markers and fields are left alone.
    if (/[A-Za-z0-9)%]$/.test(line) && !/:$/.test(line)) line += '.'
    return line
  }).join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

const NUMBER = /\d+(?:\.\d+)?/g
const SIDE = /\b(left|right|bilateral(?:ly)?|both)\b/gi
const DENIAL = /\b(no|not|without|negative|absent|free of|nil)\b/gi
const tally = (text: string, pattern: RegExp, fold = true) => (text.match(pattern) ?? []).map((t) => (fold ? t.toLowerCase() : t)).sort().join('|')

/** Every number, side, negation and template field is the same before and after: the change is wording only. */
export function sameClinicalContent(before: string, after: string): string | null {
  if (tally(before, NUMBER, false) !== tally(after, NUMBER, false)) return 'a number changed'
  if (tally(before, SIDE) !== tally(after, SIDE)) return 'a side (left/right) changed'
  if (tally(before, DENIAL) !== tally(after, DENIAL)) return 'a negation changed'
  if (listFields(before).map((f) => f.label).join('|') !== listFields(after).map((f) => f.label).join('|')) return 'a template field changed'
  return null
}

export interface TidyChange { section: string; before: string; after: string }

/** Tidy each section; keep only real changes that pass the content check. */
export function tidySections<K extends string>(sections: Record<K, string>): { changes: (TidyChange & { section: K })[]; refused: { section: K; reason: string }[] } {
  const changes: (TidyChange & { section: K })[] = []
  const refused: { section: K; reason: string }[] = []
  for (const section of Object.keys(sections) as K[]) {
    const before = sections[section] ?? ''
    if (!before.trim()) continue
    const after = tidyText(before)
    if (after === before) continue
    const problem = sameClinicalContent(before, after)
    if (problem) refused.push({ section, reason: problem })
    else changes.push({ section, before, after })
  }
  return { changes, refused }
}
