// The YouTube player inside the liner card (CD-02). One player for the whole visit, created
// when the museum opens, so a click can start a song in the same gesture.

let api = null;
function loadApi() {
  if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
  if (api) return api;
  api = new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { if (prev) prev(); resolve(window.YT); };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.async = true;
    s.onerror = () => reject(new Error('YouTube could not load'));
    document.head.appendChild(s);
    setTimeout(() => reject(new Error('YouTube took too long to load')), 15000);
  });
  return api;
}

export function createPlayer(host, { onState, onError, offline = false } = {}) {
  let player = null, ready = false, pending = null, failed = false, current = null;
  const mount = document.createElement('div');
  host.appendChild(mount);
  if (offline) { failed = true; host.classList.add('is-offline'); }
  else {
    loadApi().then((YT) => {
      player = new YT.Player(mount, {
        width: '100%', height: '100%',
        playerVars: { playsinline: 1, rel: 0, modestbranding: 1 },
        events: {
          onReady: () => { ready = true; if (pending) { run(pending); pending = null; } },
          onStateChange: (e) => onState && onState(e.data),
          // 2 bad id, 5 player error, 100 removed or private, 101/150 the owner turned off embedding
          onError: (e) => { (window.__ytErrors = window.__ytErrors || {})[current] = e.data; if (onError) onError(e.data, current); },
        },
      });
    }).catch(() => { failed = true; host.classList.add('is-offline'); });
  }

  function run(job) {
    current = job.id;
    const opts = { videoId: job.id, startSeconds: job.start || 0 };
    if (job.play) player.loadVideoById(opts); else player.cueVideoById(opts);
  }

  return {
    // call inside a click handler so the browser counts it as the visitor's choice
    play(id, start) { const job = { id, start, play: true }; if (ready) run(job); else pending = job; },
    cue(id, start) { const job = { id, start, play: false }; if (ready) run(job); else pending = job; },
    pause() { pending = null; if (ready) try { player.pauseVideo(); } catch (e) {} },
    get failed() { return failed; },
    dispose() { try { if (player) player.destroy(); } catch (e) {} },
  };
}

// YT.PlayerState: -1 unstarted, 0 ended, 1 playing, 2 paused, 3 buffering, 5 cued
export const PLAYING = 1;
