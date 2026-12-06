const { chromium } = require('playwright'); const fs = require('fs');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.setContent(`<script>${fs.readFileSync(__dirname + '/lib.js', 'utf8')}\n${fs.readFileSync(__dirname + '/designs.js', 'utf8')}</script>`);
  const out = await p.evaluate(() => {
    const names = Object.keys(designs), res = {};
    const sheet = document.createElement('canvas'); sheet.width = names.length * 300 + 20; sheet.height = 420; const s = sheet.getContext('2d');
    s.fillStyle = '#1c1c22'; s.fillRect(0, 0, sheet.width, sheet.height);
    names.forEach((n, i) => {
      const px = Pix(64); designs[n](px); const c = px.toCanvas(8); res[n] = c.toDataURL('image/png');
      const ox = 20 + i * 300; s.imageSmoothingEnabled = false; s.drawImage(c, ox, 50, 280, 280);
      s.fillStyle = '#fff'; s.font = 'bold 28px sans-serif'; s.fillText(String(i + 1), ox, 38);
      s.save(); s.beginPath(); s.roundRect(ox + 110, 345, 60, 60, 14); s.clip(); s.imageSmoothingEnabled = true; s.drawImage(c, ox + 110, 345, 60, 60); s.restore();
    });
    res.sheet = sheet.toDataURL('image/png'); return res;
  });
  for (const [k, v] of Object.entries(out)) fs.writeFileSync(`${__dirname}/${k}.png`, Buffer.from(v.split(',')[1], 'base64'));
  console.log(errs); await b.close();
})();
