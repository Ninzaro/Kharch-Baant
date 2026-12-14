#!/usr/bin/env node
/**
 * Copies Clerk's prebuilt browser script (clerk.browser.js and its lazy
 * chunks) from the published npm package into vendor/clerk-js/<version>/,
 * so the app ships it instead of downloading it from Clerk on every open.
 *
 * Usage: node scripts/update-clerk-js.mjs 5.128.3
 *
 * Clerk security fixes only reach users once this is re-run with a newer
 * 5.x version, CLERK_JS_VERSION in vite.config.ts is updated, and the app is
 * released. Check https://www.npmjs.com/package/@clerk/clerk-js?activeTab=versions
 * when updating @clerk/clerk-react.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const version = process.argv[2];
if (!version || !/^5\.\d+\.\d+$/.test(version)) {
  console.error('Give an exact @clerk/clerk-js 5.x version, e.g. 5.128.3');
  process.exit(1);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'clerk-js-'));
try {
  execFileSync('npm', ['pack', `@clerk/clerk-js@${version}`, '--silent'], { cwd: tmp, stdio: 'inherit' });
  const tgz = fs.readdirSync(tmp).find((f) => f.endsWith('.tgz'));
  execFileSync('tar', ['xzf', tgz], { cwd: tmp });
  const dist = path.join(tmp, 'package', 'dist');
  const out = path.join(root, 'vendor', 'clerk-js', version);
  fs.rmSync(path.join(root, 'vendor', 'clerk-js'), { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  let count = 0;
  for (const file of fs.readdirSync(dist)) {
    if (file === 'clerk.browser.js' || /_clerk\.browser_[0-9a-f]+_.*\.js$/.test(file)) {
      fs.copyFileSync(path.join(dist, file), path.join(out, file));
      count += 1;
    }
  }
  fs.copyFileSync(path.join(tmp, 'package', 'LICENSE'), path.join(out, 'LICENSE'));
  console.log(`Copied ${count} files to vendor/clerk-js/${version}`);
  console.log(`Now set CLERK_JS_VERSION = '${version}' in vite.config.ts.`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
