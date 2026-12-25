import { create } from 'zustand'
import type { Content } from './data/content'

// Shared state: content.json once it loads, and the résumé stops in the order the model's camera
// visits them (read from the focus points inside me.glb, so the text and the camera always agree).
interface StoreState {
  content: Content | null
  stops: string[]
  // what stands behind the text: 'wait' (the loading ring), 'live' (the 3D), 'still' (his picture, while the
  // 3D is late or being tried again) or 'never' (his picture for good: this device cannot show the 3D)
  stage: 'wait' | 'live' | 'still' | 'never'
  setContent: (c: Content) => void
  setStops: (ids: string[]) => void
  setStage: (s: StoreState['stage']) => void
}

export const useStore = create<StoreState>((set) => ({
  content: null,
  stops: [],
  stage: 'wait',
  setContent: (content) => set({ content }),
  setStops: (stops) => set({ stops }),
  setStage: (stage) => set({ stage }),
}))

declare global {
  interface Window {
    __store?: typeof useStore
  }
}
if (import.meta.env.DEV) window.__store = useStore
