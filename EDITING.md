# Updating the site

Everything you'd normally change — songs, photos, all the text — lives in
one file: **`content.json`**. You never need to touch the HTML, CSS or
JavaScript.

## One-time setup

```
npm install
```

Run that once, in this folder. It downloads the image tool. If you ever move
the project to another computer, run it again there.

## The three commands

```
npm run dev      preview at http://localhost:5173, updates as you save
npm run build    process photos + check the content for mistakes
npm run ship     build, then commit and push — the site goes live
```

`npm run ship` takes a message:

```
npm run ship -- "added the new single"
```

The build always runs first. If something's wrong with your content, nothing
gets committed and nothing gets pushed — the live site keeps working while you
fix it.

---

## Add a new song

Songs live in the `songs` list in `content.json`, in the order the wall shows
them. One entry per song:

```json
{
  "slug": "gia-di",
  "title": "Già Đi",
  "release": "518",
  "track": 2,
  "feat": "Kriss Ngo",
  "length": "3:06",
  "img": "cover-gia-di",
  "youtube": "Wv7LUpoUMrM",
  "spotify": "https://open.spotify.com/track/...",
  "apple": "https://music.apple.com/us/album/518/1850491068?i=..."
}
```

- **`slug`** is the page address (`yoursite.com/#/song/gia-di`): lowercase
  letters, numbers and hyphens, and no two songs can share one.
- **`release`** must match the `id` of a release in the `releases` list.
- **`youtube`** is just the video id: the 11 characters after `watch?v=` in a
  YouTube link. The song page plays it.
- **`img`** is the song's artwork: its YouTube thumbnail, saved in `artwork/`
  as `cover-<slug>.jpg` (so `"img": "cover-gia-di"`). To get a new song's
  thumbnail, open `https://i.ytimg.com/vi/<youtube id>/maxresdefault.jpg` in
  your browser and save it into `artwork/` under that name. The site shows it
  at 16:9, the shape it was made in.
- `feat` and `length` are optional.

### The track sheet under each song

Each song page has a track sheet below the player. These parts of it only show
up once they have something in them:

```json
"credits": [
  { "role": "producer", "name": "nlb" },
  { "role": "composer, lyrics", "name": "Lê Quang Phúc Khang" }
],
"lyrics": "first line\nsecond line\n\nnext verse",
"notes": "Recorded at 3am in my room. The keys are one take.",
"gear": ["Ableton Live", "SM7B"]
```

- **`credits`** came from Apple Music's credits for each song. Fix or add to
  them freely; people with the same role share a line.
- **`lyrics`**: write `\n` for a new line and `\n\n` between verses.
- **`notes`**: anything you want to say about the song.
- **`gear`**: what you used on it.

"From the shoot" picks itself: the song's photo (`img`) circled in red, with
the frames shot either side of it from the stills.

## Add a new release

Add it to the `releases` list, newest first, then add its songs:

```json
{
  "id": "next-ep",
  "title": "next ep",
  "type": "ep",
  "year": 2026,
  "with": "",
  "color": "#3a6df0",
  "spotify": "https://open.spotify.com/album/...",
  "apple": "https://music.apple.com/us/album/...",
  "youtube": "https://www.youtube.com/playlist?list=..."
}
```

**`color`** is the release's own colour. Pick it from the cover. The site uses
it for the release's spine on the wall, its song pages, and the now-playing
band when one of its songs leads.

Two more, both optional: **`released`** is the release date as
`"2025-11-11"` (it shows as *out 11 Nov 2025* on the song pages), and
**`rights`** is the ℗ line printed on the release, shown under the credits.

## Change what's playing

`nowPlaying` is the band right under the first screen:

```json
"nowPlaying": { "song": "gia-di", "youtube": "QB7EnR__SNo", "label": "official music video" }
```

`song` is the slug of the song it shows; `youtube` is the video it plays (it
can be a music video rather than the plain audio). Swap both when a new release
lands.

## Add photos to the stills gallery

The stills page is in the menu only while the `stills` list has something in
it — it's empty right now, because the shoot photos are saved for the next
release (see below). Drop photos in `artwork/`, then add to the `stills` list:

```json
{ "img": "bloom", "cap": "what it is" }
```

Portrait and landscape are detected automatically — you don't set that. The
same photo can appear on a song and in the stills.

## Change any of the text

It's all in `content.json`:

- **`site`** — your name, tagline, email, the description search engines show
- **`hero`** — the statement under your name (what you do, then the feel), and the ID file
- **`songs`**, **`releases`**, **`nowPlaying`** — your music (see above)
- **`about`** — the About page paragraphs, the four highlights, and `studio` (what you make music with)
- **`intro`** / **`hero.lineOne`** / **`hero.lineTwo`** — the animated wordmark

Write plain text. Apostrophes, ampersands and dashes are handled for you — don't
write `&amp;` or `&rsquo;`, just type `&` and `'`.

## The photos for the next release

The photo-shoot pictures are for the next album, so they're off the site and
out of GitHub. They live in `next-release/` (never published):

- `next-release/photos/` — the camera originals that were in `artwork/`
- `next-release/web-copies/` — the web versions the site used to show
- `next-release/old-git-history/` — the repo's old history, which had them in it
- `next-release/saved-content.json` — the stills list with its captions, which
  photo each song used, the About headshot and the ID-file crop, ready to paste
  back into `content.json` when the album is out

To bring a photo back: copy its original into `artwork/` and put its id back
where you want it.

## Links worth sharing

- `yoursite.com/#/` — the front page, with the intro (once per visit)
- `yoursite.com/#/songs` — straight to the song wall, no intro
- `yoursite.com/#/song/gia-di` — one song, ready to play (any song's `slug`)

Old `#/project/…` links still work and turn into `#/song/…` addresses.

## Things the site keeps hidden

- **The shop.** `merch.show` is `false`, so there's no merch link, no cart icon
  and no shop pages. When you have something real to sell, set it to `true`;
  the products below it are kept for that day. Checkout always hands off to a
  payment page; the site never asks for card or address details.
- **Placeholders.** Anything in the resume that says `TODO` stays off the page:
  an entry whose title is a TODO disappears, and so does a section with nothing
  real left in it. The build lists every TODO until you replace it with the real
  thing.
- **Empty links.** In the `social` list under the songs, a row with no `url`
  isn't shown at all. Fill in the url and it appears.

## The ID file on the main page

The photocopied portrait beside your name is `hero.file` in `content.json`.
Its photo is your avatar, `artwork/avatar.jpg` — the same photo is the
picture on the About page (`about.headshot`). To change your avatar, replace
that file (keep the name `avatar.jpg`) and run the build. The build turns the
photo into the halftone for you — you only point at it:

```json
"portrait": "avatar",
"focus": [53, 41],
"zoom": 2.4,
```

- **`portrait`** — a photo id from `artwork/`, same rule as everywhere. A
  straight-on face against a plain wall looks most like an ID photo.
- **`focus`** — where your face sits in that photo: percent from the left,
  then percent from the top.
- **`zoom`** — `1` uses the whole width of the photo; bigger crops tighter.

Change any of the three, run the build, and the photocopy is remade.

**`sinceYear`** — the year you started making music, as a plain number
(`2019`, no quotes). The label then reads *Artist since 2019*.

**The notes** around the photo copy the song in `nowPlaying`: its title, who's
featured, its length, and where it sits (*track 02 of 518 · 2025*). Change
`nowPlaying` and they follow, so there's nothing to keep in sync.

**`photoNote`** — the line with the arrow pointing at you (*this is me*).
Delete it to leave the arrow off too.

Your email, phone and Instagram in the CONTACT note come from `site` and
`links`, so they're always real links.

The handwriting is a placeholder font for now. Scans of your own will replace
it — write the notes on plain white paper and photograph them flat in daylight.

### The one rule about the wordmark

`from` and `to` must be the **same number of characters**:

```json
"intro": { "from": "khangLE", "to": "khxngLX" }
```

Both are 7. Letters that differ animate; letters that match stay put. If the
lengths don't match, the build stops and tells you.

---

## If something goes wrong

The build tries to tell you exactly what and where. A typo in the JSON gets you
the line number and a pointer at the character:

```
content.json is not valid JSON.

  line 124:

  122    "stills": [
  123      { "img": "dsc9303", "cap": "blue hour" }
  124      { "img": "dsc9592", "cap": "long exposure" },
           ^
```

A missing photo gets you the song it belongs to and where it looked.

Nothing is ever written when there's a problem, so a bad edit can't take the
live site down. Fix it and run again.

**`npm run build -- -f`** redoes every photo from scratch, if you ever think a
derivative went stale.

---

## What's generated, what's yours

Don't hand-edit these — the build overwrites them:

- `scripts/content.js` and `scripts/media.js`
- `art/sm/`, `art/lg/`, `art/ht/` (the photocopy), and the `art/*.json` files
- the marked regions inside `index.html` (title, intro word, footer)

Yours to edit freely: `content.json`, `styles/main.css`, and everything else.

`artwork/` holds your full-size originals. It's deliberately excluded from git —
they're huge, and the site only ever serves the resized copies in `art/`. Keep
them backed up somewhere separate; they're the source everything else is made
from.
