#!/usr/bin/env node
/**
 * Copies Clerk's prebuilt browser scripts (clerk.browser.js, the legacy build
 * clerk.legacy.browser.js for older Android WebViews, and their lazy
 * chunks) from the published npm package into vendor/clerk-js/<version>/,
 * so the app ships it instead of downloading it from Clerk on every open.
 *
 * Usage: set CLERK_JS_VERSION below (and the same value in vite.config.ts),
 * then run: node scripts/update-clerk-js.mjs
 *
 * The tarball comes from the npm registry and is checked against the
 * registry's sha512 integrity before anything is written. No other program
 * is run.
 *
 * Clerk security fixes only reach users once this is re-run with a newer
 * 5.x version, CLERK_JS_VERSION in vite.config.ts is updated, and the app is
 * released. Check https://www.npmjs.com/package/@clerk/clerk-js?activeTab=versions
 * when updating @clerk/clerk-react.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

// Keep in step with CLERK_JS_VERSION in vite.config.ts.
const CLERK_JS_VERSION = '5.128.3';
const REGISTRY = 'https://registry.npmjs.org/@clerk/clerk-js';

const wanted = (name) =>
  name === 'clerk.browser.js' ||
  name === 'clerk.legacy.browser.js' ||
  name === 'LICENSE' ||
  /^[\w-]+_clerk\.(legacy\.)?browser_[0-9a-f]+_[\d.]+\.js$/.test(name);

/** Minimal reader for the ustar archives npm publishes. */
function* tarEntries(buf) {
  let offset = 0;
  while (offset + 512 <= buf.length) {
    const header = buf.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) return;
    const field = (start, len) => {
      const text = header.subarray(start, start + len).toString('utf8');
      const end = text.indexOf('\0');
      return end === -1 ? text : text.slice(0, end);
    };
    const name = field(0, 100);
    const prefix = field(345, 155);
    const size = Number.parseInt(field(124, 12).trim() || '0', 8);
    const type = String.fromCodePoint(header[156] || 48);
    const body = buf.subarray(offset + 512, offset + 512 + size);
    yield { path: prefix ? `${prefix}/${name}` : name, type, body };
    offset += 512 + Math.ceil(size / 512) * 512;
  }
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const meta = await (await fetch(`${REGISTRY}/${CLERK_JS_VERSION}`)).json();
const integrity = meta.dist?.integrity;
if (!integrity?.startsWith('sha512-')) throw new Error('Registry gave no sha512 integrity');

const tgz = Buffer.from(await (await fetch(`${REGISTRY}/-/clerk-js-${CLERK_JS_VERSION}.tgz`)).arrayBuffer());
const digest = 'sha512-' + crypto.createHash('sha512').update(tgz).digest('base64');
if (digest !== integrity) throw new Error('Tarball does not match the registry integrity');

const out = path.join(root, 'vendor', 'clerk-js', CLERK_JS_VERSION);
fs.rmSync(path.join(root, 'vendor', 'clerk-js'), { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

let count = 0;
for (const entry of tarEntries(zlib.gunzipSync(tgz))) {
  if (entry.type !== '0') continue;
  const match = /^package\/(?:dist\/)?([^/]+)$/.exec(entry.path);
  if (!match || !wanted(match[1])) continue;
  if (match[1] !== 'LICENSE' && !entry.path.startsWith('package/dist/')) continue;
  fs.writeFileSync(path.join(out, match[1]), entry.body);
  count += 1;
}
console.log(`Copied ${count} files to vendor/clerk-js/${CLERK_JS_VERSION}`);
