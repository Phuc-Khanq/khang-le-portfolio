// content.json is fetched at runtime, so text edits need no rebuild (CT-01).

// If it does not arrive after three tries, the copy from the last bundle stands in.
import copy from '../content.json';

export async function loadContent() {
  for (const pause of [0, 700, 2000]) {
    if (pause) await new Promise((ok) => setTimeout(ok, pause));
    try {
      const res = await fetch('content.json', { cache: 'no-cache' });
      if (res.ok) return index(await res.json());
    } catch (e) { /* try again */ }
  }
  console.warn('content.json did not arrive; showing the copy from the last bundle');
  return index(copy);
}

function index(c) {
  const releases = (c.releases || []).filter((r) => r && r.id);
  const byRelease = new Map(releases.map((r) => [r.id, r]));
  const songs = (c.songs || []).filter((s) => s && s.slug && s.title && byRelease.has(s.release));
  // museum order: releases as listed (newest first), songs by track number inside each release
  const groups = releases.map((r) => ({
    release: r,
    songs: songs.filter((s) => s.release === r.id).sort((a, b) => (a.track || 0) - (b.track || 0)),
  })).filter((g) => g.songs.length);
  const bySlug = new Map(songs.map((s) => [s.slug, s]));
  const stickers = (c.stickers || []).filter((s) => s && s.id && s.spot);
  return { ...c, releases, songs, groups, byRelease, bySlug, stickers };
}

export const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function trackLabel(song, content) {
  const g = content.groups.find((x) => x.release.id === song.release);
  const n = g ? g.songs.length : 0;
  return n > 1 ? `track ${song.track} of ${n}` : (g ? g.release.type : '');
}
