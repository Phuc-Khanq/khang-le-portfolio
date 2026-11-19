# khxngLX

The website for khxngLX (Khang Le), released on streaming platforms as Khuc Phang.
It holds the album *518* (2025, with nlb) and the single *thượng hải hoa lệ* (2024):
every song has its own page with a player, links to Spotify, Apple Music and
YouTube, and a track sheet with its credits.

Live at **https://phuc-khanq.github.io/khang-le-portfolio/** once GitHub Pages is on
(Settings → Pages → Deploy from a branch → `main`, folder `/ (root)`).

## How it's made

- Plain HTML, CSS and JavaScript — no framework. One page (`index.html`) with
  hash routes: `#/`, `#/songs`, `#/song/<slug>`, `#/stills`, `#/about`.
- Every word on the site lives in `content.json`. `tools/build.mjs` checks it,
  writes `scripts/content.js` and `scripts/media.js`, fills the marked parts of
  `index.html`, and turns the photos in `artwork/` into the web copies in `art/`
  (including the photocopied ID print).
- Songs play through YouTube's own player, which loads only when you press play.
  The site hosts no audio.

## Editing and publishing

See **[EDITING.md](EDITING.md)**: edit `content.json`, double-click `preview.bat` to
look, and `ship.bat` to build, commit and push. The design brief is in
[PRODUCT.md](PRODUCT.md).

## Rights

The code is here to read. The music, lyrics and photographs belong to the people
who made them (each song page lists its credits); please ask before reusing them.
