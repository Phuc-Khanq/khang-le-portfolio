import { Component, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Canvas } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import Scene, { MODEL } from './Scene'
import { PALETTE } from '../palette'
import { useStore } from '../store'

// The 3D, and what happens when it does not work out. Nothing that goes wrong in here may take the text, the
// songs and the links down with it:
//   the model does not arrive     his still picture, and up to four more tries, each a little later
//   it is slow                    after a while his picture and the text, the 3D fades in when it is ready
//   the graphics card drops out   (phones do this in the background) picture, and a fresh start at once
//   no 3D on this device          his picture for good
const LATER = [900, 3000, 8000, 20000] // ms before each new try
const PATIENCE = 6000 // ms with only the loading ring

const small = typeof window !== 'undefined' && window.innerWidth <= 640
const STILL = `${import.meta.env.BASE_URL}models/still-${small ? 'phone' : 'laptop'}.webp`

function has3D() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2')
    gl?.getExtension('WEBGL_lose_context')?.loseContext() // browsers allow only a few at a time
    return !!gl
  } catch {
    return false
  }
}

class Net extends Component<{ onFall: (e: Error) => void; children: ReactNode }, { fell: boolean }> {
  state = { fell: false }
  static getDerivedStateFromError() {
    return { fell: true }
  }
  componentDidCatch(e: Error) {
    this.props.onFall(e)
  }
  render() {
    return this.state.fell ? null : this.props.children
  }
}

export default function Stage() {
  const stage = useStore((s) => s.stage)
  const setStage = useStore((s) => s.setStage)
  const [able] = useState(has3D)
  const [round, setRound] = useState(0) // every try gets a canvas of its own
  const [on, setOn] = useState(able)
  const now = useRef(0) // the round that counts; an older canvas may still report its end
  const falls = useRef(0)
  const timer = useRef(0)

  const fall = useCallback(
    (from: number, why: string, model: boolean) => {
      if (from !== now.current) return
      now.current = from + 1
      const wait = model ? LATER[falls.current] : falls.current < LATER.length ? 500 : undefined
      falls.current++
      console.warn(`3D stopped (${why})`, wait === undefined ? 'showing the still picture' : `trying again in ${wait} ms`)
      setOn(false)
      setStage(wait === undefined ? 'never' : 'still')
      if (wait === undefined) return
      timer.current = window.setTimeout(() => {
        if (model) useGLTF.clear(MODEL) // it remembers the failure otherwise
        setRound(from + 1)
        setOn(true)
      }, wait)
    },
    [setStage]
  )

  useEffect(() => {
    if (!able) setStage('never')
    const slow = window.setTimeout(() => {
      if (useStore.getState().stage === 'wait') setStage('still')
    }, PATIENCE)
    return () => {
      clearTimeout(slow)
      clearTimeout(timer.current)
    }
  }, [able, setStage])

  // the picture stays under the 3D until that has faded in
  const [picture, setPicture] = useState(false)
  useEffect(() => {
    document.documentElement.classList.toggle('no-3d', stage === 'never')
    if (stage === 'still' || stage === 'never') setPicture(true)
    if (stage !== 'live') return
    const t = window.setTimeout(() => setPicture(false), 900)
    return () => clearTimeout(t)
  }, [stage])

  // the résumé normally takes its order from the model; without one, from content.json
  const content = useStore((s) => s.content)
  const stops = useStore((s) => s.stops)
  const setStops = useStore((s) => s.setStops)
  useEffect(() => {
    if ((stage === 'still' || stage === 'never') && !stops.length && content)
      setStops(content.stickers.filter((s) => s.stop !== false).map((s) => s.id))
  }, [stage, stops, content, setStops])

  return (
    <>
      {picture && <img className="stage-still" src={STILL} alt="" />}
      {on && (
        <div className={`stage-live${stage === 'live' ? ' is-on' : ''}`} key={round}>
          <Net onFall={(e) => fall(round, e.message, true)}>
            <Canvas
              shadows={{ type: THREE.PCFShadowMap }}
              dpr={[1, 2]} // Sharpness.tsx takes over from here
              camera={{ position: [0, 5, 19], fov: 39, near: 0.1, far: 500 }}
              gl={{ antialias: false, stencil: false, depth: true, toneMapping: THREE.ACESFilmicToneMapping }}
              onCreated={({ gl }) => {
                gl.domElement.addEventListener('webglcontextlost', (e) => {
                  e.preventDefault()
                  fall(round, 'graphics card', false)
                })
              }}
            >
              <color attach="background" args={[PALETTE.top]} />
              <Suspense fallback={null}>
                <Scene
                  onDrawn={() => {
                    setStage('live')
                    window.setTimeout(() => {
                      if (now.current === round) falls.current = 0 // it holds: forget earlier trouble
                    }, 30000)
                  }}
                />
              </Suspense>
            </Canvas>
          </Net>
        </div>
      )}
    </>
  )
}
