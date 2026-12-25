import { useEffect, useMemo, useRef, type MutableRefObject } from 'react'
import { useThree } from '@react-three/fiber'
import { SoftShadows } from '@react-three/drei'
import * as THREE from 'three'

// A portrait studio around him: a big soft key light in front to the right, a wide weak fill on the
// left, two tall strips behind him that draw the edges, a soft light overhead and a little bounce from
// the floor. The same lights are used twice: as glowing panels that every surface reflects (skin,
// cloth, hair, silver, glasses, eyes), and as real lights that model the form and cast the shadow.
//
// The studio stands still in front of the viewer and he turns in it: Scene.tsx turns `rig` (and the
// reflections with it) to wherever the camera stands, so light travels over him as he is dragged.

interface Panel {
  az: number // degrees around him, 0 = the viewer's side, positive = the viewer's right
  el: number // degrees above eye level
  w: number // size, at distance 6
  h: number
  power: number
  color: string
}

const PANELS: Panel[] = [
  { az: 40, el: 34, w: 5.2, h: 5.2, power: 11, color: '#fff6ee' }, // key
  { az: -52, el: 8, w: 6.4, h: 6, power: 2.1, color: '#f0f4ff' }, // fill
  { az: 142, el: 22, w: 1.7, h: 6.5, power: 8, color: '#ffffff' }, // edge, right
  { az: -140, el: 18, w: 1.7, h: 6.5, power: 7, color: '#eef3ff' }, // edge, left
  { az: 0, el: 88, w: 5, h: 4, power: 3.4, color: '#ffffff' }, // overhead
]

const KEY = { intensity: 2.05, color: '#fff3e8' }
const EDGE = { intensity: 1.7 }

const dirOf = (az: number, el: number, r = 1) => {
  const a = THREE.MathUtils.degToRad(az)
  const e = THREE.MathUtils.degToRad(el)
  return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)).multiplyScalar(r)
}

// The room the surfaces reflect: dark walls, a paler floor, and the glowing panels.
function buildRoom() {
  const room = new THREE.Scene()
  const walls = new THREE.Mesh(
    new THREE.SphereGeometry(20, 48, 32),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: 'varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      // brighter low (bounce from the floor) and in front, darker behind and above
      fragmentShader:
        'varying vec3 d; void main() { vec3 n = normalize(d); float up = n.y * 0.5 + 0.5; float front = n.z * 0.5 + 0.5; float v = mix(0.34, 0.12, smoothstep(0.15, 0.6, up)) + 0.10 * front; gl_FragColor = vec4(vec3(v) * vec3(1.0, 0.985, 0.965), 1.0); }',
    })
  )
  room.add(walls)
  for (const p of PANELS) {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(p.w, p.h),
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: false,
        uniforms: { c: { value: new THREE.Color(p.color).multiplyScalar(p.power) } },
        vertexShader: 'varying vec2 u; void main() { u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        // a softbox: brightest in the middle, fading a little to a clean edge
        fragmentShader:
          'uniform vec3 c; varying vec2 u; void main() { vec2 q = abs(u - 0.5) * 2.0; float e = smoothstep(1.0, 0.9, q.x) * smoothstep(1.0, 0.9, q.y); float f = 1.0 - 0.35 * dot(q, q) * 0.5; gl_FragColor = vec4(c * f, e); }',
      })
    )
    m.position.copy(dirOf(p.az, p.el, 6))
    m.lookAt(0, 0, 0)
    room.add(m)
  }
  return room
}

export interface StudioRig {
  group: THREE.Group | null
  room: THREE.Texture | null // what surfaces reflect, for the few that need their own strength
}

export default function Studio({ rig, light }: { rig: MutableRefObject<StudioRig>; light: boolean }) {
  const scene = useThree((s) => s.scene)
  const gl = useThree((s) => s.gl)
  const key = useRef<THREE.DirectionalLight>(null)
  const target = useMemo(() => new THREE.Object3D(), [])

  const texture = useMemo(() => {
    const pmrem = new THREE.PMREMGenerator(gl)
    const room = buildRoom()
    const tex = pmrem.fromScene(room, 0.012).texture
    room.traverse((o: any) => {
      if (o.isMesh) {
        o.geometry.dispose()
        o.material.dispose()
      }
    })
    pmrem.dispose()
    return tex
  }, [gl])

  useEffect(() => {
    const r = rig.current
    scene.environment = texture
    scene.environmentIntensity = 0.8
    r.room = texture
    return () => {
      scene.environment = null
      r.room = null
    }
  }, [scene, texture, rig])

  // the lights look at his neck, in the middle of what the shadow has to cover
  const HEAD: [number, number, number] = [0, 1.0, -1.0]
  const [k, r, l] = PANELS.filter((_, i) => i === 0 || i === 2 || i === 3).map((p) => dirOf(p.az, p.el, 9))

  return (
    <>
      {!light && <SoftShadows size={34} samples={18} focus={0} />}
      <group
        position={HEAD}
        ref={(g) => {
          rig.current.group = g
        }}
      >
        <primitive object={target} />
        <directionalLight
          ref={key}
          target={target}
          position={k}
          intensity={KEY.intensity}
          color={KEY.color}
          castShadow
          shadow-mapSize={light ? [1024, 1024] : [2048, 2048]}
          shadow-bias={-0.0006}
          shadow-normalBias={0.012}
          shadow-radius={light ? 5 : 1}
        >
          <orthographicCamera attach="shadow-camera" args={[-2.6, 2.6, 2.5, -3.6, 1, 18]} />
        </directionalLight>
        <directionalLight target={target} position={r} intensity={EDGE.intensity} color={PANELS[2].color} />
        <directionalLight target={target} position={l} intensity={EDGE.intensity} color={PANELS[3].color} />
      </group>
    </>
  )
}
