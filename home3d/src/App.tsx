import { useEffect, useRef, type MouseEvent } from 'react'
import { motion, useScroll, useTransform, type MotionValue } from 'framer-motion'
import Stage from './scene/Stage'
import Resume from './ui/Resume'
import Works from './ui/Works'
import LoadingScreen from './ui/LoadingScreen'
import { useStore } from './store'
import { loadContent, MUSEUM } from './data/content'
import { hangDoors } from './ui/door'
import { PALETTE } from './palette'

const TOUCH = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches === true

function Hero({ cueOpacity }: { cueOpacity: MotionValue<number> }) {
  const content = useStore((s) => s.content)
  const aboutRef = useRef(null)
  // the about block starts to fade when its top reaches 60% of the viewport, gone by 30%
  const { scrollYProgress } = useScroll({ target: aboutRef, offset: ['start 0.6', 'start start'] })
  const blur = useTransform(scrollYProgress, [0, 0.5], ['blur(0px)', 'blur(16px)'])
  const opacity = useTransform(scrollYProgress, [0, 0.5], [1, 0])
  const titleY = useTransform(scrollYProgress, [0, 1], [0, -96])
  const bodyY = useTransform(scrollYProgress, [0, 1], [0, -52])
  const titleSpacing = useTransform(scrollYProgress, [0, 1], ['0.01em', '0.42em'])
  const home = content?.home || {}
  return (
    <section className="hero">
      <motion.div className="about" ref={aboutRef} style={{ filter: blur, opacity }}>
        <div className="about-intro">
          <motion.h1 className="about-title" style={{ y: titleY, letterSpacing: titleSpacing }}>
            {home.title || "i'm khang"}
          </motion.h1>
          {home.intro && (
            <motion.p className="about-body" style={{ y: bodyY }}>
              {home.intro}
            </motion.p>
          )}
        </div>
      </motion.div>
      <motion.div className="scroll-cue" style={{ opacity: cueOpacity }} aria-hidden="true">
        <span className="scroll-cue-label">{home.note || 'scroll'}</span>
        <span className="scroll-cue-track">
          <span className="scroll-cue-dot" />
        </span>
      </motion.div>
    </section>
  )
}

function HeroChrome({ opacity }: { opacity: MotionValue<number> }) {
  const site = useStore((s) => s.content?.site)
  const home = useStore((s) => s.content?.home)
  return (
    <motion.div className="hero-chrome" style={{ opacity }} aria-hidden="true">
      <div className="hero-frame" />
      <span className="hero-mark tl">+</span>
      <span className="hero-mark tr">+</span>
      <span className="hero-mark bl">+</span>
      <span className="hero-mark br">+</span>
      <div className="hero-meta hm-tl">
        <span>{site?.tagline || 'artist, producer, engineer'}</span>
      </div>
      <div className="hero-meta hm-bl">Hip hop · Indie · Experimental</div>
      <div className="hero-meta hm-br">
        <span>{home?.dragNote || 'drag to turn me'}</span>
        <span className="hm-far">{TOUCH ? home?.zoomNoteTouch || 'pinch to get closer' : home?.zoomNote || 'scroll up or pinch to get closer'}</span>
        <span className="hm-near">{TOUCH ? home?.zoomOutNoteTouch || 'swipe up to step back' : home?.zoomOutNote || 'scroll down to step back'}</span>
      </div>
      <div className="hero-meta hm-right">Released as {site?.releasedAs || 'Khuc Phang'}</div>
    </motion.div>
  )
}

// already here: back up to him instead of loading the page again
const toTop = (e: MouseEvent) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey) return
  e.preventDefault()
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

// the same menu as in the museum (new-site/index.html), in the same place
function Nav() {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    // on the first screen nothing passes under the menu
    const set = () => ref.current?.style.setProperty('--under-menu', window.scrollY > window.innerHeight * 0.45 ? '1' : '0')
    set()
    window.addEventListener('scroll', set, { passive: true })
    return () => window.removeEventListener('scroll', set)
  }, [])
  return (
    <header className="site-nav" ref={ref}>
      <a className="site-nav-mark" href="./" aria-label="khxngLX, home" onClick={toTop}>
        khxngLX
      </a>
      <nav className="site-nav-links" aria-label="Main">
        <a href="./" aria-current="page" onClick={toTop}>
          About
        </a>
        <a href={MUSEUM}>Works</a>
      </nav>
    </header>
  )
}

export default function App() {
  useEffect(hangDoors, [])
  const setContent = useStore((s) => s.setContent)
  useEffect(() => {
    loadContent()
      .then(setContent)
      .catch((e) => console.error(e))
  }, [setContent])

  const { scrollY } = useScroll()
  // works section: darken the 3D as the gallery slides up
  const worksRef = useRef(null)
  const { scrollYProgress: worksProgress } = useScroll({ target: worksRef, offset: ['start end', 'start center'] })
  const fogBg = useTransform(worksProgress, [0, 1], [`rgba(${PALETTE.scrim}, 0)`, `rgba(${PALETTE.scrim}, 0.41)`])
  // shade behind the résumé text once the first screen is gone
  const scrimOpacity = useTransform(scrollY, [0, 520], [0, 0.4])
  const cueOpacity = useTransform(scrollY, [0, 160], [1, 0])
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800
  const railOpacity = useTransform(scrollY, [vh * 0.5, vh * 1.1], [0, 1])
  const heroChromeOpacity = useTransform(scrollY, [0, 280], [1, 0])

  return (
    <>
      <LoadingScreen />

      <div className="scene-bg">
        <Stage />
      </div>

      <motion.div className="scrim" style={{ opacity: scrimOpacity }} aria-hidden="true" />
      <motion.div className="stage-fog" style={{ background: fogBg }} aria-hidden="true" />
      <motion.div className="glass-rail" style={{ opacity: railOpacity }} aria-hidden="true" />

      <HeroChrome opacity={heroChromeOpacity} />
      <Nav />

      <main className="content">
        <Hero cueOpacity={cueOpacity} />
        <Resume />
        <Works innerRef={worksRef} />
      </main>
    </>
  )
}
