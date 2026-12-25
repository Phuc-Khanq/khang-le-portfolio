// Colour directions for the home page. Black and white, with red and blue as the accents.
// Pick one with ?bg=slate|paper|ink while comparing; DEFAULT is what the page uses.
export interface Palette {
  top: string // background gradient, top of the frame
  bottom: string // and bottom
  text: string
  muted: string
  scrim: string // r, g, b of the shade behind the résumé text
  ink: string // r, g, b of the text colour, for see-through lines and panels
  panel: string // r, g, b of panels and the detail sheet
  panelSolid: string
  accent: string // hover and highlight colour that reads on this background
  accentRgb: string
  red: string
  blue: string
}

const PALETTES: Record<string, Palette> = {
  slate: {
    top: '#5d646c', bottom: '#d7d4cc', text: '#f6f4ef', muted: 'rgba(246, 244, 239, 0.66)', scrim: '14, 16, 20',
    ink: '246, 244, 239', panel: '14, 16, 20', panelSolid: '#1b1d21', accent: '#ff8a80', accentRgb: '255, 138, 128', red: '#e0363f', blue: '#8aa4ff',
  },
  paper: {
    top: '#cfcdc8', bottom: '#f3f0e9', text: '#151515', muted: 'rgba(21, 21, 21, 0.62)', scrim: '243, 240, 233',
    ink: '21, 21, 21', panel: '243, 240, 233', panelSolid: '#f3f0e9', accent: '#c4212b', accentRgb: '196, 33, 43', red: '#c4212b', blue: '#2448d8',
  },
  ink: {
    top: '#121316', bottom: '#33343a', text: '#f3f1ec', muted: 'rgba(243, 241, 236, 0.6)', scrim: '6, 7, 9',
    ink: '243, 241, 236', panel: '6, 7, 9', panelSolid: '#141518', accent: '#ff8a80', accentRgb: '255, 138, 128', red: '#e0363f', blue: '#8aa4ff',
  },
}

const DEFAULT = 'slate'

function pick(): string {
  if (typeof window === 'undefined') return DEFAULT
  const q = new URLSearchParams(window.location.search).get('bg')
  return q && PALETTES[q] ? q : DEFAULT
}

export const PALETTE_NAME = pick()
export const PALETTE: Palette = PALETTES[PALETTE_NAME]

export function applyPalette() {
  const r = document.documentElement.style
  r.setProperty('--ink', PALETTE.text)
  r.setProperty('--muted', PALETTE.muted)
  r.setProperty('--scrim-rgb', PALETTE.scrim)
  r.setProperty('--ink-rgb', PALETTE.ink)
  r.setProperty('--panel-rgb', PALETTE.panel)
  r.setProperty('--panel-solid', PALETTE.panelSolid)
  r.setProperty('--accent', PALETTE.accent)
  r.setProperty('--accent-rgb', PALETTE.accentRgb)
  r.setProperty('--red', PALETTE.red)
  r.setProperty('--blue', PALETTE.blue)
  r.setProperty('--bg-top', PALETTE.top)
  r.setProperty('--bg-bottom', PALETTE.bottom)
  document.documentElement.dataset.palette = PALETTE_NAME
}
