// Screenshots for the map change: the comparison page and the run screen at ~3 km on Margitsziget.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
mkdirSync('shots', { recursive: true });
const log = [];
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
const pg = await ctx.newPage();
pg.on('console', m => log.push('app ' + m.type() + ': ' + m.text()));
pg.on('pageerror', e => log.push('app pageerror: ' + e.message));
await pg.goto('http://localhost:8000/?demo&x=25&gpx=teszt/margitsziget.gpx');
await pg.waitForTimeout(1500);
await pg.click('#tmBtns button'); await pg.waitForTimeout(800);
await pg.click('#btnGo'); await pg.waitForTimeout(600);
await pg.click('#btnPlay');
const km = async () => parseFloat((await pg.textContent('#rKm')).replace(',', '.'));
const until = async d => { for (let i = 0; i < 400 && await km() < d; i++) await pg.waitForTimeout(250); };
// vary the speed so the pace colours show
await until(1.2); for (let i = 0; i < 6; i++) await pg.click('#btnSpUp');
await until(1.9); for (let i = 0; i < 14; i++) await pg.click('#btnSpDn');
await until(2.3); for (let i = 0; i < 8; i++) await pg.click('#btnSpUp');
await until(2.95);
await pg.click('#btnPlay'); // pause
await pg.waitForTimeout(5000);
await pg.screenshot({ path: 'shots/futas-3km.png' });
log.push('km at shot: ' + await km());
log.push('attribution: ' + await pg.textContent('#map .leaflet-control-attribution'));
log.push('canvas: ' + await pg.evaluate(() => !!document.querySelector('#map canvas.maplibregl-canvas')));
// finish the run fast and look at the finish screen's map
await pg.click('#btnPlay'); for (let i = 0; i < 30; i++) await pg.click('#btnSpUp');
for (let i = 0; i < 600 && await pg.isHidden('#done'); i++) await pg.waitForTimeout(250);
await pg.waitForTimeout(5000);
await pg.screenshot({ path: 'shots/vege.png' });
log.push('done visible: ' + !(await pg.isHidden('#done')));
log.push('done canvas: ' + await pg.evaluate(() => !!document.querySelector('#doneMap canvas.maplibregl-canvas')));
writeFileSync('shots/log.txt', log.join('\n'));
await browser.close();
