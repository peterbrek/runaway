// Screenshots for the map change: the comparison page and the run screen at ~3 km on Margitsziget.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
mkdirSync('shots', { recursive: true });
const log = [];
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

const cmp = await browser.newPage({ viewport: { width: 1000, height: 950 }, deviceScaleFactor: 2 });
cmp.on('console', m => log.push('cmp ' + m.type() + ': ' + m.text()));
await cmp.goto('http://localhost:8000/teszt/terkep.html');
await cmp.waitForTimeout(12000);
await cmp.screenshot({ path: 'shots/osszehasonlitas.png' });
log.push('cmp log: ' + await cmp.textContent('#log'));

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
writeFileSync('shots/log.txt', log.join('\n'));
await browser.close();
