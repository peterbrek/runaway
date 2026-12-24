// Kiadás: minden feltöltés előtt futtasd (node tools/kiadas.mjs).
// Új kiadás-azonosítót ír a version.json-ba és az index.html-be, és minden saját JS-fájl hivatkozását
// erre az azonosítóra állítja (?v=…). Így a böngésző biztosan az új fájlokat tölti le, az app pedig
// a version.json-ból látja, ha van újabb kiadás, mint amit éppen futtat.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const id = Date.now().toString(36);

// index.html: a kiadás azonosítója és az app.js hivatkozása
const htmlPath = path.join(root, 'index.html');
let html = fs.readFileSync(htmlPath, 'utf8');
if (!/<meta name="runaway-build" content="[^"]*">/.test(html)) throw new Error('index.html: hiányzik a runaway-build meta');
html = html.replace(/<meta name="runaway-build" content="[^"]*">/, `<meta name="runaway-build" content="${id}">`);
html = html.replace(/(src="js\/[\w-]+\.js)\?v=[\w.-]+"/g, `$1?v=${id}"`);
fs.writeFileSync(htmlPath, html);

// js/*.js: a modulok egymásra mutató hivatkozásai
const jsDir = path.join(root, 'js');
for (const f of fs.readdirSync(jsDir).filter(f => f.endsWith('.js'))) {
  const p = path.join(jsDir, f), src = fs.readFileSync(p, 'utf8');
  const out = src.replace(/(from\s+'\.\/[\w-]+\.js)\?v=[\w.-]+'/g, `$1?v=${id}'`);
  if (out !== src) fs.writeFileSync(p, out);
}

fs.writeFileSync(path.join(root, 'version.json'), JSON.stringify({ v: id }) + '\n');
console.log('Kiadás: ' + id);
