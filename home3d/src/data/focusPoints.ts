// The résumé stops are the focus points inside me.glb (focus-1, focus-2, ...), each carrying the
// id of the sticker it frames. Scene.tsx reads them in order and puts the ids in the store, and
// Resume.tsx draws one entry per id from content.json, so the camera and the text always agree.
// Adding, removing or reordering stops means rebuilding me.glb (blender/build_scene.py).

// frames per résumé stop in the CameraAction clip: frame 0 = first screen, frame 50*k = stop k
export const FRAMES_PER_NODE = 50

export const focusName = (k: number) => `focus-${k}`
