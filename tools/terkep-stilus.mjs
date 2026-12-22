// Generates terkep-stilus/sotet.json, the run map's style: VersaTiles "gray-dark" in grayscale,
// Hungarian names, flat (Mercator) map, tiles from tiles.versatiles.org with only the OpenStreetMap
// attribution. Run it again only to change the look:
//   npm install --no-save @versatiles/style && node tools/terkep-stilus.mjs
import { osm } from '@versatiles/style';
import { writeFileSync, mkdirSync } from 'node:fs';
const tilejson = {
  tilejson: '3.0.0', type: 'vector', minzoom: 0, maxzoom: 14, bounds: [-180, -90, 180, 90],
  tiles: ['https://tiles.versatiles.org/tiles/osm-vector/{z}/{x}/{y}'],
  attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
};
const style = osm({
  theme: 'gray-dark', text: { language: 'hu' }, projection: 'mercator', sky: false, light: false,
  recolor: { saturate: -1 }, urls: { base: 'https://tiles.versatiles.org', osm: tilejson },
});
delete style.metadata;
mkdirSync('terkep-stilus', { recursive: true });
writeFileSync('terkep-stilus/sotet.json', JSON.stringify(style));
console.log('terkep-stilus/sotet.json', JSON.stringify(style).length, 'bytes');
