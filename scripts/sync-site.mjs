import {readFile, writeFile} from 'node:fs/promises';
import {cssAssets, htmlAssets} from './site-assets.mjs';

const origin = 'https://gangwon-field-weather.gdcosafety.chatgpt.site';
const sourceFolder = new URL('../public/', import.meta.url);
const filename = (reference) => reference.replace(/^\//,'');
const textAssets = /\.(js|css|svg)$/i;

async function fetchAsset(path, kind) {
  const response = await fetch(new URL(path,origin),{
    redirect:'error',
    headers:{'Cache-Control':'no-cache'},
    signal:AbortSignal.timeout(20000),
  });
  const contentType = response.headers.get('content-type') ?? '';
  if (!response.ok || (kind === 'page' ? !contentType.includes('text/html') : contentType.includes('text/html'))) {
    throw new Error(`Invalid source response for ${path}: ${response.status} ${contentType}`);
  }
  const content = Buffer.from(await response.arrayBuffer());
  if (!content.length || content.length > 10*1024*1024) throw new Error(`Invalid source size for ${path}`);
  return content;
}

async function readDashboard() {
  const page = (await fetchAsset('/','page')).toString('utf8');
  // The upstream hosting layer appends a per-request script to its served HTML.
  // Preserve the authored page when copying it to a separate hosting platform.
  return page.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, (script) =>
    script.includes('window.__CF$cv$params=') && script.includes('/cdn-cgi/challenge-platform/') ? '' : script);
}

const html = await readDashboard();
if (!html.includes('강원개발공사 기상안전 모니터링 시스템') || !html.includes('id="overview"')) {
  throw new Error('The source homepage does not match the expected dashboard.');
}

const assets = new Map([['index.html',Buffer.from(html)]]);
const pending = new Set([...html.matchAll(htmlAssets())].map((match) => filename(match[3])));
while (pending.size) {
  const names = [...pending];
  pending.clear();
  await Promise.all(names.map(async (name) => {
    const body = await fetchAsset('/'+name,'asset');
    if (textAssets.test(name) && body.toString('utf8').trimStart().startsWith('<!DOCTYPE html')) {
      throw new Error(`Unexpected HTML in ${name}`);
    }
    assets.set(name,body);
    if (name.endsWith('.css')) {
      for (const match of body.toString('utf8').matchAll(cssAssets())) {
        const reference = filename(match[2]);
        if (!assets.has(reference) && !names.includes(reference)) pending.add(reference);
      }
    }
  }));
}
for (const required of ['app.js','style.css','sites.js']) {
  if (!assets.has(required)) throw new Error(`Missing required dashboard file: ${required}`);
}
const confirmedIndex = await readDashboard();
if (html !== confirmedIndex) throw new Error('The source changed while downloading. Run the sync again.');

let changed = 0;
for (const [name, body] of assets) {
  const destination = new URL(name,sourceFolder);
  const previous = await readFile(destination).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (previous?.equals(body)) continue;
  await writeFile(destination,body);
  changed++;
  console.log(`Updated ${name}`);
}
console.log(`Checked ${assets.size} files. Updated ${changed}.`);
