import { useEffect, useRef, useState, type Ref } from 'react'
import { motion, AnimatePresence, useScroll, useTransform } from 'framer-motion'
import { useStore } from '../store'
import { coverOf, museumLink, releaseCover, type Content, type Release, type Song } from '../data/content'

// The works gallery: one full-height card per release (cover left, track list right), pinned while
// the page scrolls sideways, then a last card that walks into the museum. A track opens a detail
// sheet with its credits, the streaming links and the way into its CD in the museum.

const EASE = [0.22, 1, 0.36, 1]

const releaseLine = (r: Release, n: number) =>
  [r.type === 'album' ? `album, ${n} tracks` : r.type, r.with ? `with ${r.with}` : ''].filter(Boolean).join(', ')

function TrackLine({ song, onOpen }: { song: Song; onOpen: (s: Song) => void }) {
  return (
    <li className="wk-line">
      <button className="wk-line-btn" onClick={() => onOpen(song)}>
        <span className="wk-line-name">{song.title}</span>
        <span className="wk-line-meta">
          {song.feat && <span className="wk-line-tag">with {song.feat}</span>}
          {song.length && <span className="wk-line-num">{song.length}</span>}
        </span>
      </button>
    </li>
  )
}

function ReleaseCard({ release, songs, content, onOpen }: { release: Release; songs: Song[]; content: Content; onOpen: (s: Song) => void }) {
  const [coverError, setCoverError] = useState(false)
  const cover = releaseCover(release, content)
  return (
    <div className="wk-card">
      <div className="wk-card-head">
        <span className="wk-card-no">{release.year}</span>
        <h3 className="wk-card-title">{release.title}</h3>
        <span className="wk-card-tagline">{releaseLine(release, songs.length)}</span>
      </div>
      <div className="wk-card-cover">
        {cover && !coverError ? (
          <img src={cover} alt={`${release.title} cover`} onError={() => setCoverError(true)} />
        ) : (
          <div className="wk-card-cover-ph" aria-hidden="true" />
        )}
      </div>
      <div className="wk-card-body">
        <ul className="wk-list">
          {songs.map((s) => (
            <TrackLine key={s.slug} song={s} onOpen={onOpen} />
          ))}
        </ul>
        <div className="wk-foot">
          <p className="wk-foot-line">
            {release.spotify && <a className="wk-foot-link" href={release.spotify} target="_blank" rel="noopener noreferrer">Spotify ↗</a>}
            {release.apple && <a className="wk-foot-link" href={release.apple} target="_blank" rel="noopener noreferrer">Apple Music ↗</a>}
            {release.youtube && <a className="wk-foot-link" href={release.youtube} target="_blank" rel="noopener noreferrer">YouTube ↗</a>}
          </p>
        </div>
      </div>
    </div>
  )
}

function MuseumCard({ content }: { content: Content }) {
  const outro = content.home.outro || {}
  return (
    <div className="wk-card wk-card-museum">
      <div className="wk-museum">
        <h3 className="wk-museum-title">{outro.title || 'Now come and listen'}</h3>
        {outro.text && <p className="wk-museum-text">{outro.text}</p>}
        <a className="wk-detail-link" href={museumLink()}>
          {outro.button || 'Walk into the museum'} <span aria-hidden="true">→</span>
        </a>
      </div>
    </div>
  )
}

function TrackDetail({ song, content, onClose }: { song: Song; content: Content; onClose: () => void }) {
  const [bannerError, setBannerError] = useState(false)
  const release = content.byRelease.get(song.release)
  const group = content.groups.find((g) => g.release.id === song.release)
  const n = group ? group.songs.length : 0
  const sub = [n > 1 ? `track ${song.track} of ${n}` : release?.type, release?.title, song.length].filter(Boolean).join('  ·  ')
  const links = [
    ['Spotify', song.spotify],
    ['Apple Music', song.apple],
    ['YouTube', song.youtube ? `https://www.youtube.com/watch?v=${song.youtube}` : ''],
  ].filter(([, u]) => u) as [string, string][]
  return (
    <>
      <motion.div className="wk-detail-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }} onClick={onClose} />
      <motion.div
        className="wk-detail"
        role="dialog"
        aria-modal="true"
        aria-label={song.title}
        initial={{ opacity: 0, scale: 0.985, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.99, y: 6 }}
        transition={{ duration: 0.42, ease: EASE }}
      >
        <button className="wk-detail-close" onClick={onClose} aria-label="Close">
          ✕
        </button>
        {!bannerError ? (
          <div className="wk-detail-banner">
            <img src={coverOf(song.slug)} alt={`${song.title} cover`} onError={() => setBannerError(true)} />
          </div>
        ) : (
          <div className="wk-detail-banner is-ph" aria-hidden="true">
            <span className="wk-detail-ph-text">{song.title}</span>
          </div>
        )}
        <article className="wk-detail-article">
          <header className="wk-detail-head">
            <h3 className="wk-detail-title">{song.title}</h3>
            {sub && <div className="wk-detail-sub">{sub}</div>}
            {song.feat && (
              <div className="wk-detail-tags">
                <span className="wk-badge">with {song.feat}</span>
              </div>
            )}
          </header>
          {song.credits && song.credits.length > 0 && (
            <dl className="wk-credits">
              {song.credits.map((c, i) => (
                <div key={i} className="wk-credit">
                  <dt>{c.role}</dt>
                  <dd>{c.name}</dd>
                </div>
              ))}
            </dl>
          )}
          <div className="wk-detail-links">
            <a className="wk-detail-link" href={museumLink(song.slug)}>
              Play the CD in the museum <span aria-hidden="true">→</span>
            </a>
            {links.map(([label, url]) => (
              <a key={label} className="wk-detail-link is-quiet" href={url} target="_blank" rel="noopener noreferrer">
                {label} <span aria-hidden="true">↗</span>
              </a>
            ))}
          </div>
        </article>
      </motion.div>
    </>
  )
}

export default function Works({ innerRef }: { innerRef: Ref<HTMLElement> }) {
  const content = useStore((s) => s.content)
  const groups = content ? content.groups : []
  const [active, setActive] = useState<Song | null>(null)

  // pinned gallery: vertical scroll drives the sideways move of the card track
  const galleryRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const { scrollYProgress } = useScroll({ target: galleryRef, offset: ['start start', 'end end'] })

  const [scrollRange, setScrollRange] = useState(0)
  useEffect(() => {
    const el = trackRef.current
    if (!el) return
    const measure = () => setScrollRange(Math.max(0, el.scrollWidth - window.innerWidth))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    window.addEventListener('resize', measure)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [groups.length])

  const x = useTransform(scrollYProgress, [0, 1], [0, -scrollRange])
  const hintOpacity = useTransform(scrollYProgress, [0.85, 1], [1, 0])

  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setActive(null)
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [active])

  return (
    <section className="works" ref={innerRef}>
      <div className="wk-gallery" ref={galleryRef} style={{ height: `calc(100vh + ${scrollRange}px)` }}>
        <div className="wk-gallery-sticky">
          <span className="wk-gallery-title">{content?.works.title || 'Works'}</span>
          <motion.div className="wk-track" ref={trackRef} style={{ x }}>
            {content && groups.map((g) => <ReleaseCard key={g.release.id} release={g.release} songs={g.songs} content={content} onOpen={setActive} />)}
            {content && <MuseumCard content={content} />}
          </motion.div>
          <div className="wk-progress" aria-hidden="true">
            <motion.div className="wk-progress-fill" style={{ scaleX: scrollYProgress }} />
          </div>
          <motion.span className="wk-hint" style={{ opacity: hintOpacity }} aria-hidden="true">
            Keep scrolling
          </motion.span>
        </div>
      </div>
      <AnimatePresence>
        {active && content && <TrackDetail key={active.slug} song={active} content={content} onClose={() => setActive(null)} />}
      </AnimatePresence>
    </section>
  )
}
