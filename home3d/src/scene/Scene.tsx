import { Suspense, useMemo, useRef, useEffect, type MutableRefObject } from 'react'
import { useThree, useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { EffectComposer, Bloom, DepthOfField, SMAA, ToneMapping } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import * as THREE from 'three'
import Studio, { type StudioRig } from './Studio'
import Sharpness from './Sharpness'
import { FRAMES_PER_NODE, focusName } from '../data/focusPoints'
import { useStore } from '../store'
import { STICKER_FONTS, drawSticker, loadStickerImages } from '../stickers/art'
import { PALETTE } from '../palette'


const WORKS_ENTRANCE = 50 // frames the works gallery takes to slide up over the scene
const FPS = 24 // every clip shares one 24 fps timeline; the camera clip's length is read at runtime
const NODE_LINE = 0.3 // a résumé entry locks in when its top reaches 30% down the viewport
const NODE_LINE_PHONE = 0.5 // on phones the card locks in lower, so the sticker has the top half to itself
const UP = new THREE.Vector3(0, 1, 0)
const PHONE_MAX = 640 // the css breakpoint where the résumé text becomes a card over the scene

// phones and tablets: smaller shadow map, simpler soft edge
const LIGHT = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches === true
// phones and tablets get a lighter copy of the model (tools/web-models.mjs)
export const MODEL = `${import.meta.env.BASE_URL}models/${LIGHT ? 'me-phone' : 'me-laptop'}.glb`
useGLTF.preload(MODEL)

// Gradient sphere around the camera. The glb camera is narrow (~23°), so it only sees a band of
// the gradient; "steep" stretches that band into a full top-to-bottom fade.
function GradientBackground() {
  const { top, bottom } = PALETTE
  const steep = 1.4

  const uniforms = useMemo(
    () => ({
      uTop: { value: new THREE.Color() },
      uBottom: { value: new THREE.Color() },
      uSteep: { value: 1 },
    }),
    []
  )
  uniforms.uTop.value.set(top)
  uniforms.uBottom.value.set(bottom)
  uniforms.uSteep.value = steep

  return (
    <mesh scale={100}>
      <sphereGeometry args={[1, 32, 32]} />
      <shaderMaterial
        side={THREE.BackSide}
        depthWrite={false}
        uniforms={uniforms}
        vertexShader={/* glsl */ `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `}
        fragmentShader={/* glsl */ `
          uniform vec3 uTop;
          uniform vec3 uBottom;
          uniform float uSteep;
          varying vec3 vDir;
          void main() {
            float t = clamp(vDir.y * uSteep * 0.5 + 0.5, 0.0, 1.0);
            // the finishing step takes 0.04 off every tone; the backdrop keeps its own colours
            gl_FragColor = vec4(mix(uBottom, uTop, t) + 0.04, 1.0);
          }
        `}
      />
    </mesh>
  )
}

// Detail finer than any texture of the whole model could hold: a small repeating tile (blender/detail_tiles.py)
// laid over the surface from the three sides, so it needs no layout and stays sharp however close one comes.
// size: tiles per model unit; depth: how strongly it leans the surface; colour: what it does to the colour.
const FINE: Record<string, { size: number; depth: number; colour: string }> = {
  knit: { size: 15, depth: 0.85, colour: 'diffuseColor.rgb *= 0.62 + 0.62 * fineHigh;' },
  skin: { size: 8, depth: 0.2, colour: 'diffuseColor.rgb *= mix(vec3(1.0), vec3(0.955, 0.93, 0.92), (1.0 - fineHigh) * 0.55);' },
}
const FINE_GLSL = `
uniform sampler2D fineMap;
uniform mat3 normalMatrix;
varying vec3 vAt;
varying vec3 vFace;
vec3 fineLean = vec3(0.0);
float fineHigh = 0.5;
void fineLook(float size) {
  vec3 w = pow(abs(normalize(vFace)), vec3(5.0));
  w /= w.x + w.y + w.z;
  vec3 a = texture2D(fineMap, vAt.zy * size).xyz;
  vec3 b = texture2D(fineMap, vAt.xz * size).xyz;
  vec3 c = texture2D(fineMap, vAt.xy * size).xyz;
  vec2 la = a.xy * 2.0 - 1.0, lb = b.xy * 2.0 - 1.0, lc = c.xy * 2.0 - 1.0;
  fineLean = w.x * vec3(0.0, la.y, la.x) + w.y * vec3(lb.x, 0.0, lb.y) + w.z * vec3(lc.x, lc.y, 0.0);
  fineHigh = dot(w, vec3(a.z, b.z, c.z));
}`
// Light goes a little way into enamel, so the gaps between teeth turn warm, not black; polished metal
// carries the room's reflections into its corners.
const OPEN: Record<string, string> = {
  teeth: `reflectedLight.indirectDiffuse *= mix(vec3(0.95, 0.72, 0.58), vec3(1.0), open);
        open = mix(1.0, open, 0.52);`,
  metal: 'open = mix(1.0, open, 0.4);',
}
// cotton is hairy: a little light catches in the fuzz where the cloth turns away
const KNIT_FUZZ = `float turnAway = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
        reflectedLight.indirectDiffuse += vec3(0.030, 0.031, 0.034) * pow(turnAway, 3.0) * open;`

const tiles: Record<string, THREE.Texture> = {}
function fineTile(kind: string) {
  if (!tiles[kind]) {
    const t = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}textures/${kind}${LIGHT ? '-phone' : ''}.webp`)
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.anisotropy = 8
    tiles[kind] = t
  }
  return tiles[kind]
}

// How a surface of the model answers the studio. The model carries its own soft shading (how open each
// point is to the room, baked in Blender) as a vertex colour: it dims the room light fully and the lamps
// a little, the way creases, the inside of the hood and the roots of the hair do.
function softShading(m: any) {
  if (m.userData.soft) return
  m.userData.soft = true
  m.vertexColors = true
  const skin = m.name === 'body' || m.name === 'skin-patch'
  const kind = skin ? 'skin' : /^cloth/.test(m.name) ? 'knit' : m.name === 'teeth' ? 'teeth' : /^(grill|silver)/.test(m.name) ? 'metal' : ''
  m.onBeforeCompile = (sh: any) => {
    if (FINE[kind]) {
      sh.uniforms.fineMap = { value: fineTile(kind) }
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vAt;\nvarying vec3 vFace;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;\nvFace = normal;')
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\n${FINE_GLSL}`)
        .replace('#include <map_fragment>', `#include <map_fragment>\nfineLook(${FINE[kind].size.toFixed(1)});\n${FINE[kind].colour}`)
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>\nnormal = normalize(normal + normalMatrix * fineLean * ${FINE[kind].depth.toFixed(2)});`
        )
    }
    sh.fragmentShader = sh.fragmentShader
      // his skin was painted under an orange light: cool what is that warm, leave teeth and strings alone
      .replace(
        '#include <color_fragment>',
        skin
          ? `float warm = smoothstep(0.3, 0.6, (diffuseColor.r - diffuseColor.b) / max(diffuseColor.r, 0.001));
        diffuseColor.rgb *= mix(vec3(1.05), vec3(1.03, 1.13, 1.36), warm);`
          : ''
      )
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
        float open = vColor.r;
        ${OPEN[kind] || ''}
        reflectedLight.indirectDiffuse *= open;
        reflectedLight.indirectSpecular *= open * open;
        reflectedLight.directDiffuse *= mix(1.0, open, 0.45);
        reflectedLight.directSpecular *= mix(1.0, open, 0.7);
        ${kind === 'knit' ? KNIT_FUZZ : ''}
        ${skin ? 'reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(0.3)); reflectedLight.indirectSpecular = min(reflectedLight.indirectSpecular, vec3(0.25));' : ''}`
      )
  }
  m.customProgramCacheKey = () => `soft-shading-${kind}`
  m.needsUpdate = true
}

// The generated surfaces were painted for one flat light; under a studio they need a little sheen back.
function studioSurface(m: any) {
  if (/^cloth/.test(m.name)) {
    m.roughness = 0.82
    m.roughnessMap = null
  } else if (m.name === 'hair') {
    m.color.setRGB(1.35, 1.32, 1.32)
    m.roughness = 0.66
  } else if (m.name === 'teeth') {
    m.color.setRGB(1.04, 1.09, 1.24) // the key light is warm; teeth still read as white
  } else if (m.name === 'grill-brushed') {
    // the darkened field that lets the engraving read; paler on a phone, where that contrast would only flicker
    m.color.setRGB(...((LIGHT ? [0.46, 0.46, 0.49] : [0.2, 0.2, 0.22]) as [number, number, number]))
  }
  for (const t of [m.map, m.normalMap]) if (t) t.anisotropy = 8 // sharp where a surface turns away
}

// The glasses' glass: nothing of its own, only what it reflects, laid over what is behind it.
function lensMaterial() {
  return new THREE.MeshStandardMaterial({
    name: 'glass',
    color: '#000000',
    roughness: 0.04,
    metalness: 0,
    envMapIntensity: 0.11,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.FrontSide,
  })
}

// Redraw every sticker decal from content.json, so text edits show without rebuilding the model.
// The decals in the glb are square; the art is drawn square-padded, so any aspect fits.
function useLiveStickers(stickers: any[]) {
  const content = useStore((s) => s.content)
  const gl = useThree((s) => s.gl)
  useEffect(() => {
    if (!content || !stickers.length) return
    let cancelled = false
    const textures: THREE.Texture[] = []
    const draw = (images: Awaited<ReturnType<typeof loadStickerImages>>) => {
      if (cancelled) return
      const byId = new Map(content.stickers.map((s) => [s.id, s]))
      for (const mesh of stickers) {
        const st = byId.get(mesh.name.replace(/^sticker-/, ''))
        if (!st) continue
        const { canvas } = drawSticker(st, content, images)
        const tex = new THREE.CanvasTexture(canvas)
        tex.colorSpace = THREE.SRGBColorSpace
        tex.anisotropy = gl.capabilities.getMaxAnisotropy()
        tex.flipY = false // glTF UVs
        textures.push(tex)
        const m = mesh.material
        m.map = tex
        m.needsUpdate = true
      }
    }
    ;(async () => {
      const images = await loadStickerImages(content)
      const fonts = Promise.all(STICKER_FONTS.map((f) => document.fonts?.load(f))).catch(() => [])
      const late = await Promise.race([fonts.then(() => false), new Promise<boolean>((ok) => setTimeout(() => ok(true), 4000))])
      draw(images)
      if (late) {
        await fonts // a slow line: once more when the letters are here
        draw(images)
      }
    })()
    return () => {
      cancelled = true
      textures.forEach((t) => t.dispose())
    }
  }, [content, stickers, gl])
}

// me.glb: the character, the camera clip scrubbed by scroll, auto-focus and the eye that follows the pointer
function Man2({
  focusRef,
  frameRef,
  resumeFramesRef,
  dofBokehRef,
  dofRangeRef,
  rig,
}: {
  focusRef: MutableRefObject<THREE.Vector3>
  frameRef: MutableRefObject<number>
  resumeFramesRef: MutableRefObject<number>
  dofBokehRef: MutableRefObject<number>
  dofRangeRef: MutableRefObject<number>
  rig: MutableRefObject<StudioRig>
}) {
  const posX = 0
  const posY = 0.4
  const posZ = -0.7
  const scale = 2.25
  const rotationY = 0

  // mobilePullback: on touch screens the camera backs away from the focus point by this factor
  // mobileTimelineShift: on touch screens wider than a phone the résumé framing slides sideways
  //   (share of the view distance)
  // phoneStop: on phones each stop puts its sticker at this place on screen (-1..1, y up), above the
  //   card, at this distance factor
  // laptopFirst / laptopStop: with a mouse the camera comes closer by this factor (smaller = closer);
  //   firstEyeY is where the eyes sit on the first screen (-1..1, y up)
  const cam = {
    damping: 0.1,
    dwell: 0.35,
    parallax: 4,
    parallaxEase: 0.1,
    mobilePullback: 1.2,
    mobileTimelineShift: 0.12,
    phoneStop: { x: 0, y: 0.5, pull: 1.02 },
    laptopFirst: { pull: 0.77, eyeY: 0.255 },
    touchFirst: { eyeY: 0.285 }, // of the part of the 3D one can see: the browser's bars cover some of it
    laptopStop: 0.88,
    // dragging on the first screen: how far down and up the camera may go (radians), how fast a spin
    // dies out, how far behind the face the turning axis runs (model units)
    turnDown: -0.2,
    turnUp: 0.42,
    turnDrag: 0.06,
    turnMax: 5,
    turnAxis: 0.42,
    // zoom on the first screen: how close, and how much one notch of the wheel does
    zoomMax: 3.6,
    zoomStep: 0.0017,
  }

  const eye = {
    enabled: true,
    gain: 3,
    maxYaw: 15,
    maxPitch: 8,
    invertX: false,
    invertY: false,
    smooth: 0.44,
    crossEye: 30,
    crossRadius: 0.25,
    // hard limits, so the iris never rolls out of the eye opening
    yawLimit: 22,
    pitchLimit: 10,
  }

  const get = useThree((s) => s.get)
  const setStops = useStore((s) => s.setStops)
  const { scene, animations } = useGLTF(MODEL)

  // clone the model; collect the eyes, the focus points, the glb camera and the sticker decals
  const { model, eyes, points, startPoint, glbCam, focusNode, dof, stickers, glints, own } = useMemo(() => {
    const clone = scene.clone(true)
    const eyes: any[] = []
    const pmap: Record<string, any> = {}
    const stickers: any[] = []
    const glints: any[] = []
    const own: any[] = [] // materials that reflect the room at a strength of their own
    let startPoint: any = null
    let glbCam: any = null
    let focusNode: any = null
    clone.traverse((o: any) => {
      if (o.isMesh) {
        o.castShadow = true
        o.receiveShadow = true
      }
      if (o.isCamera) glbCam = o
      if (o.name === 'focus-start' || o.name === 'focus-0') startPoint = o
      if (o.name === 'focus-works') focusNode = o
      if (/^focus-\d+$/.test(o.name)) pmap[o.name] = o
      if (o.name.startsWith('glint-')) glints.push(o)
      const seeThrough = o.isMesh && /^(lens|etch|shade|glint)-/.test(o.name)
      if (seeThrough) {
        // the glasses' lenses, the shadow under the upper lids and the catchlights: soft layers that
        // blend over what is behind them, never cast a shadow and never hide anything from the depth pass
        o.material = o.name.startsWith('lens-') ? lensMaterial() : o.material.clone()
        if (o.name.startsWith('lens-')) own.push(o.material)
        o.material.transparent = true
        o.material.alphaTest = 0
        o.material.depthWrite = false
        o.renderOrder = o.name.startsWith('lens-') ? 4 : o.name.startsWith('etch-') ? 3 : 2
        o.castShadow = false
        o.receiveShadow = false
      }
      if (o.isMesh && !seeThrough && !o.name.startsWith('sticker-')) {
        // the eye openings are cut out of the body texture: an alpha test, never a blend, so the
        // body still writes depth and sorts correctly against the eyeballs behind it
        const mats = Array.isArray(o.material) ? o.material : [o.material]
        mats.forEach((m: any) => {
          if (o.geometry.attributes.color) {
            softShading(m)
            studioSurface(m)
            if (/^grill/.test(m.name)) {
              m.envMapIntensity = 1.5
              own.push(m)
            }
          }
          if (m.transparent || m.alphaTest > 0) {
            m.transparent = false
            m.alphaTest = 0.5
            m.depthWrite = true
            m.needsUpdate = true
          }
        })
      }
      if (o.isMesh && o.name.startsWith('sticker-')) {
        // decals: own material per sticker, drawn over the skin without z-fighting
        o.material = o.material.clone()
        o.material.transparent = true
        o.material.depthWrite = false
        o.material.polygonOffset = true
        o.material.polygonOffsetFactor = -4
        o.renderOrder = 1
        o.castShadow = false
        stickers.push(o)
      }
      if (/eye/i.test(o.name)) {
        if (o.isMesh) {
          o.geometry.computeVertexNormals()
          const mats = Array.isArray(o.material) ? o.material : [o.material]
          mats.forEach((m: any) => {
            m.flatShading = false
            // a wet surface over the eye: it shows the softboxes, wherever he looks
            m.clearcoat = 1
            m.clearcoatRoughness = 0.06
            m.roughness = 0.5
            m.envMapIntensity = 0.7
            own.push(m)
            m.needsUpdate = true
          })
        }
        eyes.push({ obj: o, base: o.quaternion.clone(), x: o.position.x })
      }
    })
    // left-most eye sx=-1, right-most sx=+1 (for the cross-eyed look when the pointer is close)
    if (eyes.length > 1) {
      const xs = eyes.map((e) => e.x)
      const mid = (Math.min(...xs) + Math.max(...xs)) / 2
      eyes.forEach((e) => (e.sx = e.x < mid ? -1 : 1))
    } else {
      eyes.forEach((e) => (e.sx = 0))
    }
    const pts: any[] = []
    for (let k = 1; pmap[focusName(k)]; k++) pts.push(pmap[focusName(k)])
    const works = focusNode || pts[pts.length - 1] || null
    const start = startPoint || pts[0] || null
    // optional per-anchor depth of field (dofBokeh / dofFocusRange / dofEnabled in the node extras)
    const ud = (o: any): any => o?.userData ?? {}
    const hasDofParams = [...pts, start, works].some((o) => ud(o).dofBokeh !== undefined)
    const effBokeh = (o: any): number => (ud(o).dofEnabled === false ? 0 : (ud(o).dofBokeh ?? 0))
    const effRange = (o: any): number => ud(o).dofFocusRange ?? 0
    return {
      model: clone,
      eyes,
      points: pts,
      startPoint: start,
      glbCam,
      focusNode: works,
      stickers,
      own,
      glints: glints.map((o) => {
        // a catchlight sits on its eyeball; remember where, to slide it to where the key light reflects
        const eye = eyes.find((e) => e.obj.name.slice(-1) === o.name.slice(-1))
        const c = eye ? eye.obj.position.clone() : new THREE.Vector3()
        o.geometry.computeBoundingSphere()
        const from = o.geometry.boundingSphere.center.clone().sub(c).normalize()
        const rest = from.clone().sub(new THREE.Vector3(0.085, 0.1, 0)).normalize() // where the eye looks at rest
        return { obj: o, c, from, rest, eye }
      }),
      dof: {
        has: hasDofParams,
        bokeh: pts.map(effBokeh),
        range: pts.map(effRange),
        startBokeh: effBokeh(start),
        startRange: effRange(start),
        worksBokeh: effBokeh(works),
        worksRange: effRange(works),
      },
    }
  }, [scene])

  const M = points.length // résumé stops, from the glb
  const RESUME_FRAMES = M * FRAMES_PER_NODE
  resumeFramesRef.current = RESUME_FRAMES
  const pointNames = useMemo(() => points.map((_, i) => focusName(i + 1)), [points])

  // tell the résumé which stops exist, in camera order
  useEffect(() => {
    setStops(points.map((p: any, i: number) => p.userData?.sticker || focusName(i + 1)))
  }, [points, setStops])

  useLiveStickers(stickers)

  // the camera clip's length in frames, read from the glb
  const totalFrames = useMemo(() => {
    const clips: any[] = animations || []
    const camClip = clips.find((c: any) => c.name === 'CameraAction')
    const clip = camClip || (clips.length ? clips.reduce((a, b) => (b.duration > a.duration ? b : a)) : null)
    return clip ? Math.round(clip.duration * FPS) : RESUME_FRAMES + 2 * WORKS_ENTRANCE
  }, [animations, RESUME_FRAMES])

  // every clip on one mixer; each frame sets the time and updates by 0 (scrubbing, not playing)
  const mixer = useMemo(() => new THREE.AnimationMixer(model), [model])
  const actions = useRef<any[]>([])
  useEffect(() => {
    if (!animations || animations.length === 0) return
    mixer.stopAllAction()
    actions.current = animations.map((clip) => {
      const a = mixer.clipAction(clip)
      a.play()
      a.paused = true
      return { action: a, duration: clip.duration }
    })
    return () => {
      mixer.stopAllAction()
      actions.current = []
    }
  }, [mixer, animations])

  // first screen: drag to walk around him. yaw/pitch are where the camera stands (radians), v the spin
  // left over after letting go (radians per second, so it is the same on slow and fast screens). Touch turns him sideways only, so a vertical swipe still scrolls.
  const turn = useRef({ yaw: 0, pitch: 0, v: 0, on: false, id: -1, x: 0, y: 0, at: 0 })
  useEffect(() => {
    const t = turn.current
    const inReach = () => window.scrollY < window.innerHeight * 0.3
    const down = (e: PointerEvent) => {
      if (t.on || e.button !== 0 || !inReach() || (e.target as Element)?.closest?.('a, button, input')) return
      Object.assign(t, { on: true, id: e.pointerId, x: e.clientX, y: e.clientY, v: 0, at: e.timeStamp })
      document.documentElement.classList.add('is-turning')
      if (e.pointerType === 'mouse') e.preventDefault() // no text selection while dragging
    }
    const move = (e: PointerEvent) => {
      if (!t.on || e.pointerId !== t.id) return
      const touch = e.pointerType !== 'mouse'
      const k = THREE.MathUtils.degToRad(touch ? 0.62 : 0.36) // degrees per pixel
      const dx = (e.clientX - t.x) * k
      t.yaw -= dx
      const sec = Math.max(0.004, (e.timeStamp - t.at) / 1000)
      t.v = THREE.MathUtils.clamp(t.v * 0.6 - (dx / sec) * 0.4, -cam.turnMax, cam.turnMax)
      t.at = e.timeStamp
      if (!touch) t.pitch = THREE.MathUtils.clamp(t.pitch + (e.clientY - t.y) * k * 0.6, cam.turnDown, cam.turnUp)
      t.x = e.clientX
      t.y = e.clientY
    }
    const up = (e: PointerEvent) => {
      if (!t.on || e.pointerId !== t.id) return
      t.on = false
      if (e.timeStamp - t.at > 90) t.v = 0 // held still before letting go: he stays put
      document.documentElement.classList.remove('is-turning')
    }
    window.addEventListener('pointerdown', down)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      window.removeEventListener('pointerdown', down)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      document.documentElement.classList.remove('is-turning')
    }
  }, [cam.turnDown, cam.turnUp, cam.turnMax])

  // First screen: scrolling up comes closer (toward the pointer), scrolling down goes back out. Only once he
  // is at his normal size again does the page get the scroll back, and not in the middle of the same push:
  // what is left of that gesture is swallowed, the next one moves the page. z is the closeness now, to is
  // where it is going; x, y where the view centre has moved (in half screen heights at normal size).
  const zoom = useRef({ z: 1, to: 1, x: 0, y: 0, tx: 0, ty: 0, landed: 0, last: 0, held: false, rode: false })
  useEffect(() => {
    const q = zoom.current
    const root = document.documentElement
    const atTop = () => window.scrollY <= 1
    const inHero = (e: Event) => !(e.target as Element)?.closest?.('.site-nav, input, textarea')
    // go to closeness z, keeping what is under the point (nx, ny: -1..1 on screen) where it is
    const go = (z: number, nx: number, ny: number) => {
      const next = THREE.MathUtils.clamp(z, 1, cam.zoomMax)
      const a = 1 - 1 / q.to
      const b = 1 - 1 / next
      if (next > q.to) {
        const aspect = window.innerWidth / window.innerHeight
        q.tx = THREE.MathUtils.clamp(q.tx + nx * aspect * (b - a), -0.42, 0.42)
        q.ty = THREE.MathUtils.clamp(q.ty + ny * (b - a), -0.6, 0.62)
      } else if (a > 0) {
        q.tx *= b / a
        q.ty *= b / a
      }
      q.to = next < 1.004 ? 1 : next
      if (q.to === 1) q.tx = q.ty = 0
      root.classList.toggle('is-zoomed', q.to > 1)
    }
    const onWheel = (e: WheelEvent) => {
      const now = e.timeStamp
      const gap = now - q.last
      q.last = now
      if (!atTop()) q.rode = true
      if (!atTop() || !inHero(e)) return
      // the push that brought the page back to the top ends there; coming closer takes a new one
      if (q.rode && e.deltaY < 0 && gap < 160) return
      q.rode = false
      const dy = e.deltaY * (e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? window.innerHeight : 1)
      const nx = (e.clientX / window.innerWidth) * 2 - 1
      const ny = 1 - (e.clientY / window.innerHeight) * 2
      const k = e.ctrlKey ? 0.011 : cam.zoomStep // ctrl: two fingers pinching on a trackpad
      if (dy < 0 || q.to > 1) {
        e.preventDefault()
        go(q.to * Math.exp(-THREE.MathUtils.clamp(dy, -240, 240) * k), nx, ny)
        if (dy > 0 && q.to === 1) {
          q.held = true
          q.landed = now
        }
        return
      }
      if (e.ctrlKey) e.preventDefault()
      else if (q.held) {
        if (gap < 160 && now - q.landed < 1200) e.preventDefault()
        else q.held = false
      }
    }
    // two fingers on a touch screen; and one finger up or down while he is close
    let span = 0
    let start: { x: number; y: number; mode: string } | null = null
    const mid = (t: TouchList) => [
      ((t[0].clientX + t[1].clientX) / window.innerWidth) - 1,
      1 - (t[0].clientY + t[1].clientY) / window.innerHeight,
    ]
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)
    const onTouchStart = (e: TouchEvent) => {
      if (!atTop() || !inHero(e)) return
      if (e.touches.length === 2) {
        e.preventDefault()
        span = dist(e.touches)
        start = null
        turn.current.on = false
      } else if (e.touches.length === 1 && q.to > 1) {
        start = { x: e.touches[0].clientX, y: e.touches[0].clientY, mode: '' }
      }
    }
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && span > 0) {
        if (e.cancelable) e.preventDefault()
        const d = dist(e.touches)
        const [nx, ny] = mid(e.touches)
        go(q.to * (d / span), nx, ny)
        span = d
      } else if (start && e.touches.length === 1) {
        if (e.cancelable) e.preventDefault()
        const t = e.touches[0]
        const dx = t.clientX - start.x
        const dy = t.clientY - start.y
        if (!start.mode && Math.hypot(dx, dy) > 8) start.mode = Math.abs(dy) > Math.abs(dx) ? 'zoom' : 'turn'
        if (start.mode === 'zoom') {
          turn.current.on = false // this finger zooms, it does not turn him
          go(q.to * Math.exp(dy * 0.006), 0, 0.2)
          start.y = t.clientY
          start.x = t.clientX
        }
      }
    }
    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) span = 0
      if (e.touches.length === 0) start = null
    }
    const onKey = (e: KeyboardEvent) => {
      if (!atTop() || e.altKey || e.ctrlKey || e.metaKey) return
      if ((e.target as Element)?.closest?.('a, button, input, textarea')) return
      const near = ['+', '='].includes(e.key)
      const back = ['-', '_'].includes(e.key) || (q.to > 1 && ['ArrowDown', 'PageDown', ' ', 'Escape'].includes(e.key))
      if (!near && !back) return
      e.preventDefault()
      go(e.key === 'Escape' ? 1 : q.to * (near ? 1.35 : 1 / 1.35), 0, cam.laptopFirst.eyeY)
    }
    const onScroll = () => {
      if (window.scrollY > 4 && q.to > 1) go(1, 0, 0) // moved by the scroll bar or a link
    }
    window.addEventListener('wheel', onWheel, { passive: false })
    window.addEventListener('touchstart', onTouchStart, { passive: false })
    window.addEventListener('touchmove', onTouchMove, { passive: false })
    window.addEventListener('touchend', onTouchEnd)
    window.addEventListener('touchcancel', onTouchEnd)
    window.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('wheel', onWheel)
      window.removeEventListener('touchstart', onTouchStart)
      window.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('touchend', onTouchEnd)
      window.removeEventListener('touchcancel', onTouchEnd)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onScroll)
      root.classList.remove('is-zoomed')
    }
  }, [cam.zoomMax, cam.zoomStep, cam.laptopFirst.eyeY])

  // pointer, eased copy in smouse
  const mouse = useRef({ x: 0, y: 0 })
  const smouse = useRef({ x: 0, y: 0 })
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' && !turn.current.on) return
      mouse.current.x = (e.clientX / window.innerWidth) * 2 - 1
      mouse.current.y = -((e.clientY / window.innerHeight) * 2 - 1)
    }
    window.addEventListener('pointermove', onMove)
    return () => window.removeEventListener('pointermove', onMove)
  }, [])

  // touch screens and narrow windows: no pointer to follow, so the eye stays put
  const isMobile = useRef(
    typeof window !== 'undefined' &&
      (window.matchMedia?.('(pointer: coarse)').matches === true || window.innerWidth <= 640)
  )

  const anchorEls = useRef<any[] | null>(null)
  const galleryEl = useRef<any>(null)

  const frameSmooth = useRef(0)
  const posA = useRef(new THREE.Vector3())
  const posB = useRef(new THREE.Vector3())

  const tmpEuler = useRef(new THREE.Euler(0, 0, 0, 'YXZ'))
  const tmpQuat = useRef(new THREE.Quaternion())
  const desiredQuat = useRef(new THREE.Quaternion())
  const tmpVec = useRef(new THREE.Vector3())

  const camPos = useRef(new THREE.Vector3())
  const camQuat = useRef(new THREE.Quaternion())
  const camScl = useRef(new THREE.Vector3())
  const paraEuler = useRef(new THREE.Euler(0, 0, 0, 'YXZ'))
  const paraQuat = useRef(new THREE.Quaternion())
  const axis = useRef(new THREE.Vector3())
  const shown = useRef('')
  const seen = useRef(1)
  const gazeDir = useRef(new THREE.Vector3())
  const turnQuat = useRef(new THREE.Quaternion())

  useFrame((_, dt) => {
    const a = 1 - Math.pow(cam.damping, dt)

    const phone = window.innerWidth <= PHONE_MAX
    const nodeLine = phone ? NODE_LINE_PHONE : NODE_LINE

    // 1) where the reader is in the résumé, as a continuous index s:
    //    s = -1 on the first screen, 0 at the first entry, M-1 at the last
    if (!anchorEls.current || !anchorEls.current.every(Boolean)) {
      anchorEls.current = pointNames.map((n) => document.querySelector(`[data-point="${n}"]`))
    }
    const els = anchorEls.current
    // dwell: hold still near each entry and move in the middle of the scroll between two entries
    const d = THREE.MathUtils.clamp(cam.dwell, 0, 0.49)
    const dwell = (t: number) => {
      if (d <= 0) return t
      if (t < d) return 0
      if (t > 1 - d) return 1
      return THREE.MathUtils.smoothstep((t - d) / (1 - 2 * d), 0, 1)
    }
    let sTarget = THREE.MathUtils.clamp(frameSmooth.current / FRAMES_PER_NODE - 1, -1, M - 1)
    if (els && els.length === M && M > 0 && els.every(Boolean)) {
      const refLine = window.scrollY + window.innerHeight * nodeLine
      const tops = els.map((el: any) => el.getBoundingClientRect().top + window.scrollY)
      if (refLine <= tops[0]) {
        const heroScroll = Math.max(1, tops[0] - window.innerHeight * nodeLine)
        sTarget = -1 + dwell(THREE.MathUtils.clamp(window.scrollY / heroScroll, 0, 1))
      } else if (refLine >= tops[M - 1]) {
        sTarget = M - 1
      } else {
        for (let i = 0; i < M - 1; i++) {
          if (refLine <= tops[i + 1]) {
            const t = (refLine - tops[i]) / Math.max(1, tops[i + 1] - tops[i])
            sTarget = i + dwell(t)
            break
          }
        }
      }
    }
    // 2) target frame: résumé 0..RESUME_FRAMES, then the works entrance and the pan to the last frame
    let frameTarget = THREE.MathUtils.clamp((sTarget + 1) * FRAMES_PER_NODE, 0, RESUME_FRAMES)
    let inWorks = false
    if (!galleryEl.current) galleryEl.current = document.querySelector('.wk-gallery')
    if (galleryEl.current) {
      const ih = window.innerHeight
      const rectTop = galleryEl.current.getBoundingClientRect().top
      const range = Math.max(0, galleryEl.current.offsetHeight - ih)
      if (rectTop < ih) {
        inWorks = true
        const entranceEnd = Math.min(RESUME_FRAMES + WORKS_ENTRANCE, totalFrames)
        if (rectTop > 0) {
          const pA = THREE.MathUtils.clamp(1 - rectTop / ih, 0, 1)
          frameTarget = RESUME_FRAMES + (entranceEnd - RESUME_FRAMES) * pA
        } else {
          const scrolled = THREE.MathUtils.clamp(-rectTop, 0, range)
          const pB = THREE.MathUtils.clamp(scrolled / window.innerWidth, 0, 1)
          frameTarget = entranceEnd + (totalFrames - entranceEnd) * pB
        }
      }
    }
    // ease the frame in the résumé; follow the scroll directly once the gallery is in
    const smoothOff = THREE.MathUtils.smoothstep(frameTarget, RESUME_FRAMES, RESUME_FRAMES + WORKS_ENTRANCE)
    const aEff = THREE.MathUtils.lerp(a, 1, smoothOff)
    frameSmooth.current += (frameTarget - frameSmooth.current) * aEff
    const frame = frameSmooth.current
    if (actions.current.length) {
      const t = frame / FPS
      for (const { action: act, duration } of actions.current) {
        act.time = Math.min(t, duration)
      }
      mixer.update(0)
    }
    if (frameRef) frameRef.current = frame

    const s = THREE.MathUtils.clamp(frame / FRAMES_PER_NODE - 1, -1, M - 1)

    // 3) auto-focus: the works anchor in the works section, otherwise between résumé anchors
    if (focusRef) {
      if (inWorks && focusNode) {
        focusNode.getWorldPosition(focusRef.current)
      } else if (s < 0 && startPoint && points[0]) {
        startPoint.getWorldPosition(posA.current)
        points[0].getWorldPosition(posB.current)
        focusRef.current.lerpVectors(posA.current, posB.current, THREE.MathUtils.clamp(s + 1, 0, 1))
      } else if (M > 0) {
        const sc = THREE.MathUtils.clamp(s, 0, M - 1)
        const iA = Math.floor(sc)
        const iB = Math.min(iA + 1, M - 1)
        const f = sc - iA
        if (points[iA] && points[iB]) {
          points[iA].getWorldPosition(posA.current)
          points[iB].getWorldPosition(posB.current)
          focusRef.current.lerpVectors(posA.current, posB.current, f)
        }
      }
    }

    // 3b) per-anchor depth of field when the glb carries it; -1 tells Post2 to use its own blend
    if (dofBokehRef && dofRangeRef) {
      if (!dof.has) {
        dofBokehRef.current = -1
      } else {
        const sample = (arr: number[], sv: number, wv: number): number => {
          if (inWorks) return wv
          if (s < 0) return THREE.MathUtils.lerp(sv, arr[0] ?? sv, THREE.MathUtils.clamp(s + 1, 0, 1))
          const sc = THREE.MathUtils.clamp(s, 0, M - 1)
          const iA = Math.floor(sc)
          const iB = Math.min(iA + 1, M - 1)
          return THREE.MathUtils.lerp(arr[iA] ?? 0, arr[iB] ?? 0, sc - iA)
        }
        dofBokehRef.current = sample(dof.bokeh, dof.startBokeh, dof.worksBokeh)
        dofRangeRef.current = sample(dof.range, dof.startRange, dof.worksRange) * scale
      }
    }

    // 2b) copy the glb camera onto the default camera, then orbit it a few degrees around the
    //     focus point with the pointer (the focus stays put on screen, everything else shifts)
    const camera: any = get().camera
    if (glbCam && camera.isPerspectiveCamera) {
      glbCam.updateWorldMatrix(true, false)
      glbCam.matrixWorld.decompose(camPos.current, camQuat.current, camScl.current)
      const me = 1 - Math.pow(cam.parallaxEase, dt)
      smouse.current.x += (mouse.current.x - smouse.current.x) * me
      smouse.current.y += (mouse.current.y - smouse.current.y) * me
      const ax = THREE.MathUtils.degToRad(cam.parallax)
      paraEuler.current.set(-smouse.current.y * ax, -smouse.current.x * ax, 0)
      paraQuat.current.setFromEuler(paraEuler.current)
      tmpVec.current.copy(camPos.current).sub(focusRef.current).applyQuaternion(paraQuat.current)
      // how much of the résumé framing applies (0 on the first screen and in the works section)
      const atStops = THREE.MathUtils.smoothstep(s, -0.85, -0.05) * (1 - smoothOff)
      const atFirst = (1 - THREE.MathUtils.smoothstep(s, -1, -0.15)) * (1 - smoothOff)
      // touch: the 3D is as tall as the screen without the browser's bars; while they show, he is framed in
      // the part above them, and settles as they slide away
      if (isMobile.current) {
        const part = THREE.MathUtils.clamp(window.innerHeight / Math.max(1, get().size.height), 0.7, 1)
        seen.current += (part - seen.current) * (1 - Math.pow(0.02, dt))
      }
      const pull = phone
        ? THREE.MathUtils.lerp(cam.mobilePullback, cam.phoneStop.pull, atStops)
        : isMobile.current
          ? cam.mobilePullback
          : 1 + (cam.laptopFirst.pull - 1) * atFirst + (cam.laptopStop - 1) * atStops * (1 - atFirst)
      tmpVec.current.multiplyScalar(pull / (1 + (seen.current - 1) * atFirst))
      tmpVec.current.add(focusRef.current)
      camera.position.copy(tmpVec.current)
      camera.quaternion.multiplyQuaternions(paraQuat.current, camQuat.current)
      // slide the camera in its own plane until the focus point sits at (x, y) on screen, by weight w
      const place = (x: number | null, y: number, w: number) => {
        if (w <= 0) return
        camera.updateMatrixWorld()
        tmpVec.current.copy(focusRef.current).applyMatrix4(camera.matrixWorldInverse)
        const { x: vx, y: vy } = tmpVec.current
        const half = -tmpVec.current.z * Math.tan(THREE.MathUtils.degToRad(glbCam.fov / 2))
        if (x !== null) camera.translateX((vx - x * half * camera.aspect) * w)
        camera.translateY((vy - y * half) * w)
      }
      if (phone) place(cam.phoneStop.x, cam.phoneStop.y, atStops)
      else if (!isMobile.current) place(null, cam.laptopFirst.eyeY, atFirst)
      if (phone) place(null, 1 - (1 - cam.touchFirst.eyeY) * seen.current, atFirst)
      if (isMobile.current && !phone && cam.mobileTimelineShift !== 0) {
        const tlWeight = THREE.MathUtils.smoothstep(s, -0.8, 0.3) * (1 - smoothOff)
        if (tlWeight > 0) {
          const dist = camera.position.distanceTo(focusRef.current)
          camera.translateX(-dist * cam.mobileTimelineShift * tlWeight)
        }
      }
      // first screen, dragged: walk the camera around the upright axis through his head
      const t = turn.current
      if (!t.on) {
        t.yaw += t.v * dt
        t.v *= Math.pow(cam.turnDrag, dt)
        if (window.scrollY > 4) {
          // scrolling takes over: turn back to the front the short way round
          t.v = 0
          t.yaw = Math.atan2(Math.sin(t.yaw), Math.cos(t.yaw)) * Math.pow(0.012, dt)
          t.pitch *= Math.pow(0.012, dt)
        }
      }
      const yaw = t.yaw * atFirst
      const pitch = t.pitch * atFirst
      if (startPoint && (Math.abs(yaw) > 1e-4 || Math.abs(pitch) > 1e-4)) {
        startPoint.getWorldPosition(axis.current)
        axis.current.z -= cam.turnAxis * scale
        tmpVec.current.set(1, 0, 0).applyQuaternion(camera.quaternion)
        turnQuat.current.setFromAxisAngle(UP, yaw).multiply(tmpQuat.current.setFromAxisAngle(tmpVec.current, -pitch))
        camera.position.sub(axis.current).applyQuaternion(turnQuat.current).add(axis.current)
        camera.quaternion.premultiply(turnQuat.current)
        // keep the side that faces the camera sharp, not the hidden face
        tmpVec.current.copy(camera.position).sub(axis.current).normalize().multiplyScalar(cam.turnAxis * scale)
        focusRef.current.copy(axis.current).add(tmpVec.current)
      }
      // closer or further, along the line of sight, toward the spot that was pointed at
      const q = zoom.current
      const ease = 1 - Math.pow(0.0009, dt)
      q.z += (q.to - q.z) * ease
      q.x += (q.tx - q.x) * ease
      q.y += (q.ty - q.y) * ease
      if (q.to === 1 && q.z < 1.0008) q.z = 1
      const near = 1 + (q.z - 1) * atFirst
      const cover = THREE.MathUtils.clamp((near - 1) / 0.4, 0, 1).toFixed(3)
      if (cover !== shown.current) {
        shown.current = cover
        document.documentElement.style.setProperty('--near', cover)
      }
      if (near > 1.0005) {
        tmpVec.current.set(0, 0, -1).applyQuaternion(camera.quaternion)
        const d = posB.current.copy(focusRef.current).sub(camera.position).dot(tmpVec.current)
        const half = d * Math.tan(THREE.MathUtils.degToRad(glbCam.fov / 2))
        camera.position.addScaledVector(tmpVec.current, d - d / near)
        camera.translateX(q.x * half * atFirst)
        camera.translateY(q.y * half * atFirst)
      }
      // the studio stands in front of the viewer, wherever the camera walks: he turns, the lights do not
      if (rig.current.group) {
        const c = rig.current.group.position
        const az = Math.atan2(camera.position.x - c.x, camera.position.z - c.z)
        rig.current.group.rotation.y = az
        get().scene.environmentRotation.y = az
        for (const m of own) {
          if (m.envMap !== rig.current.room) {
            m.envMap = rig.current.room
            m.needsUpdate = true
          }
          m.envMapRotation.y = az
        }
        // the key light's reflection in each eye: it sits on the bulge of the iris, so it goes along with his
        // gaze, and shifts toward the lamp as he turns
        for (const g of glints) {
          const man = g.obj.parent
          const a = az + 0.35 // halfway between the viewer and the lamp
          tmpVec.current.set(Math.sin(a) * 0.96, 0.26, Math.cos(a) * 0.96)
          man.getWorldQuaternion(tmpQuat.current).invert()
          tmpVec.current.applyQuaternion(tmpQuat.current)
          gazeDir.current.copy(g.rest)
          if (g.eye) gazeDir.current.applyQuaternion(tmpQuat.current.copy(g.eye.base).invert().premultiply(g.eye.obj.quaternion))
          g.obj.visible = tmpVec.current.dot(gazeDir.current) > 0.2
          tmpVec.current.lerp(gazeDir.current, 0.68).normalize()
          g.obj.quaternion.setFromUnitVectors(g.from, tmpVec.current)
          g.obj.position.copy(g.c).sub(tmpVec.current.copy(g.c).applyQuaternion(g.obj.quaternion))
        }
      }
      if (camera.fov !== glbCam.fov) {
        camera.fov = glbCam.fov
        camera.updateProjectionMatrix()
      }
    }

    // 4) the eyes follow the pointer; on touch screens they follow the finger while it turns him, and
    //    rest straight ahead otherwise. As he is turned they stay on the viewer until they cannot reach.
    if (!eye.enabled || eyes.length === 0) return
    const watching = !isMobile.current || turn.current.on
    const away = Math.atan2(Math.sin(turn.current.yaw), Math.cos(turn.current.yaw)) * (s < -0.98 ? 1 : 0)
    const reach = 1 - THREE.MathUtils.smoothstep(Math.abs(away), 1.2, 2.0)
    const sx = eye.invertX ? -1 : 1
    const sy = eye.invertY ? -1 : 1

    let ex = 0
    let ey = 0
    for (const e of eyes) {
      e.obj.getWorldPosition(tmpVec.current).project(camera)
      ex += tmpVec.current.x
      ey += tmpVec.current.y
    }
    ex /= eyes.length
    ey /= eyes.length

    const mx = watching ? mouse.current.x - ex : 0
    const my = watching ? mouse.current.y - ey : 0
    const yawLim = THREE.MathUtils.degToRad(eye.yawLimit)
    const pitchLim = THREE.MathUtils.degToRad(eye.pitchLimit)
    const yawBase =
      THREE.MathUtils.clamp(sx * mx * THREE.MathUtils.degToRad(eye.maxYaw) * eye.gain + away, -yawLim, yawLim) * reach
    const pitch = THREE.MathUtils.clamp(sy * -my * THREE.MathUtils.degToRad(eye.maxPitch) * eye.gain, -pitchLim, pitchLim)

    const dist = Math.hypot(mx, my)
    const convWeight = watching && !turn.current.on ? THREE.MathUtils.clamp(1 - dist / eye.crossRadius, 0, 1) : 0
    const convRad = THREE.MathUtils.degToRad(eye.crossEye) * convWeight

    for (const e of eyes) {
      const yaw = yawBase - e.sx * convRad
      tmpEuler.current.set(pitch, yaw, 0)
      tmpQuat.current.setFromEuler(tmpEuler.current)
      desiredQuat.current.copy(tmpQuat.current).multiply(e.base)
      e.obj.quaternion.slerp(desiredQuat.current, eye.smooth)
    }
  })

  return (
    <group position={[posX, posY, posZ]} rotation={[0, (rotationY * Math.PI) / 180, 0]} scale={scale}>
      <primitive object={model} />
    </group>
  )
}

// Post: depth of field -> bloom -> SMAA. The focus follows focusRef every frame; between the
// first screen and the last stop the focus range tightens and the blur grows.
function Post2({
  focusRef,
  frameRef,
  resumeFramesRef,
  dofBokehRef,
  dofRangeRef,
}: {
  focusRef: MutableRefObject<THREE.Vector3>
  frameRef: MutableRefObject<number>
  resumeFramesRef: MutableRefObject<number>
  dofBokehRef: MutableRefObject<number>
  dofRangeRef: MutableRefObject<number>
}) {
  const post = {
    bloomIntensity: 0.22,
    bloomThreshold: 1.6,
    dof: true,
    // the first screen is sharp all over: any blur there mixes in a coarser copy of the picture
    startBokeh: 0,
    startRange: 400,
    focusBokeh: 10.0,
    focusRange: 0.5,
    startBlendFrame: 48,
  }

  const dofRef = useRef<any>(null)
  // the effects do not notice a change of resolution by themselves; resizing them frees the old buffers
  // (rebuilding them would not)
  const chain = useRef<any>(null)
  const dpr = useThree((s) => s.viewport.dpr)
  const size = useThree((s) => s.size)
  useEffect(() => {
    chain.current?.setSize(size.width, size.height)
  }, [dpr, size])
  useFrame(() => {
    const e = dofRef.current
    if (!e) return
    if (e.target && focusRef) e.target.copy(focusRef.current)
    // w = 1 uses the first-screen look, w = 0 the close-up look; the last stop eases back
    const f = frameRef ? frameRef.current : 0
    const resumeFrames = resumeFramesRef.current || 1
    const wStart = 1 - THREE.MathUtils.smoothstep(f, 0, post.startBlendFrame)
    const wEnd = THREE.MathUtils.smoothstep(f, resumeFrames - 50, resumeFrames)
    const w = Math.max(wStart, wEnd)
    if (dofBokehRef && dofBokehRef.current >= 0) {
      e.bokehScale = dofBokehRef.current
      if (e.cocMaterial) e.cocMaterial.focusRange = Math.max(1e-4, dofRangeRef ? dofRangeRef.current : post.focusRange)
    } else {
      e.bokehScale = THREE.MathUtils.lerp(post.focusBokeh, post.startBokeh, w)
      if (e.cocMaterial) e.cocMaterial.focusRange = post.focusRange * Math.pow(post.startRange / post.focusRange, w)
    }
  })

  return (
    <EffectComposer ref={chain} multisampling={0} stencilBuffer={false} depthBuffer>
      {(post.dof ? (
        <DepthOfField ref={dofRef} target={[0, 1.3, 0]} worldFocusRange={post.focusRange} bokehScale={post.focusBokeh} height={LIGHT ? 540 : 900} />
      ) : null) as any}
      <Bloom mipmapBlur intensity={post.bloomIntensity} luminanceThreshold={post.bloomThreshold} luminanceSmoothing={0.3} />
      <ToneMapping mode={ToneMappingMode.NEUTRAL} />
      <SMAA />
    </EffectComposer>
  )
}

// Mounts once the model has arrived, and tells when he has really been drawn
function Drawn({ tell }: { tell: () => void }) {
  const n = useRef(0)
  useFrame(() => {
    if (++n.current === 3) tell()
  })
  return null
}

export default function Scene({ onDrawn }: { onDrawn: () => void }) {
  const focusRef = useRef(new THREE.Vector3(0, 1.3, 0))
  const frameRef = useRef(0)
  const resumeFramesRef = useRef(FRAMES_PER_NODE)
  const dofBokehRef = useRef(-1)
  const dofRangeRef = useRef(0.15)
  const rig = useRef<StudioRig>({ group: null, room: null })
  return (
    <>
      <Sharpness touch={LIGHT} />
      <GradientBackground />
      <Suspense fallback={null}>
        <Studio rig={rig} light={LIGHT} />
        <Man2
          focusRef={focusRef}
          frameRef={frameRef}
          resumeFramesRef={resumeFramesRef}
          dofBokehRef={dofBokehRef}
          dofRangeRef={dofRangeRef}
          rig={rig}
        />
        <Drawn tell={onDrawn} />
      </Suspense>
      <Post2
        focusRef={focusRef}
        frameRef={frameRef}
        resumeFramesRef={resumeFramesRef}
        dofBokehRef={dofBokehRef}
        dofRangeRef={dofRangeRef}
      />
    </>
  )
}
