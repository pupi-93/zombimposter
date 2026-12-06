const { chromium } = require('playwright'); const fs = require('fs');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.setContent(`<script>${['lib.js', 'designs.js', 'variants.js'].map((f) => fs.readFileSync(__dirname + '/' + f, 'utf8')).join('\n')}</script>`);
  const out = await p.evaluate(() => {
    const names = Object.keys(variants), labels = ['1', 'A', 'B', 'C', 'D'], res = {};
    const sheet = document.createElement('canvas'); sheet.width = names.length * 250 + 20; sheet.height = 360; const s = sheet.getContext('2d');
    s.fillStyle = '#1c1c22'; s.fillRect(0, 0, sheet.width, sheet.height);
    names.forEach((n, i) => {
      const px = Pix(64); variants[n](px); const c = px.toCanvas(8); res[n] = c.toDataURL('image/png');
      const ox = 20 + i * 250; s.imageSmoothingEnabled = false; s.drawImage(c, ox, 50, 230, 230);
      s.fillStyle = '#fff'; s.font = 'bold 28px sans-serif'; s.fillText(labels[i], ox, 38);
      s.save(); s.beginPath(); s.roundRect(ox + 85, 290, 60, 60, 14); s.clip(); s.imageSmoothingEnabled = true; s.drawImage(c, ox + 85, 290, 60, 60); s.restore();
    });
    res.vsheet = sheet.toDataURL('image/png'); return res;
  });
  for (const [k, v] of Object.entries(out)) fs.writeFileSync(`${__dirname}/v-${k}.png`, Buffer.from(v.split(',')[1], 'base64'));
  console.log(errs); await b.close();
})();
