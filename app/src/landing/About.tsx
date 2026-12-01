import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { track } from '@vercel/analytics'

const bibtex = `@misc{karanth2026skanda,
  author       = {Karanth, Hithesh and Udupa, Skanda Kumar},
  title        = {Skanda-0: a grounded vision-language model for chest X-ray, CT and MRI},
  year         = {2026},
  publisher    = {Hugging Face},
  howpublished = {\\url{https://huggingface.co/hitheshkaranth/Skanda-0}},
  note         = {RadGenis, https://radgenis.com}
}`

export function CiteCard() {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(bibtex)
      setCopied(true)
      track('cite_copy')
      setTimeout(() => setCopied(false), 1600)
    } catch { /* the block stays selectable */ }
  }
  return <>
    <div className="sk-about-card sk-cite" id="cite">
        <div className="sk-cite-head">
          <div><p className="sk-plan-label">Cite</p><h3>Using Skanda-0 in your work?</h3></div>
          <button type="button" className={`sk-pill ${copied ? 'sk-pill-light' : 'sk-pill-grey'}`} onClick={copy} aria-live="polite">{copied ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy BibTeX</>}</button>
        </div>
        <pre tabIndex={0} aria-label="BibTeX citation"><code>{bibtex}</code></pre>
        <p className="sk-cite-foot">Skanda-0 weights are CC BY-NC 4.0. For commercial use or collaboration, reach out on <a className="sk-inline-link" href="https://huggingface.co/hitheshkaranth/Skanda-0/discussions">Hugging Face</a> or on X at <a className="sk-inline-link" href="https://x.com/HitheshKaranth">@HitheshKaranth</a>.</p>
      </div>
  </>
}
