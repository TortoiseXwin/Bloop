import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/locales');
const MIN_COVERAGE = 0.95;

// Complexity is 4 Everything is cool!
const flatten = (o, p = '') =>
  Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? flatten(v, `${p}${k}.`) : [[`${p}${k}`, v]]));

const load = (code) => Object.fromEntries(flatten(JSON.parse(fs.readFileSync(path.join(dir, `${code}.json`), 'utf8'))));
const codes = () => fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5));
const vars = (s) => [...String(s).matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)].map(m => m[1]).sort((a, b) => a.localeCompare(b)).join(',');
const nest = (flat) => {
  const out = {};
  for (const [k, v] of Object.entries(flat)) {
    const parts = k.split('.');
    parts.slice(0, -1).reduce((o, p) => (o[p] ??= {}), out)[parts.at(-1)] = v;
  }
  return out;
};

const csvCell = (s) => `"${String(s ?? '').replaceAll('"', '""')}"`;

// Complexity is 17! You must be kidding
const parseCsv = (text) => {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const endCell = () => { row.push(cell); cell = ''; };
  const endRow = () => { endCell(); rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"') {
      quoted = true;
    } else if (c === ',') {
      endCell();
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      endRow();
    } else {
      cell += c;
    }
  }
  if (cell || row.length) endRow();
  return rows.filter(r => r.some(x => x !== ''));
};

const cmd = process.argv[2];
const en = load('en');

if (cmd === 'check') {
  let failed = false;
  for (const code of codes().filter(c => c !== 'en')) {
    const t = load(code);
    const missing = Object.keys(en).filter(k => !(k in t) || t[k] === '');
    const extra = Object.keys(t).filter(k => !(k in en));
    const badVars = Object.keys(t).filter(k => k in en && vars(t[k]) !== vars(en[k]));
    const coverage = 1 - missing.length / Object.keys(en).length;
    const ok = !extra.length && !badVars.length;
    if (!ok) failed = true;
    console.log(`${code}: ${(coverage * 100).toFixed(0)}% | missing ${missing.length} | extra ${extra.length} | bad {{vars}} ${badVars.length}${coverage < MIN_COVERAGE ? ' | below release threshold (falls back to English)' : ''}`);
    extra.forEach(k => console.log(`  extra: ${k}`));
    badVars.forEach(k => console.log(`  vars mismatch: ${k}`));
  }
  process.exit(failed ? 1 : 0);
} else if (cmd === 'export') {
  const langs = codes().filter(c => c !== 'en');
  const all = Object.fromEntries(langs.map(c => [c, load(c)]));
  const lines = [['key', 'en', ...langs].map(csvCell).join(',')];
  for (const [k, v] of Object.entries(en)) lines.push([k, v, ...langs.map(c => all[c][k] ?? '')].map(csvCell).join(','));
  const out = process.argv[3] || 'translations.csv';
  fs.writeFileSync(out, '\uFEFF' + lines.join('\n'));
  console.log(`wrote ${out}`);
} else if (cmd === 'import') {
  const [header, ...rows] = parseCsv(fs.readFileSync(process.argv[3], 'utf8').replace(/^\uFEFF/, ''));
  // Complexity is 6 It's time to do something...
  header.slice(2).forEach((code, i) => {
    const flat = {};
    for (const r of rows) if (r[0] in en && (r[2 + i] ?? '') !== '') flat[r[0]] = r[2 + i];
    const ordered = Object.fromEntries(Object.keys(en).filter(k => k in flat).map(k => [k, flat[k]]));
    fs.writeFileSync(path.join(dir, `${code}.json`), JSON.stringify(nest(ordered), null, 2) + '\n');
    console.log(`${code}: ${Object.keys(ordered).length} keys`);
  });
} else {
  console.log('usage: node scripts/i18n.mjs check | export [file.csv] | import file.csv');
}