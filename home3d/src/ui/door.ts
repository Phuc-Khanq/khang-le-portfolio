import { useStore } from '../store'

// The way into the museum: an arch of its dark, lit round the edge like a niche in there, opens over the page and one walks through it. The museum starts in
// the same dark (new-site/index.html reads what is left in sessionStorage) and its camera takes the last steps.
// The way back is new-site/src/door.js.
const WALK = 760 // ms, as long as the arch takes to fill the screen (styles.css)

const plain = (e: MouseEvent) => e.button === 0 && !e.defaultPrevented && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey

export function hangDoors() {
  const close = () => document.querySelectorAll('.door').forEach((d) => d.remove())
  const onClick = (e: MouseEvent) => {
    const a = (e.target as Element)?.closest?.('a')
    if (!a || a.target === '_blank' || !/^works\.html/.test(a.getAttribute('href') || '') || !plain(e)) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return // the link simply works
    e.preventDefault()
    if (document.querySelector('.door')) return
    const door = document.createElement('div')
    door.className = 'door to-museum'
    door.innerHTML = '<i></i>'
    document.body.append(door)
    try {
      sessionStorage.setItem('door', 'museum')
    } catch {
      // no storage: the museum just opens
    }
    window.setTimeout(() => (location.href = a.href), WALK)
    window.setTimeout(close, 9000) // the museum did not come: give the page back
  }
  // the browser's Back brings this page back as it was left, door and all
  const onShow = (e: PageTransitionEvent) => e.persisted && close()
  document.addEventListener('click', onClick)
  window.addEventListener('pageshow', onShow)
  // once he is on screen and the line is free, fetch the museum in advance (only the merged site has one)
  const stop = useStore.subscribe((s) => {
    if (s.stage !== 'live' || document.documentElement.dataset.site !== 'merged') return
    stop()
    const saving = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
    if (saving) return
    window.setTimeout(() => {
      for (const href of ['works.js', 'works.css']) {
        const l = document.createElement('link')
        l.rel = 'prefetch'
        l.href = href
        document.head.append(l)
      }
    }, 2500)
  })
  return () => {
    stop()
    document.removeEventListener('click', onClick)
    window.removeEventListener('pageshow', onShow)
  }
}
