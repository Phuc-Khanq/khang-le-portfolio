import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useStore } from '../store'

// How many dots the 3D is drawn with. It starts at up to twice the screen's own (at most about 4K in all),
// so edges and fine detail are averaged from four dots each. If the graphics card cannot keep up, it steps
// down until it can; if stepping down does not help (a screen that only runs at 30, say), it goes back.
const MOST = 3840 * 2160
const SLOW = 1 / 48 // seconds per frame that count as too slow

export default function Sharpness({ touch }: { touch: boolean }) {
  const setDpr = useThree((s) => s.setDpr)
  const size = useThree((s) => s.size)
  const own = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1
  const t = useRef({ share: 1, times: [] as number[], wait: 1.5, before: 0, last: 0.75, done: false })

  const full = Math.min(touch ? Math.min(own, 2) : 2, Math.sqrt(MOST / Math.max(1, size.width * size.height)))
  const least = Math.min(1, own)
  useEffect(() => {
    setDpr(Math.max(least, full * t.current.share))
  }, [full, least, setDpr])

  useFrame((state, dt) => {
    const q = t.current
    // the canvas falls back to the screen's own resolution whenever it is resized or drawn anew: hold on to ours
    const want = Math.max(least, full * q.share)
    if (Math.abs(state.viewport.dpr - want) > 0.01) setDpr(want)
    if (q.done || dt > 3 || document.hidden) return // a tab that was away, not a slow frame
    if (useStore.getState().stage !== 'live') return // unpacking the model is slow on any machine: judge after it
    if (q.wait > 0) {
      q.wait -= dt
      return
    }
    // 40 frames, or on a very slow machine as many as fit in a second and a half
    q.times.push(dt)
    if (q.times.length < 40 && (q.times.length < 4 || q.times.reduce((a, b) => a + b, 0) < 1.5)) return
    const mid = [...q.times].sort((a, b) => a - b)[q.times.length >> 1]
    q.times = []
    if (q.before && mid > q.before * 0.9 && mid < 1 / 24) {
      q.share = Math.min(1, q.share / q.last) // that step gained nothing
      q.done = true
    } else if (mid > SLOW && full * q.share > least) {
      q.before = mid
      q.last = Math.min(0.75, Math.max(0.4, Math.sqrt(SLOW / mid))) // the slower, the bigger the step
      q.share = Math.max(q.share * q.last, least / full)
    } else {
      q.before = 0
      q.wait = 4 // look again now and then: close-ups cost more
      return
    }
    q.wait = 0.5
    setDpr(Math.max(least, full * q.share))
  })
  return null
}
