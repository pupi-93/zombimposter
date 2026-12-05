const { chromium } = require('playwright'); const fs = require('fs');
const PX = +(process.env.PX || 128);
(async () => {
  const b = await chromium.launch(); const p = await b.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const src = fs.readFileSync(process.argv[3] || __dirname + '/icon-draw.js', 'utf8');
  const out = process.argv[2] || __dirname + '/../public/icon';
  await p.setContent(`<script>${src}</script>`);
  const urls = await p.evaluate((PX) => {
    const mk = (n) => { const c = document.createElement('canvas'); c.width = c.height = n; return c; };
    const big = (fn) => { const c = mk(512); fn(c.getContext('2d')); return c; };
    const small = (c) => { const d = mk(PX), x = d.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, PX, PX); return d; };
    const bg = small(big((x) => drawIcon(x, 'bg'))), fg = small(big((x) => drawIcon(x, 'fg'))), top = small(big((x) => drawTop(x)));
    // figures: hard alpha, then a 1px dark outline around them (classic pixel-art read)
    const fx = fg.getContext('2d'), fi = fx.getImageData(0, 0, PX, PX), f = fi.data;
    const solid = new Uint8Array(PX * PX);
    for (let i = 0; i < PX * PX; i++) { solid[i] = f[i * 4 + 3] > 110; if (solid[i]) { const al = f[i * 4 + 3] / 255; for (let k = 0; k < 3; k++) f[i * 4 + k] = Math.min(255, f[i * 4 + k] / al); f[i * 4 + 3] = 255; } else f[i * 4 + 3] = 0; }
    for (let y = 0; y < PX; y++) for (let xx = 0; xx < PX; xx++) { const i = y * PX + xx; if (solid[i]) continue;
      if ((xx > 0 && solid[i - 1]) || (xx < PX - 1 && solid[i + 1]) || (y > 0 && solid[i - PX]) || (y < PX - 1 && solid[i + PX])) { f[i * 4] = 14; f[i * 4 + 1] = 8; f[i * 4 + 2] = 18; f[i * 4 + 3] = 255; } }
    fx.putImageData(fi, 0, 0);
    const bx = bg.getContext('2d'); bx.drawImage(fg, 0, 0); bx.drawImage(top, 0, 0);
    // light ordered dither + posterise
    const im = bx.getImageData(0, 0, PX, PX), a = im.data, q = 16, B = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
    for (let i = 0; i < a.length; i += 4) { const px = (i / 4) % PX, py = (i / 4 / PX) | 0, t = (B[(py % 4) * 4 + (px % 4)] / 16 - 0.5) * q;
      for (let k = 0; k < 3; k++) a[i + k] = Math.max(0, Math.min(255, Math.round((a[i + k] + t) / q) * q)); }
    bx.putImageData(im, 0, 0);
    return [512, 180].map((n) => { const e = mk(n), ex = e.getContext('2d'); ex.imageSmoothingEnabled = false; ex.drawImage(bg, 0, 0, n, n); return e.toDataURL('image/png'); });
  }, PX);
  [512, 180].forEach((n, i) => fs.writeFileSync(`${out}-${n}.png`, Buffer.from(urls[i].split(',')[1], 'base64')));
  console.log(errs); await b.close();
})();
