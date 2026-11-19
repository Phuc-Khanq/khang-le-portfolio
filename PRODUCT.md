# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Everyone who meets khxngLX's music: listeners, collaborators (artists, producers, engineers), industry (labels, managers, curators, blogs) and recruiters, weighted equally. They arrive on phone and laptop in equal measure. Their job, in order: hear a song, understand who he is, reach him.

## Product Purpose

The home of khxngLX's music: hear the released songs, see each release's world, get in touch. For Khang it is also how he learns to build (vibe coding). Success is a first-time visitor playing a song.

## Positioning

Two lanes: Khang Le for school and work, khxngLX for music. This site is the music lane; the engineering side may get its own site. Writing, sound, and concept/visuals carry equal weight, and he writes, produces, and engineers his own work. The turn from given name to artist name (khang LE → khxngLX) is part of the identity.

## Operating Context

Updated with each release. Khang edits only `content.json`; the build (`npm run build`, wrapped by `ship.bat`) does the rest and publishes to GitHub Pages. He does not want to edit code.

## Capabilities and Constraints

- Static hash-routed single-page app on GitHub Pages; no server, no database.
- 15 released songs are on the site: the album 518 (2025, with nlb) and the single thượng hải hoa lệ (2024). Each links to Spotify, Apple Music and YouTube (not SoundCloud) and plays through a YouTube embed; the site does not host audio.
- Merch is off (`merch.show: false`): no nav link, cart or shop pages. If a shop returns, checkout hands off to a payment processor; the site never collects card or address details.
- Resume placeholders marked TODO stay off the page until they are real.
- Shareable addresses: `#/songs` lands on the song wall, `#/song/<slug>` on one song. Published with GitHub Pages from github.com/Phuc-Khanq/khang-le-portfolio.
- Undecided: whether the resume and engineering material move to a separate engineering site.

## Brand Commitments

- Artist name khxngLX; real name Khang Le. Instagram @dr.khxng is the main social. Contact: khang.le@ufl.edu.
- Streaming platforms list the releases under his earlier artist name, Khuc Phang; the site says so beside the links.
- His Vietnamese roots are expressed in the music, not in the site's design or copy.
- World-building references he named: Joji, sombr, Frank Ocean.

## Evidence on Hand

- Song artwork: each song's own YouTube thumbnail (16:9, title lettered in), saved as `artwork/cover-<slug>.jpg`.
- 19 photographs from a shoot for the next release. They are off the site and out of GitHub until that release; kept in `next-release/`. His avatar, `artwork/avatar.jpg` (a stage photo, singing), is the ID-file portrait and the About photo.
- 15 released songs with Spotify, Apple Music and YouTube links (YouTube channel @khxngLX). He chose not to show xmas foreva.
- Credits, release dates and ℗ lines for every song, taken from Apple Music.
- His studio setup as he described it: Ableton Live, Antares Auto-Tune on vocals.
- No hosted audio, press, streaming numbers or testimonials. Never invent any of them.

## Product Principles

1. Sound first: every page should bring a visitor closer to playing a song.
2. Real or absent: nothing pretends — no fake player, no TODO rows, nothing for sale that can't be bought.
3. One lane here: the site is khxngLX; Khang Le's school and engineering side stays light.
4. Each release is its own world, and the site changes when a release lands.
5. Updating means editing `content.json`, nothing else.
