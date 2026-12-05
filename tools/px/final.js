const { chromium } = require('playwright'); const fs = require('fs');
const dir = process.argv[2];
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  await p.setContent(`<script>${['lib.js', 'designs.js', 'variants.js'].map((f) => fs.readFileSync(__dirname + '/' + f, 'utf8')).join('\n')}</script>`);
  const out = await p.evaluate(() => { const px = Pix(64); variants.squad(px); return [3, 8].map((k) => px.toCanvas(k).toDataURL('image/png')); });
  fs.writeFileSync(dir + '/icon-192.png', Buffer.from(out[0].split(',')[1], 'base64'));
  fs.writeFileSync(dir + '/icon-512.png', Buffer.from(out[1].split(',')[1], 'base64'));
  await b.close();
})();
