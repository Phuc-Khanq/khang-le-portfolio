// A little unevenness on painted surfaces, so none reads as a flat box. A table of random numbers walked with a
// stride looks the same as asking for a new one per dot, and takes a fraction of the time.
const N = 65536;
const table = new Float32Array(N);
for (let i = 0; i < N; i++) table[i] = Math.random() - 0.5;

export function speckle(ctx, w, h, strength) {
  const img = ctx.getImageData(0, 0, w, h), d = img.data;
  let k = (Math.random() * N) | 0;
  for (let y = 0, i = 0; y < h; y++) {
    k = (k + 7919 + y * 31) & (N - 1);      // every row starts somewhere else: no pattern
    for (let x = 0; x < w; x++, i += 4) {
      const n = table[(k + x) & (N - 1)] * strength;
      d[i] += n; d[i + 1] += n; d[i + 2] += n;
    }
  }
  ctx.putImageData(img, 0, 0);
}
