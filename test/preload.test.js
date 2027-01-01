import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const site = new URL('../', import.meta.url);
const scripts = readdirSync(new URL('js/', site)).map((name) => `js/${name}`);
const read = (path) => readFileSync(new URL(path, site));

test('every script is preloaded', () => {
  const html = read('index.html').toString();
  for (const path of scripts) assert.ok(html.includes(`<link rel="modulepreload" href="${path}">`), path);
});
