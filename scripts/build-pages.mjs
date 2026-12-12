// Builds the files-only copy of FlightFinder, for GitHub Pages or any host that
// only serves files:
//
//   node scripts/build-pages.mjs [out-dir]        (default: dist)
//
// A host like that can't run server.js, so this copy can't fetch live fares or
// live aircraft. It runs the server's sample-fare engine in the browser instead
// (assets/js/local-api.js), and every screen with prices says they are samples.
// For live fares, run server.js or deploy to Vercel (see the README).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
// a folder given on the command line is relative to where you run it, like any command
const out = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'dist');

// the parts of the server that also run in a browser, used by local-api.js
const BROWSER_LIB = ['validate', 'sample', 'normalize', 'airlines', 'sellers', 'http'];

// index.html describes the full version. This copy has no server and its fares
// are samples, so these lines are reworded here. Each must appear in index.html
// exactly once: editing one there stops this build instead of shipping it unchanged.
const DEMO_COPY = [
  ['<title>FlightFinder · Real fares, searched privately</title>',
   '<title>FlightFinder demo · Flights, searched privately</title>'],
  ['content="Compare real flight fares from airlines and verified agencies. Searches run through our server, so fare sites never see your IP address. No cookies, no tracking, no unknown sellers."',
   'content="A working demo of FlightFinder with sample fares. The full version compares real fares from airlines and verified agencies through its own server, so fare sites never see your IP address."'],
  ['<h1 class="hero-title">Real fares, searched privately</h1>',
   '<h1 class="hero-title">Flights, searched privately</h1>'],
  ['FlightFinder checks airlines and verified agencies from its own server, so no fare site ever sees your IP address. No cookies, no profile, no unknown sellers.',
   'This demo runs in your browser and shows sample fares, not real prices. The full version checks airlines and verified agencies from its own server, so no fare site ever sees your IP address.'],
  ['Here is how fares move, and how this site keeps your searches from being used against you.',
   'Here is how fares move, and how the full version of FlightFinder keeps your searches from being used against you. This demo shows sample fares instead.'],
  ['Fares, airline logos and live aircraft are all fetched by our server. Fare sites and data feeds never see your IP address.',
   'This demo makes its sample fares in your browser and contacts no fare site or data feed. The full version fetches fares, logos and live aircraft through its own server, so those sources never see your IP address.'],
  ['Our hosting network carries your connection, as it does for every site. FlightFinder’s code never reads, logs or keeps IP addresses.',
   'GitHub Pages hosts this demo. Like any host it carries your connection, and GitHub logs visitors’ IP addresses for security. FlightFinder’s own code never reads, logs or keeps them.'],
  ['<p>Live fares: Google Flights via SerpApi · Live aircraft: adsb.lol ·',
   '<p>Sample fares in this demo · Full version: fares from Google Flights via SerpApi, live aircraft from adsb.lol ·'],
];

if (out === ROOT || out === path.join(ROOT, 'public')) throw new Error(`refusing to build into ${out}`);
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(ROOT, 'public'), out, { recursive: true });

fs.mkdirSync(path.join(out, 'assets', 'lib'), { recursive: true });
for (const name of BROWSER_LIB) {
  fs.copyFileSync(path.join(ROOT, 'lib', `${name}.js`), path.join(out, 'assets', 'lib', `${name}.js`));
}

// mark the page so api.js uses the in-browser engine, then reword it as a demo
const indexFile = path.join(out, 'index.html');
let html = fs.readFileSync(indexFile, 'utf8');
const swap = (from, to) => {
  const at = html.indexOf(from);
  if (at < 0 || html.includes(from, at + 1)) throw new Error(`index.html: expected exactly once: ${from.slice(0, 70)}…`);
  html = html.slice(0, at) + to + html.slice(at + from.length);
};
const anchor = '<meta charset="utf-8">';
swap(anchor, `${anchor}\n<meta name="ff-mode" content="files">`);
for (const [from, to] of DEMO_COPY) swap(from, to);
fs.writeFileSync(indexFile, html);

// serve every file as it is, without GitHub's Jekyll step
fs.writeFileSync(path.join(out, '.nojekyll'), '');

console.log(`Files-only site written to ${path.relative(process.cwd(), out) || '.'}`);
