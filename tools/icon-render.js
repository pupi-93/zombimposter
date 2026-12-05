const { chromium } = require('playwright'); const fs = require('fs');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const src = fs.readFileSync(__dirname + '/icon-draw.js', 'utf8');
  const out = process.argv[2] || __dirname + '/../public/icon';
  await p.setContent(`<canvas id=c width=512 height=512></canvas><script>${src};drawIcon(c.getContext('2d'));</script>`);
  const urls = await p.evaluate(() => [512, 180].map((n) => { const d = document.createElement('canvas'); d.width = d.height = n; const x = d.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, n, n); return d.toDataURL('image/png'); }));
  [512, 180].forEach((n, i) => fs.writeFileSync(`${out}-${n}.png`, Buffer.from(urls[i].split(',')[1], 'base64')));
  console.log(errs); await b.close();
})();
