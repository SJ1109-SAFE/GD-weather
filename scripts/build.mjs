import {createHash} from 'node:crypto';
import {mkdir, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {extname} from 'node:path';
import {assetTypes, cssAssets, htmlAssets} from './site-assets.mjs';

const source = new URL('../public/', import.meta.url);
const output = new URL('../dist/', import.meta.url);
const assets = new URL('assets/', output);
const filenames = await readdir(source);
const emitted = new Map();

await rm(output, {recursive:true, force:true});
await mkdir(assets, {recursive:true});

async function emitAsset(name, contents) {
  const extension = extname(name);
  const basename = name.slice(0, -extension.length);
  const hash = createHash('sha256').update(contents).digest('hex').slice(0,16);
  const filename = `${basename}.${hash}${extension}`;
  await writeFile(new URL(filename, assets), contents);
  emitted.set(name, filename);
}

function assetName(reference) {
  const filename = emitted.get(reference.replace(/^\//,''));
  if (!filename) throw new Error(`Missing static asset: ${reference}`);
  return filename;
}

const staticAsset = new RegExp(`\\.(?:${assetTypes})$`, 'i');
for (const name of filenames) {
  if (!staticAsset.test(name) || extname(name).toLowerCase() === '.css') continue;
  await emitAsset(name,await readFile(new URL(name,source)));
}
for (const name of filenames.filter((file) => extname(file) === '.css')) {
  const stylesheet = await readFile(new URL(name,source),'utf8');
  const rewritten = stylesheet.replace(cssAssets(),
    (_match,quote,reference) => `url(${quote}${assetName(reference)}${quote})`);
  await emitAsset(name,rewritten);
}

const html = await readFile(new URL('index.html', source), 'utf8');
const page = html.replace(htmlAssets(),
  (_match,attribute,quote,reference) => `${attribute}=${quote}assets/${assetName(reference)}${quote}`);
await writeFile(new URL('index.html',output),page);
console.log(`Built index.html and ${emitted.size} cacheable assets.`);
