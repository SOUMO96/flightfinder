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
const BROWSER_LIB =['validate', 'sample', 'normalize', 'airlines', 'sellers', 'http'];

if (out === ROOT || out === path.join(ROOT, 'public')) throw new Error(`refusing to build into ${out}`);
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(ROOT, 'public'), out, { recursive: true });

fs.mkdirSync(path.join(out, 'assets', 'lib'), { recursive: true });
for (const name of BROWSER_LIB) {
  fs.copyFileSync(path.join(ROOT, 'lib', `${name}.js`), path.join(out, 'assets', 'lib', `${name}.js`));
}

// mark the page so api.js uses the in-browser engine
const indexFile = path.join(out, 'index.html');
const html = fs.readFileSync(indexFile, 'utf8');
const anchor = '<meta charset="utf-8">';
if (!html.includes(anchor)) throw new Error(`index.html: ${anchor} not found`);
fs.writeFileSync(indexFile, html.replace(anchor, `${anchor}\n<meta name="ff-mode" content="files">`));

// serve every file as it is, without GitHub's Jekyll step
fs.writeFileSync(path.join(out, '.nojekyll'), '');

console.log(`Files-only site written to ${path.relative(process.cwd(), out) || '.'}`);
