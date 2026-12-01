import type { ReactNode } from 'react'
import { useReveal } from './helpers'

/** Letter-by-letter roll on hover, as on the reference's buttons. The second copy is hidden from assistive tech. */
export function Roll({ children }: { children: string }) {
  const letters = [...children].map((c, i) => <span key={i} style={{ transitionDelay: `${i * 14}ms` }}>{c === ' ' ? ' ' : c}</span>)
  // Screen readers get the word once; the per-letter animation spans would otherwise be read as "S a v e".
  return <><span className="sk-sr">{children}</span><span className="sk-roll" aria-hidden="true"><span>{letters}</span><span>{letters}</span></span></>
}

export function Pill({ href, children, tone = 'light', icon, lead, onClick }: { href?: string; children: string; tone?: 'light' | 'ghost' | 'grey'; icon?: ReactNode; lead?: ReactNode; onClick?: () => void }) {
  const body = <>{lead}<Roll>{children}</Roll>{icon}</>
  return href ? <a className={`sk-pill sk-pill-${tone}`} href={href} onClick={onClick}>{body}</a> : <button type="button" className={`sk-pill sk-pill-${tone}`} onClick={onClick}>{body}</button>
}

export function Reveal({ as: Tag = 'div', className, children, ...rest }: { as?: 'div' | 'section' | 'article' | 'header'; className?: string; children: ReactNode; id?: string; 'aria-labelledby'?: string }) {
  const ref = useReveal<HTMLDivElement>()
  return <Tag ref={ref} className={`sk-reveal ${className ?? ''}`} {...rest}>{children}</Tag>
}
