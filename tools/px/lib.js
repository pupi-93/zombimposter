// tiny pixel-art toolkit on an N×N grid: every shape is rasterised hard (no AA), colours may be dithered gradients
function Pix(N) {
  const buf = new Array(N * N).fill(null);
  const m = document.createElement('canvas'); m.width = m.height = N; const mx = m.getContext('2d');
  const B = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const self = {
    N, buf,
    set(x, y, c) { x |= 0; y |= 0; if (x >= 0 && y >= 0 && x < N && y < N) buf[y * N + x] = c; },
    get(x, y) { return buf[y * N + x]; },
    // fill a path drawn by fn(ctx); col = colour or (x,y,dither)=>colour
    shape(fn, col) {
      mx.clearRect(0, 0, N, N); mx.fillStyle = '#fff'; mx.strokeStyle = '#fff'; mx.beginPath(); fn(mx);
      const d = mx.getImageData(0, 0, N, N).data;
      for (let i = 0; i < N * N; i++) if (d[i * 4 + 3] > 127) { const x = i % N, y = (i / N) | 0; const c = typeof col === 'function' ? col(x, y, B[(y % 4) * 4 + (x % 4)] / 16) : col; if (c) buf[i] = c; }
    },
    poly(pts, col) { self.shape((c) => { c.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.closePath(); c.fill(); }, col); },
    rect(x, y, w, h, col) { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) { const c = typeof col === 'function' ? col(i, j, B[(j % 4) * 4 + (i % 4)] / 16) : col; if (c && i >= 0 && j >= 0 && i < N && j < N) buf[j * N + i] = c; } },
    circ(cx, cy, r, col) { self.shape((c) => { c.arc(cx, cy, r, 0, 7); c.fill(); }, col); },
    ell(cx, cy, rx, ry, col) { self.shape((c) => { c.ellipse(cx, cy, rx, ry, 0, 0, 7); c.fill(); }, col); },
    line(x0, y0, x1, y1, col, w) { self.shape((c) => { c.lineWidth = w || 1; c.lineCap = 'square'; c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); }, col); },
    // vertical dithered gradient between colour stops [[y,'#hex'],...]
    grad(stops) { const h2r = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
      return (x, y, t) => { for (let k = 0; k < stops.length - 1; k++) { const [y0, c0] = stops[k], [y1, c1] = stops[k + 1]; if (y <= y1 || k === stops.length - 2) { const f = Math.max(0, Math.min(1, (y - y0) / (y1 - y0))); return f > t ? c1 : c0; } } }; },
    // 1px dark outline around everything that matches pred, drawn into empty or background cells
    outline(isFg, col) { const out = []; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { if (isFg[y * N + x]) continue; if ((x > 0 && isFg[y * N + x - 1]) || (x < N - 1 && isFg[y * N + x + 1]) || (y > 0 && isFg[(y - 1) * N + x]) || (y < N - 1 && isFg[(y + 1) * N + x])) out.push(y * N + x); } for (const i of out) buf[i] = col; },
    // run fn, return mask of cells it painted (for outlining a layer)
    layer(fn) { const before = buf.slice(); fn(); return buf.map((c, i) => c !== before[i]); },
    toCanvas(scale) { const c = document.createElement('canvas'); c.width = c.height = N * scale; const x = c.getContext('2d'); for (let i = 0; i < N * N; i++) if (buf[i]) { x.fillStyle = buf[i]; x.fillRect((i % N) * scale, ((i / N) | 0) * scale, scale, scale); } return c; },
  };
  return self;
}
