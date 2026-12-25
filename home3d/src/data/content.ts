// content.json is the one file Khang edits. It is fetched at runtime (same as the museum page),
// so text changes show up without a rebuild. Shapes are kept loose on purpose: the file is
// hand-edited and the page should survive a missing field.

import copy from '../../../new-site/content.json' // only for the day the live file does not arrive

export interface Link {
  label: string
  url: string
}

export interface Sticker {
  id: string
  spot: string
  style?: string
  text?: string
  stop?: boolean
  period?: string
  title?: string
  subtitle?: string
  lines?: string[]
  links?: Link[]
  note?: string
  song?: string
  release?: string
  [key: string]: unknown
}

export interface Song {
  slug: string
  title: string
  release: string
  track?: number
  feat?: string
  length?: string
  spotify?: string
  apple?: string
  youtube?: string
  credits?: { role: string; name: string }[]
  [key: string]: unknown
}

export interface Release {
  id: string
  title: string
  type?: string
  year?: number
  released?: string
  with?: string
  color?: string
  spotify?: string
  apple?: string
  youtube?: string
  coverSong?: string
  [key: string]: unknown
}

export interface Content {
  site: {
    artistName?: string
    givenName?: string
    tagline?: string
    description?: string
    email?: string
    releasedAs?: string
  }
  social: { platform: string; handle: string; url: string }[]
  home: {
    title?: string
    intro?: string
    note?: string
    dragNote?: string
    zoomNote?: string
    zoomOutNote?: string
    zoomNoteTouch?: string
    zoomOutNoteTouch?: string
    outro?: { title?: string; text?: string; button?: string }
  }
  works: { title?: string; intro?: string; listen?: string; play?: string }
  releases: Release[]
  songs: Song[]
  stickers: Sticker[]
  groups: { release: Release; songs: Song[] }[]
  bySlug: Map<string, Song>
  byRelease: Map<string, Release>
}

export async function loadContent(): Promise<Content> {
  for (const pause of [0, 700, 2000]) {
    if (pause) await new Promise((ok) => setTimeout(ok, pause))
    try {
      const res = await fetch('content.json', { cache: 'no-cache', signal: AbortSignal.timeout?.(8000) })
      if (res.ok) return index(await res.json())
    } catch {
      // try again
    }
  }
  console.warn('content.json did not arrive; showing the copy from the last build')
  return index(copy)
}

function index(c: any): Content {
  const releases: Release[] = (c.releases || []).filter((r: any) => r && r.id)
  const byRelease = new Map(releases.map((r) => [r.id, r]))
  const songs: Song[] = (c.songs || []).filter((s: any) => s && s.slug && s.title && byRelease.has(s.release))
  const groups = releases
    .map((r) => ({
      release: r,
      songs: songs.filter((s) => s.release === r.id).sort((a, b) => (a.track || 0) - (b.track || 0)),
    }))
    .filter((g) => g.songs.length)
  const bySlug = new Map(songs.map((s) => [s.slug, s]))
  const stickers: Sticker[] = (c.stickers || []).filter((s: any) => s && s.id && s.spot)
  return {
    site: c.site || {},
    social: c.social || [],
    home: c.home || {},
    works: c.works || {},
    releases,
    songs,
    stickers,
    groups,
    bySlug,
    byRelease,
  }
}

// The museum and CD player live on their own page; these build links into it.
export const MUSEUM = 'works.html#/works'
export const museumLink = (slug?: string) => (slug ? `works.html#/works/${slug}` : MUSEUM)
export const coverOf = (slug: string) => `media/covers/${slug}.jpg`

export function releaseCover(r: Release, content: Content): string {
  const g = content.groups.find((x) => x.release.id === r.id)
  const pick = r.coverSong || (g && g.songs[0] && g.songs[0].slug)
  return pick ? coverOf(pick) : ''
}
