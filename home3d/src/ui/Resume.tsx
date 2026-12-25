import { motion } from 'framer-motion'
import { useStore } from '../store'
import { focusName } from '../data/focusPoints'
import type { Link, Sticker } from '../data/content'

// One entry per résumé stop, in the order the camera visits the stickers. The text comes from the
// sticker's own fields in content.json (period, title, subtitle, lines, links, note).

const EASE = [0.22, 1, 0.36, 1]
const containerV = {
  hidden: {},
  show: { transition: { staggerChildren: 0.09, delayChildren: 0.04 } },
}
const itemV = {
  hidden: { opacity: 0, y: 26 },
  show: { opacity: 1, y: 0, transition: { duration: 0.75, ease: EASE } },
}

function LinkOut({ link }: { link: Link }) {
  const external = !/^mailto:|^tel:/.test(link.url)
  return (
    <a className="tl-link" href={link.url} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
      {link.label}
      {external && <span aria-hidden="true"> ↗</span>}
    </a>
  )
}

function Entry({ st, index }: { st: Sticker; index: number }) {
  return (
    <motion.div
      className="tl-entry"
      data-point={focusName(index + 1)}
      variants={containerV}
      initial="hidden"
      whileInView="show"
      viewport={{ once: true, margin: '-12% 0px -12% 0px' }}
    >
      <motion.span className="tl-dot" variants={itemV} aria-hidden="true" />
      <div className="tl-body">
        {st.period && (
          <motion.div className="tl-period" variants={itemV}>
            {st.period}
          </motion.div>
        )}
        <motion.div className="tl-head" variants={itemV}>
          <h3 className="tl-place">{st.title || st.text}</h3>
        </motion.div>
        {st.subtitle && (
          <motion.div className="tl-role" variants={itemV}>
            {st.subtitle}
          </motion.div>
        )}
        {st.lines && st.lines.length > 0 && (
          <motion.ul className="tl-points" variants={itemV}>
            {st.lines.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </motion.ul>
        )}
        {st.links && st.links.length > 0 && (
          <motion.div className="tl-links" variants={itemV}>
            {st.links.map((l) => (
              <LinkOut key={l.url} link={l} />
            ))}
          </motion.div>
        )}
        {st.note && (
          <motion.p className="tl-note" variants={itemV}>
            {st.note}
          </motion.p>
        )}
      </div>
    </motion.div>
  )
}

export default function Resume() {
  const content = useStore((s) => s.content)
  const stops = useStore((s) => s.stops)
  const byId = new Map((content?.stickers || []).map((s) => [s.id, s]))
  const entries: Sticker[] = content ? stops.map((id) => byId.get(id) || { id, spot: '', title: id }) : []
  return (
    <section className="resume">
      <motion.h2
        className="resume-title"
        initial={{ opacity: 0, y: 20 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, margin: '-10% 0px' }}
        transition={{ duration: 0.7, ease: EASE }}
      >
        Résumé
      </motion.h2>
      <div className="timeline">
        {entries.map((e, i) => (
          <Entry key={e.id} st={e} index={i} />
        ))}
      </div>
    </section>
  )
}
