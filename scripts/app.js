/* ============================================================
   khang le — app shell
   ------------------------------------------------------------
   Hash routing (works on GitHub Pages with no server config),
   view transitions, and the interaction layer: reveals, the copier
   pass, magnetic buttons, lightbox, the song wall and the YouTube decks.
   ============================================================ */

(function () {
  'use strict';

  // ---------------------------------------------------------------
  // Content. Edit here — the views read from this.
  // ---------------------------------------------------------------
  // Everything below comes from content.json, via scripts/content.js
  // which the build generates. To change any of it: edit content.json
  // and run `npm run build`. Nothing here needs touching.
  // ---------------------------------------------------------------
  var C = window.KLContent || {};
  var SITE = C.site || {};
  var HERO = C.hero || {};
  var ABOUT = C.about || {};
  var SONGS = Array.isArray(C.songs) ? C.songs : [];
  var RELEASES = Array.isArray(C.releases) ? C.releases : [];
  var NOW = C.nowPlaying || null;
  var STILLS = Array.isArray(C.stills) ? C.stills : [];
  var LINKS = Array.isArray(C.links) ? C.links : [];
  var MERCH = C.merch || {};
  // merch.show in content.json switches the whole shop: off means no nav
  // link, no cart, and the shop's addresses lead nowhere.
  var SHOP_ON = !!C.merch && MERCH.show !== false;


  // ---------------------------------------------------------------
  // Utilities
  // ---------------------------------------------------------------
  var app = null;
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Smooth scrolling (Lenis, in scripts/vendor). A wheel or trackpad glides
  // to a stop instead of stepping; touch keeps the phone's own scrolling,
  // and the keyboard and scrollbar work as always. Off with reduced motion.
  var LENIS = null;
  function mountSmooth() {
    if (reduceMotion || typeof window.Lenis !== 'function') return;
    try {
      LENIS = new window.Lenis({ autoRaf: true, lerp: 0.08 });
    } catch (e) { LENIS = null; }
  }

  // An instant move — restoring a place, landing on the songs. Any glide in
  // progress is dropped, so it can't carry the new page somewhere else.
  function jumpTo(y) {
    y = Math.max(0, Math.round(y));
    if (LENIS) {
      LENIS.resize();   // the page under it may have just changed height
      LENIS.scrollTo(y, { immediate: true, force: true });
    } else {
      window.scrollTo(0, y);
    }
  }

  // A visible glide — the logo back to the top, "songs" from the landing.
  function glideTo(y) {
    y = Math.max(0, Math.round(y));
    if (reduceMotion) return jumpTo(y);
    if (LENIS) {
      LENIS.resize();
      LENIS.scrollTo(y, { duration: 1.2 });
    } else {
      window.scrollTo({ top: y, behavior: 'smooth' });
    }
  }

  // WebGL ripple on tile hover. Off — the photographs read better still.
  // Flip to true to bring it back; scripts/gl.js is still loaded.
  var ENABLE_GL = false;

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // "khang" -> "khxng" and "le" -> "LX" line up letter for letter, so the
  // changed glyphs can roll over in place without the line reflowing.
  // Each swap slot is an inline-grid: both glyphs share one cell, so the
  // cell takes the wider of the two and nothing shifts mid-animation.
  function glyphs(from, to) {
    var out = '';
    var n = 0;
    for (var i = 0; i < from.length; i++) {
      var a = from.charAt(i);
      var b = to.charAt(i);
      if (a === b) {
        out += '<span class="g">' + esc(a) + '</span>';
      } else {
        out +=
          '<span class="g g--swap" style="--n:' + n++ + '">' +
          '<i>' + esc(a) + '</i><i>' + esc(b) + '</i>' +
          '</span>';
      }
    }
    return out;
  }

  /** Prices are plain numbers in content.json; the symbol lives in shop. */
  function money(n) {
    if (typeof n !== 'number') return 'price tbd';
    var cur = (MERCH.shop && MERCH.shop.currency) || '$';
    return cur + n.toFixed(2);
  }

  function findSong(slug) {
    for (var i = 0; i < SONGS.length; i++) {
      if (SONGS[i].slug === slug) return { p: SONGS[i], i: i };
    }
    return null;
  }

  function releaseOf(song) {
    for (var i = 0; i < RELEASES.length; i++) {
      if (RELEASES[i].id === song.release) return RELEASES[i];
    }
    return {};
  }

  function pad2(n) { return String(n).padStart(2, '0'); }

  // Distance from the top of the document, from layout alone — unlike
  // getBoundingClientRect it ignores the page-change slide on #app.
  function docTop(el) {
    var y = 0;
    while (el) { y += el.offsetTop; el = el.offsetParent; }
    return y;
  }

  // Drawn icons, in the same pen stroke as the ID file's marks — no
  // unicode glyphs standing in for an icon set.
  var ICON = {
    play:
      '<svg class="ico ico--play" viewBox="0 0 64 64" aria-hidden="true" focusable="false">' +
      '<path class="ico__ring" d="M32 3.5c15.6-.3 28.6 12.6 28.4 28.6-.2 15.5-13 28.2-28.6 28.1C16.3 60 3.6 47.4 3.7 31.7 3.8 16.2 16.6 3.8 32 3.5z"/>' +
      '<path class="ico__tri" d="M25.5 19.5c-.4 8.3-.3 16.7.3 25.1 7.2-4 13.9-8.2 20.6-12.6-6.8-4.3-13.7-8.5-20.9-12.5z"/></svg>',
    out:
      '<svg class="ico ico--out" viewBox="0 0 16 16" aria-hidden="true" focusable="false">' +
      '<path d="M4.5 11.5 11.3 4.7M6.2 4.4h5.3v5.4"/></svg>',
    back:
      '<svg class="ico ico--back" viewBox="0 0 16 16" aria-hidden="true" focusable="false">' +
      '<path d="M12.5 8H3.8M7.4 4.4 3.8 8l3.6 3.6"/></svg>'
  };

  // Spotify / Apple Music / YouTube for one song, as a list of real links.
  function platformLinks(song) {
    var items = [];
    if (song.spotify) items.push(['Spotify', song.spotify]);
    if (song.apple) items.push(['Apple Music', song.apple]);
    if (song.youtube) items.push(['YouTube', 'https://www.youtube.com/watch?v=' + song.youtube]);
    return items.map(function (it) {
      return '<li><a href="' + esc(it[1]) + '" target="_blank" rel="noopener noreferrer">' +
             esc(it[0]) + ICON.out + '<span class="vh"> (opens in a new tab)</span></a></li>';
    }).join('');
  }

  // A player that costs nothing until it's pressed: a print of one of the
  // photos and a play mark. Pressing it swaps in YouTube's own player, so
  // nothing loads from YouTube — and nothing tracks a visitor — before then.
  function deckHTML(o) {
    return [
      '<div class="deck" data-yt="' + esc(o.youtube) + '" data-title="' + esc(o.title) + '">',
      '  <button class="deck__play" type="button" aria-label="' + esc('Play ' + o.title + ' (YouTube)') + '">',
      '    <span class="deck__still" data-art="' + esc(o.title) + '" data-img="' + esc(o.img || '') + '"' +
           ' data-size="lg" data-alt=""></span>',
      '    ' + ICON.play,
      '  </button>',
      '</div>',
      '<a class="deck__out" href="https://www.youtube.com/watch?v=' + esc(o.youtube) + '"' +
      ' target="_blank" rel="noopener noreferrer">no sound? watch on YouTube' + ICON.out + '</a>'
    ].join('');
  }

  // ---------------------------------------------------------------
  // Views
  // ---------------------------------------------------------------
  function viewHome() {
    // One tile per song, in content order. Each release opens with a
    // spine — the release's name in its own colour — like the edge of the
    // record sleeve sitting before its tracks.
    var lastRelease = null;
    var tiles = SONGS.map(function (p, i) {
      var rel = releaseOf(p);
      var spine = '';
      if (p.release !== lastRelease) {
        lastRelease = p.release;
        spine = [
          '<div class="spine reveal" style="--rel:' + esc(rel.color || '#b41e28') + '">',
          '  <span class="spine__title">' + esc(rel.title || '') + '</span>',
          '  <span class="spine__meta">' + esc(rel.type || '') + ' &middot; ' + esc(rel.year || '') +
               (rel.with ? ' &middot; with ' + esc(rel.with) : '') + '</span>',
          '</div>'
        ].join('');
      }
      return spine + [
        '<a class="tile reveal" href="#/song/' + p.slug + '"',
        '   data-art="' + esc(p.title) + '"',
        '   data-img="' + esc(p.img || '') + '"',
        '   data-alt="" data-n="' + (i + 1) + '"',
        '   style="--i:' + (i % 6) + ';--rel:' + esc(rel.color || '#b41e28') + '">',
        '  <span class="tile__index">' + pad2(p.track || i + 1) + '</span>',
        '  <span class="tile__art"></span>',
        '  <span class="tile__meta">',
        '    <span class="tile__name">',
        '      <span class="tile__title">' + esc(p.title) + '</span>',
        p.feat ? '      <span class="tile__feat">ft. ' + esc(p.feat) + '</span>' : '',
        '    </span>',
        '    <span class="tile__status">' + esc(p.length || '') + '</span>',
        '  </span>',
        '</a>'
      ].join('');
    }).join('');

    var l1 = HERO.lineOne || { from: '', to: '' };
    var l2 = HERO.lineTwo || { from: '', to: '' };

    // The ID file to the right of the wordmark. No file in content and
    // the name simply takes the full width.
    var file = viewFile();

    return [
      '<section class="hero">',
      '  <div class="hero__main">',
      '    <div class="hero__text">',
      '      <h1 class="hero__title reveal" id="wordmark" aria-label="' +
             esc((SITE.artistName || '') + ' — ' + (SITE.givenName || '')) + '">',
      '        <span class="ln" aria-hidden="true">' + glyphs(l1.from, l1.to) + '</span>',
      '        <span class="ln ln--outline" aria-hidden="true">' + glyphs(l2.from, l2.to) + '</span>',
      '      </h1>',
      // The file's typed label already carries the given name, so the
      // small caption under the wordmark only appears without one.
      (file ? '' : '      <p class="hero__alt" aria-hidden="true">' + esc(SITE.givenName || '') + '</p>'),
      '      <p class="hero__line reveal">' + esc(HERO.statement || '') + '</p>',
      '    </div>',
      file,
      '  </div>',
      '</section>',

      viewBand(),

      // no songs in content.json, no empty section
      SONGS.length ? [
        '<section class="work">',
        '  <header class="sec-head reveal"><h2>songs</h2><span>' + SONGS.length + '</span></header>',
        // Plain grid by default. mountWall turns it into the pinned
        // horizontal track only when the browser can actually handle it,
        // so no JS or a touch screen still gets something sensible.
        '  <div class="wall">',
        '    <div class="wall__stage">',
        '      <div class="wall__track">' + tiles + '</div>',
        '      <p class="wall__count" aria-hidden="true"><span data-count>01</span> / ' +
               pad2(SONGS.length) + '</p>',
        '    </div>',
        '  </div>',
        '</section>'
      ].join('') : '',

      viewSocial()
    ].join('');
  }

  // --- now playing ---------------------------------------------------------
  // The band right under the first screen: the lead song, its links, and a
  // player that loads only when pressed. It takes the release's colour.
  function viewBand() {
    if (!NOW || !NOW.song) return '';
    var found = findSong(NOW.song);
    if (!found) return '';
    var song = found.p;
    var rel = releaseOf(song);
    var video = NOW.youtube || song.youtube;
    if (!video) return '';

    var meta = (song.feat ? 'ft. ' + esc(song.feat) + ' &middot; ' : '') +
               'from ' + esc(rel.title || '') + (rel.year ? ', ' + esc(rel.year) : '');

    return [
      '<section class="band" style="--rel:' + esc(rel.color || '#b41e28') + '" aria-labelledby="band-title">',
      '  <div class="band__text reveal">',
      '    <h2 class="band__title" id="band-title"><a href="#/song/' + song.slug + '">' + esc(song.title) + '</a></h2>',
      '    <p class="band__meta">' + meta + '</p>',
      '    <p class="band__status" data-deck-status aria-live="polite">' +
             esc(NOW.label || 'on YouTube') + '</p>',
      '    <ul class="links band__links" aria-label="' + esc(song.title) + ' elsewhere">' + platformLinks(song) + '</ul>',
      SITE.releasedAs
        ? '    <p class="band__alias">released as ' + esc(SITE.releasedAs) + '</p>'
        : '',
      '  </div>',
      '  <div class="band__deck reveal">',
      deckHTML({ youtube: video, title: song.title + (NOW.label ? ' — ' + NOW.label : ''), img: song.img }),
      '  </div>',
      '</section>'
    ].join('');
  }

  // --- the ID file ---------------------------------------------------------
  // A photocopied portrait with notes written around it. The label and the
  // photo come from hero.file in content.json; the notes copy the song in
  // nowPlaying, so they change when it does. The halftone itself is made by
  // the build. The pen lines are inline SVG so they can draw themselves in.
  var PEN = {
    title:  '<svg class="ink file__title-line" viewBox="0 0 140 40" preserveAspectRatio="none" aria-hidden="true">' +
            '<path pathLength="1" d="M3 4 C 38 1.5, 92 6.5, 137 3"/>' +
            '<path pathLength="1" d="M9 6 C 2 15, 3 27, 13 35 M7 30.5 L 13.5 35.5 L 16 28.5"/></svg>',
    role:   '<svg class="ink" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">' +
            '<path pathLength="1" d="M2 5.5 C 28 8.5, 62 2, 98 5"/></svg>',
    oval:   '<svg class="ink" viewBox="0 0 300 40" preserveAspectRatio="none" aria-hidden="true">' +
            '<path pathLength="1" d="M152 3 C 62 1, 6 9, 5 21 C 4 34, 82 39, 162 38 C 246 37, 297 31, 296 19 C 295 7, 232 1.5, 126 5.5"/></svg>',
    arrow:  '<svg class="ink file__arrow" viewBox="0 0 56 48" aria-hidden="true">' +
            '<path pathLength="1" d="M3 6 C 5 29, 25 42, 50 36 M41.5 30.5 L 51 36 L 42.5 42.5"/></svg>',
    swash:  '<svg class="ink" viewBox="0 0 120 20" preserveAspectRatio="none" aria-hidden="true">' +
            '<path pathLength="1" d="M4 15 C 26 5, 58 19, 116 6"/></svg>'
  };

  function viewFile() {
    var F = HERO.file;
    if (!F || !F.portrait) return '';
    var N = fileNotes();

    // The build writes the halftone and a matching colour crop. If it
    // hasn't been run since the photo changed, fall back to the plain
    // photo (greyed by CSS) rather than an empty box.
    var base = (window.KLMedia && window.KLMedia.base) || 'art/';
    var made = window.KLMedia && window.KLMedia.file;
    var built = !!(made && made.id === F.portrait);
    var ht = built ? base + made.ht : base + 'sm/' + F.portrait + '.webp';
    var color = built ? base + made.color : base + 'lg/' + F.portrait + '.webp';

    var who = SITE.givenName || SITE.artistName || '';

    // contact lines are real links, written in the hand
    var contact = [];
    if (SITE.email) {
      contact.push('<a href="mailto:' + esc(SITE.email) + '">' + esc(SITE.email) + '</a>');
    }
    if (SITE.phone) {
      contact.push('<a href="tel:' + esc(SITE.phone.replace(/[^+\d]/g, '')) + '">' + esc(SITE.phone) + '</a>');
    }
    var firstLink = LINKS.filter(function (l) { return l && l.url; })[0];
    if (firstLink) {
      contact.push('<a href="' + esc(firstLink.url) + '" target="_blank" rel="noopener noreferrer">' +
                   esc(firstLink.label || firstLink.url) + '</a>');
    }

    var since = '';
    if (F.sinceYear) {
      since = ' since <span class="file__year">' + esc(String(F.sinceYear)) + PEN.oval + '</span>';
    }

    var take = [N.take, N.year].filter(Boolean).map(esc).join(' &middot; ');

    return [
      '<figure class="file reveal" aria-label="' + esc('ID file — ' + who) + '">',
      '  <div class="file__band" aria-hidden="true"></div>',

      N.title
        ? '  <div class="file__head"><p class="hand file__title" data-ink style="--d:0">' + esc(N.title) + '</p>' + PEN.title + '</div>'
        : '',

      (N.spec || N.length)
        ? '  <p class="file__dim" data-ink style="--d:1">' +
          '<span class="file__dash" aria-hidden="true">1&mdash; &mdash; &mdash; &rarr;</span>' +
          (N.spec ? '<span class="file__box">' + esc(N.spec) + '</span>' : '') +
          (N.length ? '<span>' + esc(N.length) + '</span>' : '') + '</p>'
        : '',

      '  <div class="file__stack">',
      '    <span class="file__ghost file__ghost--l" aria-hidden="true"><img src="' + esc(ht) + '" alt="" decoding="async"></span>',
      '    <div class="file__photo">',
      '      <span class="copier copier--file" aria-hidden="true"></span>',
      '      <img class="file__color" src="' + esc(color) + '" alt="' + esc(who) + '" decoding="async">',
      '      <img class="file__ht" src="' + esc(ht) + '" alt="" aria-hidden="true" decoding="async"' +
             (built ? '' : ' style="filter:grayscale(1) contrast(1.15)"') + '>',
      '    </div>',
      F.number ? '    <span class="file__no" aria-hidden="true">' + esc(F.number) + '</span>' : '',
      '    <span class="file__ghost file__ghost--r" aria-hidden="true"><img src="' + esc(ht) + '" alt="" decoding="async"></span>',
      '  </div>',

      '  <div class="file__side hand">',
      take ? '    <p data-ink style="--d:2">' + take + '</p>' : '',
      contact.length
        ? '    <p class="file__contact" data-ink style="--d:3">CONTACT: ' + contact.join('<br>') + '</p>'
        : '',
      '  </div>',

      '  <div class="file__id">',
      '    <p class="file__label" data-ink style="--d:4">' + esc(F.label || who.toUpperCase()) + '</p>',
      '    <p class="file__since" data-ink style="--d:5"><span class="file__role">' +
             esc(F.role || 'artist') + PEN.role + '</span>' + since + '</p>',
      '  </div>',

      F.photoNote
        ? '  <div class="file__pointer"><p class="hand file__note" data-ink style="--d:6">' + esc(F.photoNote) + '</p>' +
          PEN.arrow.replace('<svg ', '<svg style="--d:6" ') + '</div>'
        : '',

      '  <div class="file__sign">',
      F.signature
        ? '    <p class="hand file__sig" data-ink style="--d:7">' + esc(F.signature) + PEN.swash + '</p>'
        : '',
      '  </div>',
      '</figure>'
    ].join('');
  }

  // Title, who's on it, length, and where it sits: Già Đi / ft. Kriss Ngo /
  // (3:06) / track 02 of 518 · 2025. A single has no track number to give.
  function fileNotes() {
    var found = NOW && NOW.song ? findSong(NOW.song) : null;
    if (!found) return {};
    var song = found.p;
    var rel = releaseOf(song);
    return {
      title: song.title || '',
      spec: song.feat ? 'ft. ' + song.feat : '',
      length: song.length ? '(' + song.length + ')' : '',
      take: rel.type === 'album' && song.track
        ? 'track ' + pad2(song.track) + ' of ' + (rel.title || '')
        : (rel.type || ''),
      year: rel.year ? String(rel.year) : ''
    };
  }

  // --- social list -------------------------------------------------------
  // Only places that exist: a row without a link isn't shown at all.
  function viewSocial() {
    var s = C.social || {};
    var items = (Array.isArray(s.items) ? s.items : []).filter(function (x) { return x && x.url; });
    if (!items.length) return '';

    var rows = items.map(function (it, i) {
      return '<li class="social__row reveal" style="--i:' + (i % 6) + '">' +
        '<a class="social__link" href="' + esc(it.url) + '" target="_blank" rel="noopener noreferrer">' +
        '<span class="social__name">' + esc(it.platform || '') + '</span>' +
        '<span class="social__handle">' + esc(it.handle || '') + '</span>' +
        '<span class="social__mark" aria-hidden="true">' + ICON.out + '</span>' +
        '<span class="vh"> (opens in a new tab)</span></a></li>';
    }).join('');

    return [
      '<section class="social">',
      '  <header class="sec-head reveal"><h2>' + esc(s.title || 'elsewhere') + '</h2></header>',
      '  <ul class="social__list">' + rows + '</ul>',
      '</section>'
    ].join('');
  }

  // --- horizontal project wall -------------------------------------------
  // Native scroll, one transform. The outer section is made tall enough to
  // act as a runway; a sticky stage pins for its duration and the track
  // slides left by exactly its own overflow.
  function mountWall() {
    var wall = app.querySelector('.wall');
    if (!wall) return;

    var stage = wall.querySelector('.wall__stage');
    var track = wall.querySelector('.wall__track');
    if (!stage || !track) return;

    var coarse = window.matchMedia('(hover: none), (pointer: coarse)').matches;
    if (coarse || reduceMotion) return;   // stays a normal grid

    wall.classList.add('is-pinned');

    var alive = true;
    var distance = 0;

    // "04 / 15": which song is in front. Tile positions are measured once
    // per resize; each frame only compares numbers.
    var countEl = wall.querySelector('[data-count]');
    var tiles = Array.prototype.slice.call(track.querySelectorAll('.tile'));
    var tileX = [];
    var shown = -1;

    // A wheel notch scrolls the page 120px instantly, so mapping scroll to
    // transform 1:1 left the track still for five frames then jumping the
    // whole 120 at once — stuttery even at a steady 60fps. Instead the
    // track eases toward where the scroll says it should be, so every
    // frame moves a little. WALL_EASE is the dial: higher is tighter and
    // more literal, lower is floatier and lags further behind.
    // With smooth scrolling on, the scroll itself already glides, so the
    // track follows it exactly instead of easing a second time.
    var WALL_EASE = LENIS ? 1 : 0.11;
    var current = 0;
    var raf = null;

    function measure() {
      if (!alive) return;
      tileX = tiles.map(function (t) { return t.offsetLeft + t.offsetWidth / 2; });
      distance = Math.max(0, track.scrollWidth - window.innerWidth);
      // runway = one screen to pin, plus exactly the overflow to travel
      wall.style.height = (window.innerHeight + distance) + 'px';
      current = readTarget();
      draw();
      kick();
    }

    function readTarget() {
      if (distance <= 0) return 0;
      var top = docTop(wall) - window.pageYOffset;
      var progress = Math.min(1, Math.max(0, -top / distance));
      return -progress * distance;
    }

    function draw() {
      // sub-pixel on purpose — rounding to whole px reintroduces the steps
      track.style.transform = 'translate3d(' + current.toFixed(2) + 'px,0,0)';

      if (!countEl || !tileX.length) return;
      // "In front" is the song nearest a point that slides from the left
      // quarter of the screen to the right as the wall runs out, so the
      // count reaches 15 / 15 when the last song is in view.
      var progress = distance > 0 ? Math.min(1, Math.max(0, -current / distance)) : 0;
      var focus = window.innerWidth * (0.25 + 0.6 * progress) - current;
      var best = 0;
      for (var i = 1; i < tileX.length; i++) {
        if (Math.abs(tileX[i] - focus) < Math.abs(tileX[best] - focus)) best = i;
      }
      if (best !== shown) {
        // the digits roll the way the wall is going — up going forward
        var first = shown < 0, up = best > shown;
        shown = best;
        countEl.textContent = String(best + 1).padStart(2, '0');
        if (!first && !reduceMotion) {
          countEl.classList.remove('roll-up', 'roll-down');
          void countEl.offsetWidth;
          countEl.classList.add(up ? 'roll-up' : 'roll-down');
        }
      }
    }

    function frame() {
      var diff = readTarget() - current;

      // Close enough: land exactly and stop the loop rather than burning
      // frames forever on a fraction of a pixel.
      if (Math.abs(diff) < 0.08) {
        current += diff;
        draw();
        raf = null;
        return;
      }

      current += diff * WALL_EASE;
      draw();
      raf = requestAnimationFrame(frame);
    }

    function kick() {
      if (raf === null) raf = requestAnimationFrame(frame);
    }

    // The router asks the wall where a song is, and to jump (not glide)
    // after it has put the page somewhere.
    var api = WALL = {
      snap: function () { current = readTarget(); draw(); },
      yFor: function (tile) {
        var i = tile ? tiles.indexOf(tile) : -1;
        var along = i < 0 ? 0 : Math.min(distance, Math.max(0, tileX[i] - window.innerWidth / 2));
        return docTop(wall) + along;
      }
    };

    // Keyboard: a tile that takes focus brings the wall round to it. The
    // stage can't scroll itself (overflow: clip), so the page does the
    // moving and the track follows, the same as with the wheel.
    track.addEventListener('focusin', function (e) {
      var tile = e.target.closest ? e.target.closest('.tile') : null;
      if (!tile || tiles.indexOf(tile) < 0) return;
      stage.scrollLeft = 0;
      var b = tile.getBoundingClientRect();
      if (isPinned() && b.left >= 0 && b.right <= window.innerWidth) return;   // already in view
      jumpTo(api.yFor(tile));
    });

    // Sideways: a trackpad swipe, or shift + wheel on a mouse, runs the
    // wall as well. Only while it's pinned, and at either end the gesture
    // goes back to the browser.
    function along() { return window.pageYOffset - docTop(wall); }
    function isPinned() {
      var at = along();
      return at >= -1 && at <= distance + 1;
    }
    // where the page is heading (with smooth scrolling, a little ahead of
    // where it is)
    function heading() { return (LENIS ? LENIS.targetScroll : window.pageYOffset) - docTop(wall); }
    function runs(move) {
      var at = heading();
      return !((move < 0 && at <= 0) || (move > 0 && at >= distance));
    }
    // never past either end of the wall, however hard the flick
    function within(move) {
      var at = heading();
      return Math.max(-at, Math.min(distance - at, move));
    }
    function moveWall(by, immediate) {
      if (!by) return;
      // programmatic: false makes each swipe add to where the glide is
      // heading, the way wheel turns do, instead of restarting from where
      // the page happens to be mid-glide
      if (LENIS) LENIS.scrollTo(LENIS.targetScroll + by, immediate ? { immediate: true, force: true } : { programmatic: false });
      else window.scrollBy(0, by);
    }
    // sideways gestures here are the wall's, not the smooth scroller's
    stage.setAttribute('data-lenis-prevent-horizontal', '');

    stage.addEventListener('wheel', function (e) {
      var dx = e.deltaX, dy = e.deltaY;
      if (e.shiftKey && !dx) { dx = dy; dy = 0; }
      if (Math.abs(dx) <= Math.abs(dy) || !isPinned()) return;   // mostly vertical: the page's
      var unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
      var move = dx * unit;
      if (!runs(move)) return;
      e.preventDefault();
      moveWall(within(move), false);
    }, { passive: false });

    // A finger dragged sideways on a touch-screen laptop does the same.
    // (Phones and tablets get the plain grid, so this is the rare case.)
    var touch = null;
    stage.addEventListener('touchstart', function (e) {
      touch = e.touches.length === 1
        ? { x: e.touches[0].clientX, y: e.touches[0].clientY, axis: null }
        : null;
    }, { passive: true });
    stage.addEventListener('touchmove', function (e) {
      if (!touch || e.touches.length !== 1) { touch = null; return; }
      var t = e.touches[0];
      var dx = touch.x - t.clientX, dy = touch.y - t.clientY;
      if (!touch.axis) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        touch.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      }
      if (touch.axis !== 'x' || !isPinned()) return;
      touch.x = t.clientX; touch.y = t.clientY;
      if (!runs(dx)) return;
      if (e.cancelable) e.preventDefault();
      moveWall(within(dx), true);
    }, { passive: false });
    ['touchend', 'touchcancel'].forEach(function (type) {
      stage.addEventListener(type, function () { touch = null; }, { passive: true });
    });

    window.addEventListener('scroll', kick, { passive: true });
    window.addEventListener('resize', measure);

    measure();
    // the release spines are set in the webfont, so their width — and the
    // length of the runway — can change once it arrives
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(measure);

    // Scroll and resize are on window, so they outlive the DOM that
    // render() throws away. Without this, every trip back to the songs
    // leaves another handler running against a detached element.
    teardowns.push(function () {
      alive = false;
      if (WALL === api) WALL = null;
      window.removeEventListener('scroll', kick);
      window.removeEventListener('resize', measure);
      if (raf !== null) cancelAnimationFrame(raf);
    });
  }

  // --- song page: the song's own world, then its track sheet -------------
  // The top is the release's ground (the same field as the band on the
  // home page) with the track number set huge in outline. Below it, on
  // paper, the track sheet: the facts, the credits, frames from the shoot,
  // and — once Khang adds them — lyrics, notes and gear. Every part only
  // appears when it has something real in it.
  var PEN_FRAME =
    '<svg class="ink sheet__pick" viewBox="0 0 200 160" preserveAspectRatio="none" aria-hidden="true">' +
    '<path pathLength="1" d="M14 9 C 70 4, 140 6, 189 11 C 194 52, 192 104, 190 151 C 130 156, 66 155, 9 150 C 5 104, 7 52, 11 6"/></svg>';

  function fmtDate(iso) {
    var d = iso ? new Date(iso + 'T00:00:00Z') : null;
    if (!d || isNaN(d)) return '';
    try {
      return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(d);
    } catch (e) { return iso; }
  }

  // one line per role, in the order the roles first appear
  function creditRows(credits) {
    var order = [], names = {};
    (credits || []).forEach(function (c) {
      if (!c || !c.role || !c.name) return;
      if (!names[c.role]) { names[c.role] = []; order.push(c.role); }
      if (names[c.role].indexOf(c.name) < 0) names[c.role].push(c.name);
    });
    return order.map(function (role) {
      return '<div><dt>' + esc(role) + '</dt><dd>' + names[role].map(esc).join(', ') + '</dd></div>';
    }).join('');
  }

  // The song's photo with the frames shot either side of it, like a strip
  // cut from the contact sheet. The frame numbers are the camera's own.
  function shootFrames(img) {
    // only a photo from the stills set has frames either side of it; song
    // artwork (a cover) isn't a frame from the shoot
    var inSet = STILLS.some(function (s) { return s.img === img; });
    if (!img || !inSet) return '';
    var sorted = STILLS.slice().sort(function (a, b) { return String(a.img).localeCompare(String(b.img)); });
    var at = -1;
    for (var i = 0; i < sorted.length; i++) if (sorted[i].img === img) { at = i; break; }
    var strip = at < 0 ? [{ img: img, cap: '' }]
      : sorted.slice(Math.max(0, Math.min(at - 1, sorted.length - 3)), Math.max(0, Math.min(at - 1, sorted.length - 3)) + 3);
    return strip.map(function (f) {
      var pick = f.img === img;
      var no = String(f.img).replace(/\D/g, '');
      var name = (f.cap ? f.cap + ' — ' : '') + 'frame ' + no;
      return [
        '<button class="still sheet__frame' + (pick ? ' is-pick' : '') + '" type="button"',
        '        data-art="' + esc(f.cap || no) + '" data-img="' + esc(f.img) + '"',
        '        data-alt="" data-name="' + esc(name) + '">',
        '  <span class="still__art"></span>',
        pick ? '  ' + PEN_FRAME : '',
        '  <span class="sheet__frame-no">' + esc(no) + (f.cap ? ' <span>' + esc(f.cap) + '</span>' : '') + '</span>',
        '</button>'
      ].join('');
    }).join('');
  }

  function lyricsHTML(text) {
    return String(text).trim().split(/\n\s*\n/).map(function (stanza) {
      return '<p>' + stanza.split('\n').map(esc).join('<br>') + '</p>';
    }).join('');
  }

  function viewSong(slug) {
    var found = findSong(slug);
    if (!found) return viewMissing();

    var p = found.p;
    var rel = releaseOf(p);
    var prev = SONGS[(found.i - 1 + SONGS.length) % SONGS.length];
    var next = SONGS[(found.i + 1) % SONGS.length];
    var inRelease = SONGS.filter(function (s) { return s.release === p.release; }).length;
    var album = rel.type === 'album' && p.track;

    var meta = (p.feat ? 'ft. ' + esc(p.feat) + ' &middot; ' : '') +
               'from ' + esc(rel.title || '') + (rel.year ? ', ' + esc(rel.year) : '');

    var facts = [
      album ? ['track', pad2(p.track) + ' of ' + pad2(inRelease)] : null,
      p.length ? ['length', '<span class="sheet__len">' + esc(p.length) + PEN.oval + '</span>'] : null,
      ['release', esc(rel.title || '') + (rel.type ? ' (' + esc(rel.type) + ')' : '')],
      rel.with ? ['with', esc(rel.with)] : null,
      p.feat ? ['featuring', esc(p.feat)] : null,
      rel.released ? ['out', esc(fmtDate(rel.released))] : null,
      SITE.releasedAs ? ['released as', esc(SITE.releasedAs)] : null
    ].filter(Boolean).map(function (f) {
      return '<div><dt>' + f[0] + '</dt><dd>' + f[1] + '</dd></div>';
    }).join('');

    var credits = creditRows(p.credits);
    var gear = (p.gear || []).filter(Boolean);
    var frames = shootFrames(p.img);

    return [
      '<article class="song" style="--rel:' + esc(rel.color || '#b41e28') + '">',

      // the song's own world
      '  <section class="song__world">',
      '    <a class="back" href="#/songs">' + ICON.back + 'all songs</a>',
      '    <div class="song__top">',
      '      <header class="song__head">',
      album ? '        <p class="song__no" aria-hidden="true">' + pad2(p.track) + '</p>' : '',
      '        <h1 class="song__title reveal">' + esc(p.title) + '</h1>',
      '        <p class="song__meta reveal">' + meta + '</p>',
      '        <ul class="links song__links reveal" aria-label="' + esc(p.title) + ' elsewhere">' + platformLinks(p) + '</ul>',
      '      </header>',
      p.youtube
        ? '      <div class="song__deck reveal">' + deckHTML({ youtube: p.youtube, title: p.title, img: p.img }) + '</div>'
        : '      <div class="song__deck song__deck--still reveal" data-art="' + esc(p.title) + '" data-img="' + esc(p.img || '') + '" data-size="lg" data-alt=""></div>',
      '    </div>',
      '  </section>',

      // the track sheet, on paper
      '  <section class="sheet" aria-labelledby="sheet-title">',
      '    <h2 class="sheet__label" id="sheet-title">track sheet</h2>',
      '    <div class="sheet__grid">',
      '      <div class="reveal"><h3 class="sheet__sub">details</h3><dl class="sheet__facts">' + facts + '</dl></div>',
      credits
        ? '      <div class="sheet__credits reveal"><h3 class="sheet__sub">credits</h3><dl>' + credits + '</dl>' +
          (rel.rights ? '<p class="sheet__rights">' + esc(rel.rights) + '</p>' : '') + '</div>'
        : '',
      '    </div>',

      p.lyrics && String(p.lyrics).trim()
        ? '    <section class="sheet__part reveal"><h3 class="sheet__sub">lyrics</h3><div class="sheet__lyrics">' + lyricsHTML(p.lyrics) + '</div></section>'
        : '',
      p.notes && String(p.notes).trim()
        ? '    <section class="sheet__part reveal"><h3 class="sheet__sub">notes</h3><p class="sheet__notes">' + esc(p.notes) + '</p></section>'
        : '',
      gear.length
        ? '    <section class="sheet__part reveal"><h3 class="sheet__sub">gear</h3><ul class="sheet__gear">' +
          gear.map(function (g) { return '<li>' + esc(g) + '</li>'; }).join('') + '</ul></section>'
        : '',

      frames
        ? '    <section class="sheet__part sheet__shoot reveal"><h3 class="sheet__sub">from the shoot</h3>' +
          '<div class="sheet__frames">' + frames + '</div>' +
          '<a class="sheet__more" href="#/stills">all ' + STILLS.length + ' photos</a></section>'
        : '',
      '  </section>',

      '  <nav class="pager" aria-label="more songs">',
      '    <a href="#/song/' + prev.slug + '"><span>prev</span>' + esc(prev.title) + '</a>',
      '    <a href="#/song/' + next.slug + '" class="pager__next"><span>next</span>' + esc(next.title) + '</a>',
      '  </nav>',
      '</article>'
    ].join('');
  }

  // The red pen goes over the sheet when it comes into view: the length is
  // circled, the chosen frame is boxed. Reduced motion: it's simply there.
  function mountSheet() {
    var sheet = app.querySelector('.sheet');
    if (!sheet || reduceMotion || !('IntersectionObserver' in window)) return;
    sheet.classList.add('is-armed');
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        e.target.classList.add('is-writing');
        io.unobserve(e.target);
      });
    }, { rootMargin: '0px 0px -20% 0px' });
    Array.prototype.forEach.call(sheet.querySelectorAll('.sheet__facts, .sheet__shoot'), function (el) { io.observe(el); });
    teardowns.push(function () { io.disconnect(); });
  }

  function viewStills() {
    var items = STILLS.map(function (s, i) {
      var m = window.KLMedia && window.KLMedia.images[s.img];
      var tall = m && m.orient === 'portrait' ? ' still--tall' : '';
      return [
        '<button class="still reveal' + tall + '" type="button"',
        '        data-art="' + esc(s.cap) + '"',
        '        data-img="' + esc(s.img) + '"',
        '        data-alt=""',
        '        data-name="' + esc(s.cap) + '" style="--i:' + (i % 6) + '">',
        '  <span class="still__art"></span>',
        '  <span class="still__label">' + esc(s.cap) + '</span>',
        '</button>'
      ].join('');
    }).join('');

    return [
      '<section class="stills">',
      '  <header class="sec-head reveal"><h1>stills</h1><span>' + STILLS.length + (STILLS.length === 1 ? ' photo' : ' photos') + '</span></header>',
      items
        ? '  <div class="stills__grid">' + items + '</div>'
        : '  <p class="stills__empty reveal">No photos here yet.</p>',
      '</section>'
    ].join('');
  }

  function viewAbout() {
    var paras = (ABOUT.paragraphs || []).map(function (t) {
      return '<p class="reveal">' + esc(t) + '</p>';
    }).join('');

    var items = (ABOUT.highlights || []).map(function (h) {
      return '<li class="reveal"><b>' + esc(h.label || '') + '</b>' +
             '<span>' + esc(h.note || '') + '</span></li>';
    }).join('');

    var email = SITE.email || '';
    var phone = SITE.phone || '';

    // tel: wants digits, so strip the spaces people read by
    var tel = phone.replace(/[^\d+]/g, '');

    var row = [];
    if (phone) {
      row.push('<li><a href="tel:' + esc(tel) + '">' + esc(phone) + '</a></li>');
    }
    LINKS.forEach(function (l) {
      if (!l || !l.url) return;
      row.push('<li><a href="' + esc(l.url) + '" target="_blank" rel="noopener noreferrer">' +
               esc(l.label || l.url) + '</a></li>');
    });

    // Headshot goes through the same pipeline as everything else, so it
    // gets the blurred placeholder and the fade-in for free.
    var shot = ABOUT.headshot
      ? '<div class="about__portrait reveal" data-art="portrait"' +
        ' data-img="' + esc(ABOUT.headshot) + '" data-size="lg"' +
        ' data-alt="' + esc(SITE.artistName || 'portrait') + '"></div>'
      : '';

    return [
      '<section class="about">',
      '  <h1 class="about__title reveal">' + esc(ABOUT.title || '') + '</h1>',
      '  <p class="about__handle reveal">' + esc(ABOUT.handleLine || '') +
         ' <b>' + esc(SITE.artistName || '') + '</b>' +
         (SITE.releasedAs ? ', formerly ' + esc(SITE.releasedAs) : '') + '</p>',
      '  <div class="about__cols">',
      shot,
      '    <div class="about__text">' + paras + '</div>',
      '  </div>',
      '  <ul class="about__list">' + items + '</ul>',
      (ABOUT.studio || []).filter(Boolean).length
        ? '  <p class="about__studio reveal"><span class="about__studio-label">in the studio</span> ' +
          ABOUT.studio.filter(Boolean).map(esc).join(' &middot; ') + '</p>'
        : '',
      viewResume(),
      email
        ? '  <a class="contact reveal" href="mailto:' + esc(email) + '">' + esc(email) + '</a>'
        : '',
      row.length ? '  <ul class="links reveal">' + row.join('') + '</ul>' : '',
      '</section>'
    ].join('');
  }

  // --- resume ------------------------------------------------------------
  // A section with "from": "releases" builds itself from the releases list,
  // so a release never has to be typed in two places.
  // Four fields per entry, all optional: period sits in the left column,
  // subtitle tucks under the title, detail runs down the right.
  // Placeholders say TODO in content.json so the build can nag about them;
  // the page itself never shows one.
  function isTodo(v) { return typeof v === 'string' && /\bTODO\b/.test(v); }

  function resumeRows(section) {
    var entries = section.from === 'releases'
      ? RELEASES.map(function (r) {
          var count = SONGS.filter(function (s) { return s.release === r.id; }).length;
          return {
            period: r.year || '',
            title: r.title || '',
            subtitle: (r.type || '') + (r.with ? ' with ' + r.with : ''),
            detail: count + (count === 1 ? ' song' : ' songs')
          };
        })
      : (section.entries || []);

    entries = entries.map(function (e) {
      var clean = {};
      Object.keys(e).forEach(function (k) {
        if (!isTodo(e[k])) clean[k] = e[k];
      });
      return clean;
    }).filter(function (e) { return e.title; });

    return entries.map(function (e) {
      var main = '<span class="cv__title">' + esc(e.title || '') + '</span>';
      if (e.subtitle) {
        main += '<span class="cv__subtitle">' + esc(e.subtitle) + '</span>';
      }

      return [
        '<li class="cv__row">',
        '<span class="cv__period">' + esc(e.period || '') + '</span>',
        '<span class="cv__main">' + main + '</span>',
        '<span class="cv__detail">' + esc(e.detail || '') + '</span>',
        '</li>'
      ].join('');
    }).join('');
  }

  function viewResume() {
    var cv = C.resume || {};
    var sections = (cv.sections || []).map(function (s) {
      var rows = resumeRows(s);
      var text = s.text && !isTodo(s.text) ? s.text : '';
      // nothing real left in it (only TODOs) → the whole section goes
      if (!rows && !text) return '';
      return [
        '<div class="cv__group">',
        '<h3 class="cv__heading">' + esc(s.title || '') + '</h3>',
        text ? '<p class="cv__text">' + esc(text) + '</p>' : '',
        rows ? '<ul class="cv__list">' + rows + '</ul>' : '',
        '</div>'
      ].join('');
    }).join('');

    if (!sections) return '';

    // expandable: false leaves it open, with no button at all
    if (cv.expandable === false) {
      return [
        '<div class="resume resume--open reveal">',
        '  <h2 class="resume__label resume__label--static">' + esc(cv.label || 'resume') + '</h2>',
        '  <div class="resume__inner">' + sections + '</div>',
        '</div>'
      ].join('');
    }

    return [
      '<div class="resume reveal">',
      '  <h2 class="resume__heading"><button class="resume__toggle" type="button" aria-expanded="false" aria-controls="cv">',
      '    <span class="resume__label">' + esc(cv.label || 'resume') + '</span>',
      '    <span class="resume__sign" aria-hidden="true"></span>',
      '  </button></h2>',
      '  <div class="resume__body" id="cv">',
      '    <div class="resume__inner">' + sections + '</div>',
      '  </div>',
      '</div>'
    ].join('');
  }

  function mountResume() {
    var box = app.querySelector('.resume');
    if (!box) return;

    var btn = box.querySelector('.resume__toggle');
    btn.addEventListener('click', function () {
      var open = box.classList.toggle('is-open');
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }

  // --- merch -------------------------------------------------------------
  function viewMerch() {
    var cats = Array.isArray(MERCH.categories) ? MERCH.categories : [];
    var items = Array.isArray(MERCH.featured) ? MERCH.featured : [];
    var catchAll = cats[0] || 'all';

    var bars = cats.map(function (cat, i) {
      return '<button class="bar' + (i === 0 ? ' is-on' : '') + '" type="button"' +
             ' data-cat="' + esc(cat) + '"' +
             ' aria-pressed="' + (i === 0 ? 'true' : 'false') + '">' +
             esc(cat) + '</button>';
    }).join('');

    var cards = items.map(function (p, i) {
      var buyable = p.available === true;

      var buy = buyable
        ? [
            '  <div class="buy">',
            '    <div class="qty" role="group" aria-label="quantity">',
            '      <button class="qty__btn" type="button" data-step="-1" aria-label="one fewer">&minus;</button>',
            '      <input class="qty__n" type="text" inputmode="numeric" value="1"',
            '             aria-label="quantity for ' + esc(p.name || '') + '">',
            '      <button class="qty__btn" type="button" data-step="1" aria-label="one more">+</button>',
            '    </div>',
            '    <button class="btn-add" type="button" data-add="' + esc(p.id || '') + '">add to cart</button>',
            '  </div>'
          ].join('')
        : '  <p class="mitem__soon">' + esc(p.status || 'not available yet') + '</p>';

      return [
        '<article class="mitem reveal" data-cat="' + esc(p.category || '') + '"',
        '         data-id="' + esc(p.id || '') + '" style="--i:' + i + '">',
        '  <div class="mitem__art" data-art="' + esc(p.name || 'merch') + '"',
        '       data-img="' + esc(p.img || '') + '"',
        '       data-alt="' + esc(p.name || '') + '"></div>',
        '  <div class="mitem__meta">',
        '    <span class="mitem__cat">' + esc(p.category || '') + '</span>',
        '    <h3 class="mitem__name">' + esc(p.name || '') + '</h3>',
        p.meta ? '    <p class="mitem__spec">' + esc(p.meta) + '</p>' : '',
        '    <p class="mitem__price">' + esc(money(p.price)) + '</p>',
        '  </div>',
        buy,
        '</article>'
      ].join('');
    }).join('');

    return [
      '<section class="merch">',
      '  <header class="merch__head">',
      '    <h1 class="merch__season reveal">' + esc(MERCH.season || '') + '</h1>',
      MERCH.note ? '    <p class="merch__note reveal">' + esc(MERCH.note) + '</p>' : '',
      '  </header>',
      cats.length
        ? '  <nav class="bars reveal" aria-label="product categories" data-all="' +
          esc(catchAll) + '">' + bars + '</nav>'
        : '',
      '  <header class="sec-head reveal"><h2>best sellers</h2><span>' +
         items.length + (items.length === 1 ? ' piece' : ' pieces') + '</span></header>',
      '  <div class="mgrid">' + cards + '</div>',
      '  <p class="merch__empty" hidden>nothing here yet.</p>',
      '</section>'
    ].join('');
  }

  // Shared by the merch cards and the cart page.
  function mountQtySteppers(scope) {
    var groups = scope.querySelectorAll('.qty');

    Array.prototype.forEach.call(groups, function (group) {
      var input = group.querySelector('.qty__n');
      if (!input) return;

      var clamp = function (n) { return Math.max(1, Math.min(99, n || 1)); };

      group.addEventListener('click', function (e) {
        var btn = e.target.closest('.qty__btn');
        if (!btn) return;
        input.value = clamp(parseInt(input.value, 10) + Number(btn.dataset.step));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      });

      // typing is allowed, nonsense is not
      input.addEventListener('change', function () {
        input.value = clamp(parseInt(input.value, 10));
      });
    });
  }

  function mountMerch() {
    // add-to-cart lives on the merch grid
    var grid = app.querySelector('.mgrid');
    if (grid) {
      mountQtySteppers(grid);

      grid.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-add]');
        if (!btn) return;

        var card = btn.closest('.mitem');
        var input = card && card.querySelector('.qty__n');
        var qty = input ? parseInt(input.value, 10) || 1 : 1;

        window.KLCart.add(btn.dataset.add, qty);

        // brief confirmation, so it's obvious something happened
        btn.classList.add('is-added');
        btn.textContent = 'added';
        setTimeout(function () {
          btn.classList.remove('is-added');
          btn.textContent = 'add to cart';
        }, 1200);
      });
    }

    var nav = app.querySelector('.bars');
    if (!nav) return;

    var catchAll = nav.dataset.all;
    var bars = nav.querySelectorAll('.bar');
    var items = app.querySelectorAll('.mitem');
    var empty = app.querySelector('.merch__empty');

    Array.prototype.forEach.call(bars, function (bar) {
      bar.addEventListener('click', function () {
        var cat = bar.dataset.cat;

        Array.prototype.forEach.call(bars, function (b) {
          var on = b === bar;
          b.classList.toggle('is-on', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });

        var shown = 0;
        Array.prototype.forEach.call(items, function (it) {
          var match = cat === catchAll || it.dataset.cat === cat;
          it.hidden = !match;
          if (match) shown++;
        });

        if (empty) empty.hidden = shown > 0;
      });
    });
  }

  // --- cart --------------------------------------------------------------
  function viewCart() {
    var cart = window.KLCart;
    var lines = cart ? cart.lines() : [];
    var shop = MERCH.shop || {};

    if (!lines.length) {
      return [
        '<section class="cart">',
        '  <h1 class="cart__title reveal">cart</h1>',
        '  <p class="cart__empty reveal">Nothing in here yet.</p>',
        '  <a class="btn-line reveal" href="#/merch">back to merch</a>',
        '</section>'
      ].join('');
    }

    var rows = lines.map(function (l) {
      var p = l.product;
      var name = p ? p.name : 'no longer available';

      return [
        '<li class="line" data-line="' + esc(l.id) + '">',
        '  <div class="line__art" data-art="' + esc(name) + '"',
        '       data-img="' + esc((p && p.img) || '') + '" data-alt="' + esc(name) + '"></div>',
        '  <div class="line__meta">',
        '    <h3 class="line__name">' + esc(name) + '</h3>',
        p && p.meta ? '    <p class="line__spec">' + esc(p.meta) + '</p>' : '',
        '    <p class="line__unit">' + esc(money(l.price)) + ' each</p>',
        '  </div>',
        '  <div class="qty" role="group" aria-label="quantity">',
        '    <button class="qty__btn" type="button" data-step="-1" aria-label="one fewer">&minus;</button>',
        '    <input class="qty__n" type="text" inputmode="numeric" value="' + l.qty + '"',
        '           aria-label="quantity for ' + esc(name) + '">',
        '    <button class="qty__btn" type="button" data-step="1" aria-label="one more">+</button>',
        '  </div>',
        '  <p class="line__total">' + esc(l.total === null ? '—' : money(l.total)) + '</p>',
        '  <button class="line__rm" type="button" data-remove="' + esc(l.id) + '"',
        '          aria-label="remove ' + esc(name) + '">&times;</button>',
        '</li>'
      ].join('');
    }).join('');

    var unpriced = cart.hasUnpriced();

    return [
      '<section class="cart">',
      '  <h1 class="cart__title reveal">cart</h1>',
      '  <ul class="cart__lines">' + rows + '</ul>',
      '  <div class="cart__foot reveal">',
      '    <div class="cart__sum">',
      '      <span>subtotal</span>',
      '      <strong>' + esc(money(cart.subtotal())) + '</strong>',
      '    </div>',
      unpriced
        ? '    <p class="cart__warn">Some items aren&rsquo;t priced yet, so this total is incomplete.</p>'
        : '    <p class="cart__warn">Shipping and tax are worked out at checkout.</p>',
      '    <div class="cart__acts">',
      '      <a class="btn-line" href="#/merch">keep looking</a>',
      '      <a class="btn-solid" href="#/checkout">checkout</a>',
      '    </div>',
      '  </div>',
      '</section>'
    ].join('');
  }

  // --- checkout ----------------------------------------------------------
  // Deliberately no name, address, or card fields. This site is static
  // files with no server behind it — anything typed here would have
  // nowhere to go. The handoff below is where a real processor takes over,
  // collects those details on its own secure pages, and sends the receipt.
  function viewCheckout() {
    var cart = window.KLCart;
    var lines = cart ? cart.lines() : [];
    var shop = MERCH.shop || {};

    if (!lines.length) {
      return [
        '<section class="cart">',
        '  <h1 class="cart__title reveal">checkout</h1>',
        '  <p class="cart__empty reveal">There&rsquo;s nothing to check out.</p>',
        '  <a class="btn-line reveal" href="#/merch">back to merch</a>',
        '</section>'
      ].join('');
    }

    var rows = lines.map(function (l) {
      var name = l.product ? l.product.name : 'no longer available';
      return [
        '<li class="review__row">',
        '<span class="review__qty">' + l.qty + '&times;</span>',
        '<span class="review__name">' + esc(name) + '</span>',
        '<span class="review__total">' + esc(l.total === null ? '—' : money(l.total)) + '</span>',
        '</li>'
      ].join('');
    }).join('');

    var canPay = shop.open === true && !!shop.checkoutUrl;

    var handoff = canPay
      ? '<a class="btn-solid" href="' + esc(shop.checkoutUrl) + '"' +
        ' target="_blank" rel="noopener noreferrer">continue to payment</a>'
      : [
          '<div class="notopen">',
          '  <p>' + esc(shop.closedNote || 'The shop isn’t open yet.') + '</p>',
          '</div>'
        ].join('');

    return [
      '<section class="cart">',
      '  <h1 class="cart__title reveal">checkout</h1>',
      '  <p class="cart__lead reveal">Check the order, then payment and delivery details ' +
         'are handled on the payment provider&rsquo;s own secure pages.</p>',
      '  <ul class="review reveal">' + rows + '</ul>',
      '  <div class="review__sum reveal">',
      '    <span>subtotal</span><strong>' + esc(money(cart.subtotal())) + '</strong>',
      '  </div>',
      '  <div class="cart__acts reveal">',
      '    <a class="btn-line" href="#/cart">back to cart</a>',
      handoff,
      '  </div>',
      '</section>'
    ].join('');
  }

  function refreshCart() {
    if (app.dataset.route !== 'cart') return;
    app.innerHTML = viewCart();
    wireUp();
    // already on screen — don't replay the entrance animation
    Array.prototype.forEach.call(app.querySelectorAll('.reveal'), function (el) {
      el.classList.add('is-in');
    });
  }

  function mountCart() {
    var box = app.querySelector('.cart');
    if (!box || !window.KLCart) return;

    mountQtySteppers(box);

    box.addEventListener('click', function (e) {
      var rm = e.target.closest('[data-remove]');
      if (!rm) return;
      window.KLCart.remove(rm.dataset.remove);
      refreshCart();
    });

    box.addEventListener('change', function (e) {
      var input = e.target.closest('.qty__n');
      if (!input) return;
      var line = input.closest('[data-line]');
      if (!line) return;
      window.KLCart.setQty(line.dataset.line, input.value);
      refreshCart();
    });
  }

  function mountCartBadge() {
    var badge = document.querySelector('[data-cart-count]');
    if (!badge || !window.KLCart) return;

    window.KLCart.subscribe(function (lines, count) {
      badge.textContent = count;
      badge.hidden = count === 0;
    });
  }

  function viewMissing() {
    return '<section class="missing"><h1>this page doesn’t exist</h1>' +
           '<p>The link may be old or mistyped.</p><a href="#/songs">go to the songs</a></section>';
  }

  // ---------------------------------------------------------------
  // Router
  // ---------------------------------------------------------------
  // Every view has a name (for CSS), the nav item it belongs to, and a
  // browser-tab title. The songs live on the home page, so #/songs is the
  // same view landing on the wall instead of the top.
  function resolve() {
    var raw = (location.hash || '#/').replace(/^#/, '');
    var parts = raw.split('/').filter(Boolean).map(function (part) {
      try { return decodeURIComponent(part); } catch (e) { return part; }
    });

    if (!parts.length) return { name: 'home', nav: 'songs', html: viewHome };
    if (parts[0] === 'songs' && parts.length === 1) {
      return { name: 'home', nav: 'songs', anchor: 'songs', title: 'songs', html: viewHome };
    }
    // "project" is the old address; old links still land on the song
    if ((parts[0] === 'song' || parts[0] === 'project') && parts[1]) {
      var found = findSong(parts[1]);
      if (found) {
        return { name: 'song', nav: 'songs', slug: found.p.slug, title: found.p.title,
                 html: function () { return viewSong(found.p.slug); } };
      }
    }
    if (parts[0] === 'stills') return { name: 'stills', nav: 'stills', title: 'stills', html: viewStills };
    if (SHOP_ON && parts[0] === 'merch') return { name: 'merch', nav: 'merch', title: 'merch', html: viewMerch };
    if (SHOP_ON && parts[0] === 'cart') return { name: 'cart', nav: 'cart', title: 'cart', html: viewCart };
    if (SHOP_ON && parts[0] === 'checkout') return { name: 'checkout', nav: 'cart', title: 'checkout', html: viewCheckout };
    if (parts[0] === 'about') return { name: 'about', nav: 'about', title: 'about', html: viewAbout };
    return { name: 'missing', nav: null, title: 'page not found', html: viewMissing };
  }

  var rendering = false;
  var pending = false;          // a click that came in during the fade-out
  var shownHash = null;         // the address the page on screen was drawn for
  var firstRender = true;
  var HOME_TITLE = document.title;
  var lastSong = null;          // the song page just left, for "all songs"
  var WALL = null;              // the pinned wall's controls, while it's on screen

  // Anything a view attaches outside #app has to be removed when that view
  // goes away — window listeners survive innerHTML being replaced.
  var teardowns = [];

  function cleanUp() {
    while (teardowns.length) {
      try { teardowns.pop()(); } catch (e) {}
    }
  }

  function titleFor(route) {
    return route.title ? route.title + ' — ' + (SITE.artistName || '') : HOME_TITLE;
  }

  // Page changes. Where the browser has view transitions the old page and
  // the new one cross-fade under the bar, and a song's photo carries across:
  // its tile (or the band's player) grows into the song page's player, and
  // goes back into its tile on the way out. Elsewhere, and with reduced
  // motion, the plain fade.
  var VT = typeof document.startViewTransition === 'function';

  function onScreen(el) {
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
  }

  // the element showing this song's photo on the page as it is right now
  function photoFor(slug) {
    if (!slug) return null;
    var route = app.dataset.route;
    if (route === 'song') return app.querySelector('.song__deck');
    if (route !== 'home') return null;
    var tile = songTile(slug);
    var art = tile && tile.querySelector('.tile__art');
    if (art && onScreen(art)) return art;
    var deck = NOW && NOW.song === slug ? app.querySelector('.band .deck') : null;
    return deck && onScreen(deck) ? deck : null;
  }

  function render() {
    // A click during a page change isn't dropped: it's drawn as soon as
    // this one lands.
    if (rendering) { pending = true; return; }
    rendering = true;

    if (VT && !firstRender && !reduceMotion) {
      var dest = resolve();
      var slug = dest.name === 'song' ? dest.slug : (app.dataset.route === 'song' ? lastSong : null);
      var from = photoFor(slug);
      var to = null;
      var clear = function () { if (to) to.style.viewTransitionName = ''; };
      if (from) from.style.viewTransitionName = 'kl-photo';
      try {
        var t = document.startViewTransition(function () {
          swap(false);
          to = photoFor(slug);
          if (to) to.style.viewTransitionName = 'kl-photo';
        });
        t.updateCallbackDone.then(settle, function () { settle(); });
        t.finished.then(clear, clear);
        return;
      } catch (e) {
        if (from) from.style.viewTransitionName = '';
      }
    }

    var delay = reduceMotion || firstRender ? 0 : 260;
    app.classList.add('is-leaving');
    setTimeout(function () {
      swap(true);
      requestAnimationFrame(settle);
    }, delay);
  }

  function swap(fade) {
    // the old address for a song page quietly becomes the current one
    if (/^#\/project\//.test(location.hash)) {
      try { history.replaceState(null, '', location.hash.replace('#/project/', '#/song/')); } catch (e) {}
    }

    var route = resolve();
    var arriving = !firstRender;

    closeLightbox(false);   // Back with a photo open shouldn't leave it over the next page
    cleanUp();
    if (route.name === 'song') lastSong = route.slug;
    else if (route.name !== 'home') lastSong = null;

    app.innerHTML = route.html();
    app.dataset.route = route.name;
    document.title = titleFor(route);
    shownHash = location.hash;

    app.classList.remove('is-leaving');
    if (fade) app.classList.add('is-entering');

    wireUp();
    syncNav(route);
    var landed = place(route);
    if (arriving) focusView(route, landed);
    firstRender = false;

    // Back to a page already seen: it's simply there again — nothing on
    // screen replays its entrance.
    if (landed.how === 'restored') {
      app.classList.add('is-restoring');
      setTimeout(function () { app.classList.remove('is-restoring'); }, 450);
    }
  }

  function settle() {
    app.classList.remove('is-entering');
    rendering = false;
    try { window.dispatchEvent(new Event('kl:page')); } catch (e) {}
    if (pending) {
      pending = false;
      if (location.hash !== shownHash) render();
    }
  }

  // Where a freshly drawn page sits. Back and forward (and a reload) put it
  // where it was left; #/songs lands on the wall, on the song just visited
  // if there was one; anything else starts at the top.
  function place(route) {
    var st = history.state;
    var from = route.name === 'home' ? lastSong : null;
    if (route.name === 'home') lastSong = null;

    if (st && typeof st.y === 'number' && st.hash === location.hash) {
      jumpTo(st.y);
      if (WALL) WALL.snap();
      return { how: 'restored' };
    }

    if (route.anchor === 'songs') {
      scrollToSongs(false, from);
      // Webfonts can still change the height of everything above the
      // wall; if nobody has scrolled since, land again once they're in.
      if (firstRender && document.fonts && document.fonts.ready) {
        var y = window.pageYOffset, hash = location.hash;
        document.fonts.ready.then(function () {
          if (location.hash === hash && Math.abs(window.pageYOffset - y) < 2) scrollToSongs(false, from);
        });
      }
      return { how: 'anchor', tile: from ? songTile(from) : null };
    }

    jumpTo(0);
    return { how: 'top' };
  }

  function songTile(slug) {
    var tiles = app.querySelectorAll('.tile');
    for (var i = 0; i < tiles.length; i++) {
      if (tiles[i].getAttribute('href') === '#/song/' + slug) return tiles[i];
    }
    return null;
  }

  // The scroll position that shows the songs: on the pinned wall, the one
  // that brings a given tile (or the start) round; in the plain grid, the
  // heading or the tile just under the bar.
  function songsY(slug) {
    if (!app.querySelector('.wall')) return null;
    var tile = slug ? songTile(slug) : null;
    if (WALL) return WALL.yFor(tile);
    var bar = document.querySelector('.top');
    var target = tile || app.querySelector('.work .sec-head h2');
    if (!target) return null;
    return docTop(target) - (bar ? bar.offsetHeight : 0) - 12;
  }

  function scrollToSongs(smooth, slug) {
    var y = songsY(slug);
    if (y == null) return;
    y = Math.max(0, Math.round(y));
    if (smooth && !reduceMotion) {
      glideTo(y);
    } else {
      jumpTo(y);
      if (WALL) WALL.snap();
    }
  }

  // Focus for keyboard and screen-reader users. After a click it moves to
  // the new page's heading (or, landing back on the wall, to the song just
  // left), so they start where the change is. Back and forward return it to
  // the link that was followed, when that link was followed from the keyboard.
  function focusQuietly(el) {
    if (!el) return;
    if (!el.matches('a[href], button, input, select, textarea, [tabindex]')) {
      el.setAttribute('tabindex', '-1');
    }
    try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); }
  }

  function focusView(route, landed) {
    if (landed.how === 'restored') {
      var st = history.state;
      if (!st || !st.focus) return;
      var links = app.querySelectorAll('a[href]');
      for (var i = 0; i < links.length; i++) {
        if (links[i].getAttribute('href') === st.focus) return focusQuietly(links[i]);
      }
      return;
    }
    if (landed.how === 'anchor') {
      return focusQuietly(landed.tile || app.querySelector('.work .sec-head h2'));
    }
    focusQuietly(app.querySelector('h1') || app.querySelector('h2'));
  }

  function syncNav(route) {
    var links = document.querySelectorAll('[data-nav]');
    for (var i = 0; i < links.length; i++) {
      var on = !!route.nav && links[i].dataset.nav === route.nav;
      links[i].classList.toggle('is-current', on);
      // a song page sits inside "songs" rather than being it
      if (on) links[i].setAttribute('aria-current', route.name === 'song' ? 'true' : 'page');
      else links[i].removeAttribute('aria-current');
    }
  }

  // --- history: where you were, and links to where you already are ------
  var saveTimer = null;

  // The scroll position lives in the history entry itself, so Back finds
  // it again — and a reload, too.
  function remember(extra) {
    if (rendering) return;   // mid-swap, the number belongs to neither page
    var st = { y: Math.round(window.pageYOffset), hash: location.hash };
    if (extra) Object.keys(extra).forEach(function (k) { st[k] = extra[k]; });
    try { history.replaceState(st, ''); } catch (e) {}
  }

  function mountHistory() {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

    window.addEventListener('scroll', function () {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(remember, 200);
    }, { passive: true });
    window.addEventListener('pagehide', function () { remember(); });

    window.addEventListener('hashchange', function () {
      clearTimeout(saveTimer);
      render();
    });

    document.addEventListener('click', function (e) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var a = e.target.closest ? e.target.closest('a[href^="#/"]') : null;
      if (!a) return;
      var href = a.getAttribute('href');

      // leaving this entry: keep where we were (e.detail is 0 when the
      // link was followed with Enter rather than a pointer)
      clearTimeout(saveTimer);
      remember(e.detail === 0 ? { focus: href } : null);

      // Already on the page it points to (the songs are on home): move
      // within the page instead of drawing it again.
      if (rendering || resolve().name !== 'home') return;
      if (href !== '#/' && href !== '#/songs') return;
      e.preventDefault();
      try { history.replaceState(null, '', href); } catch (err) {}
      if (href === '#/songs') {
        document.title = 'songs — ' + (SITE.artistName || '');
        scrollToSongs(true);
        focusQuietly(app.querySelector('.work .sec-head h2'));
      } else {
        document.title = HOME_TITLE;
        glideTo(0);
      }
    });
  }

  // ---------------------------------------------------------------
  // Post-render wiring
  // ---------------------------------------------------------------
  function wireUp() {
    mountArt();
    mountReveals();
    mountMagnetic();
    mountLightbox();
    mountDecks();
    mountName();
    mountResume();
    mountMerch();
    mountCart();
    mountWall();
    mountFile();
    mountSheet();
    mountCentered();
  }

  // --- intro overlay ----------------------------------------------------
  // khangLE resolves into khxngLX, then the overlay lifts. The fade-out
  // itself is a CSS animation; this only fires the letter swap, allows an
  // early skip, and tidies up afterwards.
  var introRunning = false;

  function mountIntro() {
    var intro = document.getElementById('intro');
    if (!intro) return;

    // The head decides before first paint (see index.html): any page but
    // the landing one, or a second visit in the same tab, skips it.
    if (reduceMotion || document.documentElement.classList.contains('no-intro')) {
      intro.remove();
      return;
    }
    try { sessionStorage.setItem('kl:intro', '1'); } catch (e) {}

    introRunning = true;
    if (LENIS) LENIS.stop();
    document.body.classList.add('intro-open');

    var swapTimer = setTimeout(function () {
      intro.classList.add('is-artist');
    }, 1200);

    var endTimer = null;
    var done = false;
    var events = ['click', 'keydown', 'wheel', 'touchstart'];

    function finish() {
      if (done) return;
      done = true;
      clearTimeout(swapTimer);
      clearTimeout(endTimer);
      events.forEach(function (t) { window.removeEventListener(t, skip); });
      introRunning = false;
      if (LENIS) LENIS.start();
      document.body.classList.remove('intro-open');
      if (intro.parentNode) intro.parentNode.removeChild(intro);
      // the ID file waits for this before it starts writing
      try { window.dispatchEvent(new Event('kl:intro-done')); } catch (e) {}
    }

    function skip() {
      if (done) return;
      clearTimeout(swapTimer);
      // land on the artist name rather than cutting away mid-word
      intro.classList.add('is-artist');
      intro.classList.add('is-done');
      endTimer = setTimeout(finish, 480);
    }

    events.forEach(function (t) {
      window.addEventListener(t, skip, { passive: true });
    });

    // CSS clears it at 2.6s + 0.8s; clean up just after
    endTimer = setTimeout(finish, 3600);
  }

  // --- wordmark: khang le → khxngLX ------------------------------------
  // Lands on the given name, then becomes the artist name. Hovering it
  // turns it back, so the given name is always one gesture away.
  function mountName() {
    var mark = app.querySelector('#wordmark');
    if (!mark) return;

    var alt = app.querySelector('.hero__alt');
    var settled = false;

    function setArtist(on) {
      mark.classList.toggle('is-artist', on);
      if (alt) alt.classList.toggle('is-in', on);
    }

    if (introRunning) {
      // The intro is already telling this story. Don't run the same
      // morph a second time behind the overlay — hold the finished
      // state so the hero reads khxngLX the moment it lifts.
      settled = true;
      setArtist(true);
    } else {
      setTimeout(function () {
        settled = true;
        setArtist(true);
      }, reduceMotion ? 0 : 1400);
    }

    if (window.matchMedia('(hover: none), (pointer: coarse)').matches) return;

    // Listen on the two lines, not the h1 — the h1 spans the full page
    // width, so hovering it would fire with the pointer far from the
    // letters. Each .ln is width:max-content, so its box is the text.
    // A counter keeps the state steady while moving between the lines,
    // where leave on one fires before enter on the other.
    var lines = mark.querySelectorAll('.ln');
    var inside = 0;

    Array.prototype.forEach.call(lines, function (ln) {
      ln.addEventListener('mouseenter', function () {
        inside++;
        if (settled) setArtist(false);
      });

      ln.addEventListener('mouseleave', function () {
        inside = Math.max(0, inside - 1);
        if (settled && inside === 0) setArtist(true);
      });
    });
  }

  // --- artwork, generated only when it comes into view --------------
  // --- the copier pass ---------------------------------------------------
  // A print arrives the way a photocopy comes out of the machine: a bar of
  // light runs down the glass and leaves the image behind it. It plays when
  // the print comes into view, once per photo per visit; after that, and
  // with reduced motion, prints simply appear.
  var copied = {};
  var COPY_MS = 1000;

  function copyIn(host, target, img) {
    if (host._copying) return;
    host._copying = true;
    copied[host.dataset.img] = true;
    img.classList.add('is-in');
    var light = document.createElement('span');
    light.className = 'copier';
    light.setAttribute('aria-hidden', 'true');
    target.appendChild(light);
    target.classList.add('is-copying');
    setTimeout(function () {
      light.remove();
      target.classList.remove('is-copying');
      target.style.backgroundImage = '';
    }, COPY_MS + 80);
  }

  function mountArt() {
    var holders = app.querySelectorAll('[data-art]');
    if (!holders.length) return;

    var canCopy = !reduceMotion && 'IntersectionObserver' in window;
    var seenIO = canCopy ? new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        var host = e.target;
        host._seen = true;
        seenIO.unobserve(host);
        if (host._ready) copyIn(host, host._target, host._ready);
      });
    }, { threshold: 0.3 }) : null;
    if (seenIO) teardowns.push(function () { seenIO.disconnect(); });

    // No photo for this one — fall back to generated artwork.
    var generated = function (host, target) {
      var art = window.KLArt.make(host.dataset.art, 700);
      art.className = 'art';
      target.appendChild(art);
      host._art = art;
      requestAnimationFrame(function () { art.classList.add('is-in'); });
    };

    var build = function (host) {
      if (host.dataset.artDone) return;
      host.dataset.artDone = '1';

      var target = host.querySelector('.tile__art, .still__art') || host;
      var id = host.dataset.img;
      var media = window.KLMedia && id ? window.KLMedia.images[id] : null;
      var copy = canCopy && media && !copied[id] &&
                 host.matches('.tile, .still, .deck__still, .about__portrait');
      if (copy) { host._target = target; seenIO.observe(host); }

      if (!media) {
        generated(host, target);
        return;
      }

      // Blurred 24px placeholder sits behind until the real file lands,
      // so the tile is never an empty rectangle.
      target.style.backgroundImage = 'url("' + media.lqip + '")';

      var img = new Image();
      img.className = 'art';
      img.alt = host.dataset.alt || '';
      img.decoding = 'async';

      img.onload = function () {
        host._art = img;              // WebGL samples this
        if (copy) {
          // wait for the print to be in view, then run it through the copier
          host._ready = img;
          if (host._seen) copyIn(host, target, img);
          return;
        }
        img.classList.add('is-in');
        // Once the photo has faded in, drop the placeholder under it. On
        // paper a sliver of it could show along a fractional-pixel edge.
        setTimeout(function () { target.style.backgroundImage = ''; }, 1300);
      };

      img.onerror = function () {
        img.remove();
        target.style.backgroundImage = '';
        generated(host, target);      // missing file shouldn't leave a hole
      };

      img.src = window.KLMedia.base + (host.dataset.size || 'sm') + '/' + id + '.webp';
      target.appendChild(img);
    };

    if (!('IntersectionObserver' in window)) {
      Array.prototype.forEach.call(holders, build);
      return;
    }

    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) {
          build(e.target);
          io.unobserve(e.target);
        }
      });
    }, { rootMargin: '200px' });

    Array.prototype.forEach.call(holders, function (h) {
      // Tiles in the horizontal track start translated off to the right,
      // so the observer wouldn't fire until they slide in and you'd watch
      // them load one at a time. Ten small files — just fetch them.
      if (h.closest && h.closest('.wall__track')) {
        build(h);
        return;
      }
      io.observe(h);
    });
  }

  // --- reveal on scroll ---------------------------------------------
  function mountReveals() {
    var items = app.querySelectorAll('.reveal');
    if (!items.length) return;

    if (reduceMotion || !('IntersectionObserver' in window)) {
      Array.prototype.forEach.call(items, function (el) { el.classList.add('is-in'); });
      return;
    }

    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) {
          e.target.classList.add('is-in');
          io.unobserve(e.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -8% 0px' });

    Array.prototype.forEach.call(items, function (el) { io.observe(el); });
  }

  // --- magnetic buttons ---------------------------------------------
  function mountMagnetic() {
    if (reduceMotion) return;
    if (window.matchMedia('(hover: none), (pointer: coarse)').matches) return;

    var targets = document.querySelectorAll('[data-magnetic]');

    Array.prototype.forEach.call(targets, function (el) {
      if (el.dataset.magWired) return;
      el.dataset.magWired = '1';

      el.addEventListener('mousemove', function (e) {
        var r = el.getBoundingClientRect();
        var mx = e.clientX - (r.left + r.width / 2);
        var my = e.clientY - (r.top + r.height / 2);
        el.style.transform = 'translate(' + mx * 0.32 + 'px,' + my * 0.32 + 'px)';
      });

      el.addEventListener('mouseleave', function () {
        el.style.transform = '';
      });
    });
  }

  // --- stills lightbox ----------------------------------------------
  // --- the photo viewer ------------------------------------------------
  // A real dialog: focus moves into it and comes back to the photo that
  // opened it, the page behind goes inert, Tab stays inside, Escape
  // closes, and the arrow keys (or a swipe) walk the set it came from —
  // the stills page, or a song's strip of frames.
  var LB = { opener: null, items: [], i: -1 };

  function lightboxShow(i) {
    var box = document.getElementById('lightbox');
    var stage = box.querySelector('.lightbox__stage');
    var cap = box.querySelector('.lightbox__caption');
    var n = LB.items.length;
    LB.i = (i + n) % n;
    var btn = LB.items[LB.i];
    var id = btn.dataset.img;
    var media = window.KLMedia && id ? window.KLMedia.images[id] : null;

    stage.innerHTML = '';
    stage.classList.toggle('is-tall', !!media && media.orient === 'portrait');

    if (media) {
      stage.style.backgroundImage = 'url("' + media.lqip + '")';
      var img = new Image();
      img.className = 'art';
      img.alt = btn.dataset.name || '';
      img.onload = function () { img.classList.add('is-in'); };
      img.src = window.KLMedia.base + 'lg/' + id + '.webp';
      stage.appendChild(img);
    } else {
      stage.style.backgroundImage = '';
      var art = window.KLArt.make(btn.dataset.name, 1000);
      art.className = 'art is-in';
      stage.appendChild(art);
    }

    cap.textContent = btn.dataset.name + (n > 1 ? ' — ' + (LB.i + 1) + ' of ' + n : '');
    box.classList.toggle('is-single', n < 2);
  }

  function setInert(on) {
    [app, document.querySelector('.top'), document.querySelector('.foot'), document.querySelector('.skip')]
      .forEach(function (el) { if (el) el.inert = on; });
  }

  function openLightbox(btn) {
    var box = document.getElementById('lightbox');
    var group = btn.closest('.stills__grid, .sheet__frames') || app;
    LB.items = Array.prototype.slice.call(group.querySelectorAll('.still'));
    LB.opener = btn;
    lightboxShow(LB.items.indexOf(btn));
    box.classList.add('is-open');
    box.setAttribute('aria-hidden', 'false');
    setInert(true);
    if (LENIS) LENIS.stop();
    var close = box.querySelector('.lightbox__close');
    var land = function () { try { close.focus({ preventScroll: true }); } catch (e) { close.focus(); } };
    land();
    if (document.activeElement !== close) requestAnimationFrame(land);
  }

  function mountLightbox() {
    var stills = app.querySelectorAll('.still');
    Array.prototype.forEach.call(stills, function (btn) {
      btn.addEventListener('click', function () { openLightbox(btn); });
    });
  }

  // restore: false when the page itself is going away
  function closeLightbox(restore) {
    var box = document.getElementById('lightbox');
    if (!box.classList.contains('is-open')) return;
    box.classList.remove('is-open');
    box.setAttribute('aria-hidden', 'true');
    setInert(false);
    if (LENIS && !introRunning) LENIS.start();
    var opener = LB.opener;
    LB.opener = null;
    if (restore !== false && opener && document.contains(opener)) {
      try { opener.focus({ preventScroll: true }); } catch (e) { opener.focus(); }
    }
  }

  function mountLightboxControls() {
    var box = document.getElementById('lightbox');
    var stage = box.querySelector('.lightbox__stage');

    box.addEventListener('click', function (e) {
      if (e.target.closest('.lightbox__prev')) return lightboxShow(LB.i - 1);
      if (e.target.closest('.lightbox__next')) return lightboxShow(LB.i + 1);
      if (e.target === box || e.target.closest('.lightbox__close')) closeLightbox();
    });

    document.addEventListener('keydown', function (e) {
      if (!box.classList.contains('is-open')) return;
      if (e.key === 'Escape') { e.preventDefault(); return closeLightbox(); }
      if (e.key === 'ArrowRight' && LB.items.length > 1) { e.preventDefault(); return lightboxShow(LB.i + 1); }
      if (e.key === 'ArrowLeft' && LB.items.length > 1) { e.preventDefault(); return lightboxShow(LB.i - 1); }
      if (e.key === 'Tab') {
        // keep focus on the viewer's own controls
        var controls = Array.prototype.filter.call(box.querySelectorAll('button'), function (b) {
          return b.offsetParent !== null;
        });
        if (!controls.length) return;
        var at = controls.indexOf(document.activeElement);
        var next = e.shiftKey ? (at <= 0 ? controls.length - 1 : at - 1) : (at === controls.length - 1 ? 0 : at + 1);
        e.preventDefault();
        controls[next].focus();
      }
    });

    // a sideways swipe on the photo walks the set
    var sx = null, sy = null;
    stage.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) { sx = null; return; }
      sx = e.touches[0].clientX; sy = e.touches[0].clientY;
    }, { passive: true });
    stage.addEventListener('touchend', function (e) {
      if (sx === null || LB.items.length < 2) return;
      var t = e.changedTouches[0];
      var dx = t.clientX - sx, dy = t.clientY - sy;
      sx = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) lightboxShow(LB.i + (dx < 0 ? 1 : -1));
    }, { passive: true });
    stage.addEventListener('touchcancel', function () { sx = null; }, { passive: true });
  }

  // --- the ID file writes itself in ----------------------------------
  // Hidden (.is-armed) the moment it mounts, then written in note by note
  // (.is-writing) once the intro has lifted — so the pen moves where you
  // can see it, not behind the overlay. Reduced motion skips straight to
  // the finished page.
  function mountFile() {
    var file = app.querySelector('.file');
    if (!file) return;

    requestAnimationFrame(function () { file.classList.add('is-in'); });
    if (reduceMotion) return;

    file.classList.add('is-armed');

    var started = false;
    var timer = null;
    function write() {
      if (started) return;
      started = true;
      clearTimeout(timer);
      window.removeEventListener('kl:intro-done', afterIntro);
      file.classList.add('is-writing');
    }
    function afterIntro() { setTimeout(write, 250); }

    if (introRunning) {
      window.addEventListener('kl:intro-done', afterIntro);
      timer = setTimeout(write, 4300);   // never leave the notes hidden
    } else {
      timer = setTimeout(write, 450);
    }

    teardowns.push(function () {
      clearTimeout(timer);
      window.removeEventListener('kl:intro-done', afterIntro);
    });
  }

  // --- colour on touch screens ----------------------------------------
  // Photos are grey prints until hovered. A phone has no hover, so there
  // a photo turns colour while it crosses the middle tenth of the screen
  // and goes back to grey as it leaves.
  function mountCentered() {
    if (!window.matchMedia('(hover: none), (pointer: coarse)').matches) return;
    if (!('IntersectionObserver' in window)) return;

    var targets = app.querySelectorAll(
      '.tile, .still, .about__portrait, .mitem, .file__photo'
    );
    if (!targets.length) return;

    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        e.target.classList.toggle('is-centered', e.isIntersecting);
      });
    }, { rootMargin: '-45% 0px -45% 0px' });

    Array.prototype.forEach.call(targets, function (t) { io.observe(t); });
    teardowns.push(function () { io.disconnect(); });
  }

  // --- players: the print becomes YouTube's player when pressed ----------
  // Only one plays at a time. The iframe goes in only on a press, with the
  // referrer YouTube needs to allow an embed.
  function stopDeck(deck) {
    var frame = deck.querySelector('iframe');
    if (frame) frame.remove();
    deck.classList.remove('is-playing');
  }

  function mountDecks() {
    var decks = app.querySelectorAll('.deck');
    Array.prototype.forEach.call(decks, function (deck) {
      var btn = deck.querySelector('.deck__play');
      if (!btn || !deck.dataset.yt) return;

      btn.addEventListener('click', function () {
        if (deck.classList.contains('is-playing')) return;
        Array.prototype.forEach.call(app.querySelectorAll('.deck.is-playing'), function (d) {
          if (d !== deck) stopDeck(d);
        });

        var frame = document.createElement('iframe');
        frame.className = 'deck__frame';
        frame.src = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(deck.dataset.yt) +
                    '?autoplay=1&rel=0&playsinline=1';
        frame.title = deck.dataset.title || 'YouTube video player';
        frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen; web-share';
        frame.setAttribute('allowfullscreen', '');
        frame.referrerPolicy = 'strict-origin-when-cross-origin';
        deck.appendChild(frame);
        deck.classList.add('is-playing');
        frame.focus();

        var host = deck.closest('.band');
        var status = host && host.querySelector('[data-deck-status]');
        if (status) status.textContent = 'now playing';
        if (host) host.classList.add('is-live');
      });
    });
  }

  // ---------------------------------------------------------------
  // Tile hover → WebGL
  // ---------------------------------------------------------------
  function mountGL() {
    if (!ENABLE_GL) return;
    if (window.matchMedia('(hover: none), (pointer: coarse)').matches) return;
    if (!window.KLGL || !window.KLGL.init()) return;

    document.addEventListener('mouseover', function (e) {
      var tile = e.target.closest && e.target.closest('.tile');
      if (!tile || !tile._art) return;
      window.KLGL.attach(tile, tile._art);
    }, true);

    document.addEventListener('mouseout', function (e) {
      var tile = e.target.closest && e.target.closest('.tile');
      if (!tile) return;
      if (e.relatedTarget && tile.contains(e.relatedTarget)) return;
      window.KLGL.release(tile);
    }, true);

    document.addEventListener('mousemove', function (e) {
      window.KLGL.setMouse(e.clientX, e.clientY);
    }, { passive: true });
  }

  // ---------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------
  function boot() {
    app = document.getElementById('app');
    if (!app) return;

    if (!location.hash) {
      try { history.replaceState(history.state, '', '#/'); } catch (e) { location.replace('#/'); }
    }

    mountSmooth();
    mountHistory();

    // the bar's height, for pages whose ground starts right under it
    var bar = document.querySelector('.top');
    var barHeight = function () {
      if (bar) document.documentElement.style.setProperty('--bar-h', bar.offsetHeight + 'px');
    };
    barHeight();
    window.addEventListener('resize', barHeight);

    // Is a dark release ground under the bar? Then it goes solid (CSS).
    var darkQueued = false;
    var darkCheck = function () {
      darkQueued = false;
      if (!bar) return;
      var h = bar.offsetHeight;
      var on = Array.prototype.some.call(app.querySelectorAll('.band, .song__world'), function (el) {
        var r = el.getBoundingClientRect();
        return r.top < h - 1 && r.bottom > 0;
      });
      bar.classList.toggle('on-dark', on);
    };
    window.addEventListener('scroll', function () {
      if (!darkQueued) { darkQueued = true; requestAnimationFrame(darkCheck); }
    }, { passive: true });
    window.addEventListener('kl:page', darkCheck);

    mountLightboxControls();

    // "skip to content": straight to the page, past the bar
    var skip = document.querySelector('.skip');
    if (skip) skip.addEventListener('click', function (e) {
      e.preventDefault();
      app.setAttribute('tabindex', '-1');
      app.focus();
    });

    // year in the footer
    var y = document.getElementById('year');
    if (y) y.textContent = new Date().getFullYear();

    mountIntro();
    mountCartBadge();
    mountGL();
    render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
