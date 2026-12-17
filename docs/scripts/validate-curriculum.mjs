import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const docsDir = path.resolve(path.dirname(new URL(import.meta.url).pathname.slice(1)), '..');
const rootDir = path.resolve(docsDir, '..');

function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') inQ = false;
      else cell += c;
    } else {
      if (c === '"') inQ = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
  }
  if (cell.length > 0 || row.length > 0) { row.push(cell.replace(/\r$/, '')); rows.push(row); }
  const headers = rows[0];
  return rows.slice(1).filter(r => r.length > 1 || r[0] !== '').map(r => {
    const obj = {};
    headers.forEach((h, idx) => { obj[h] = r[idx] ?? ''; });
    return obj;
  });
}

const lib = JSON.parse(fs.readFileSync(path.join(docsDir, 'RESOURCE-LIBRARY.json'), 'utf8'));
const csvRows = parseCsv(fs.readFileSync(path.join(docsDir, 'RESOURCE-LIBRARY.csv'), 'utf8'));
const roadmaps = fs.readFileSync(path.join(docsDir, 'DISCIPLINE-ROADMAPS.md'), 'utf8');

const errors = [];
const byId = new Map();
const playlistIds = new Set();

// 1. Check JSON internal uniqueness & format
for (const r of lib.resources) {
  if (!/^(yt:pl:[A-Za-z0-9_-]+|ext:[a-z0-9-]+:[a-z0-9-]+)$/.test(r.resource_id)) {
    errors.push(`Invalid immutable resource_id format: ${r.resource_id}`);
  }
  if (byId.has(r.resource_id)) errors.push(`Duplicate resource_id in JSON: ${r.resource_id}`);
  byId.set(r.resource_id, r);

  if (r.resource_type === 'youtube_playlist') {
    if (r.resource_id !== `yt:pl:${r.playlist_id}`) errors.push(`ID/playlist_id mismatch: ${r.resource_id}`);
    if (playlistIds.has(r.playlist_id)) errors.push(`Duplicate playlist_id: ${r.playlist_id}`);
    playlistIds.add(r.playlist_id);
    const seenV = new Set();
    for (const v of r.videos) {
      if (v.stable_video_id !== `yt:vid:${v.video_id}`) errors.push(`Invalid video ID: ${v.stable_video_id}`);
      if (seenV.has(v.video_id)) errors.push(`Duplicate video ${v.video_id} in ${r.resource_id}`);
      seenV.add(v.video_id);
    }
    if (r.verified_video_count !== r.videos.length) errors.push(`Count mismatch in ${r.resource_id}`);
  }
}

// 2. Check exact JSON <-> CSV parity
const expectedCsvKeys = new Map();
for (const r of lib.resources) {
  if (r.videos.length > 0) {
    for (const v of r.videos) {
      expectedCsvKeys.set(`${r.resource_id}::${v.video_id}`, { r, v });
    }
  } else {
    expectedCsvKeys.set(`${r.resource_id}::`, { r, v: null });
  }
}
if (csvRows.length !== expectedCsvKeys.size) {
  errors.push(`CSV row count (${csvRows.length}) != expected JSON expansion (${expectedCsvKeys.size})`);
}
for (const row of csvRows) {
  const key = `${row.resource_id}::${row.video_id}`;
  const exp = expectedCsvKeys.get(key);
  if (!exp) {
    errors.push(`CSV row missing from JSON: ${key}`);
    continue;
  }
  if (row.discipline !== exp.r.discipline) errors.push(`CSV discipline mismatch for ${key}`);
  if (row.resource_title !== exp.r.title) errors.push(`CSV title mismatch for ${key}`);
  if (exp.v) {
    if (row.stable_video_id !== exp.v.stable_video_id || row.video_duration !== exp.v.duration || row.publication_date !== exp.v.publication_date) {
      errors.push(`CSV video field mismatch for ${key}`);
    }
  }
}

// 3. Check DISCIPLINE-ROADMAPS.md legacy IDs, existence, discipline ownership, semantic title match & orphans
const legacyRefs = [...roadmaps.matchAll(/\b(?:YT-\d{3}|RES-[A-Z0-9-]+)\b/g)];
if (legacyRefs.length > 0) errors.push(`Legacy mutable IDs remain in DISCIPLINE-ROADMAPS.md: ${legacyRefs.map(m => m[0]).join(', ')}`);

const referencedIds = new Set();
let currentDiscipline = null;
const discHeadings = new Map([
  ['1. Cybersecurity', 'Cybersecurity'],
  ['2. Philosophy', 'Philosophy'],
  ['3. Artificial Intelligence', 'Artificial Intelligence'],
  ['4. Data Science and Mathematics', 'Data Science and Mathematics'],
  ['5. Prompt Engineering and Context Engineering', 'Prompt Engineering and Context Engineering'],
  ['6. Frontend Engineering', 'Frontend Engineering'],
  ['7. Backend Engineering and System Design', 'Backend Engineering and System Design'],
  ['8. UI/UX Design', 'UI/UX Design'],
  ['9. Website Redesigning and Creative Web Development (Example Studio)', 'Website Redesigning and Creative Web Development'],
  ['10. Business, Entrepreneurship and Customer Acquisition (Example Studio)', 'Business, Entrepreneurship and Customer Acquisition'],
  ['11. Guitar', 'Guitar'],
  ['12. Drawing and Visual Art', 'Drawing and Visual Art']
]);

let checkedCitations = 0;
for (const line of roadmaps.split(/\r?\n/)) {
  const hm = line.match(/^##\s+(.+)$/);
  if (hm && discHeadings.has(hm[1].trim())) {
    currentDiscipline = discHeadings.get(hm[1].trim());
  }
  const matches = [...line.matchAll(/`(yt:pl:[A-Za-z0-9_-]+|ext:[a-z0-9-]+:[a-z0-9-]+)`\s*(?:\(\*([^*]+)\*\))?/g)];
  for (const m of matches) {
    checkedCitations++;
    const rid = m[1];
    const label = m[2] || '';
    const isBridge = line.includes('[Bridge:');
    const res = byId.get(rid);
    if (!res) {
      errors.push(`Broken reference in DISCIPLINE-ROADMAPS.md: ${rid}`);
      continue;
    }
    referencedIds.add(rid);
    if (currentDiscipline && !isBridge && res.discipline !== currentDiscipline) {
      errors.push(`Discipline mismatch for ${rid}: placed under "${currentDiscipline}", catalog has "${res.discipline}"`);
    }
    if (label) {
      const hay = `${res.title} ${res.educator_or_institution} ${res.subject_subtopic}`.toLowerCase();
      const words = label.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length >= 4 && !['with','from','into','your','course','series','videos','tutorials','basics'].includes(w));
      const matched = words.some(w => hay.includes(w));
      if (!matched && words.length > 0) {
        errors.push(`Semantic mismatch for ${rid}: label "${label}" does not match catalog "${res.title}" (${res.educator_or_institution})`);
      }
    }
  }
}

for (const r of lib.resources) {
  if (!referencedIds.has(r.resource_id)) {
    errors.push(`Orphaned catalog resource (unreferenced in DISCIPLINE-ROADMAPS.md): ${r.resource_id} (${r.title})`);
  }
}

// 4. Scan ALL markdown files in root + docs/ for broken relative links or stray legacy YT-xxx IDs
const mdFiles = [path.join(rootDir, 'START-HERE.md'), ...fs.readdirSync(docsDir).filter(f => f.endsWith('.md')).map(f => path.join(docsDir, f))];
for (const mf of mdFiles) {
  const txt = fs.readFileSync(mf, 'utf8');
  const rel = path.relative(rootDir, mf);
  if (rel !== 'THE-PURSUIT-PROGRESS-AUDIT.md' && !rel.endsWith('THE-PURSUIT-PRE-IMPLEMENTATION-READINESS.md')) {
    for (const lm of txt.matchAll(/`(YT-\d{3}|RES-[A-Z0-9-]+)`/g)) {
      errors.push(`Legacy ID ${lm[1]} found in ${rel}`);
    }
  }
  for (const l of txt.matchAll(/\[[^\]]+\]\((\.\.?\/[^)#\s]+)\)/g)) {
    const target = path.resolve(path.dirname(mf), l[1]);
    if (!fs.existsSync(target)) errors.push(`Broken markdown link in ${rel}: ${l[1]}`);
  }
}

if (errors.length > 0) {
  console.error(`CURRICULUM VALIDATION FAILED (${errors.length} issues):`);
  for (const e of errors) console.error(' -', e);
  process.exit(1);
}

console.log(`CURRICULUM VALIDATION PASSED: ${lib.resources.length} resources, ${lib.summary.total_verified_videos} videos, ${csvRows.length} CSV rows, ${checkedCitations} semantic roadmap citations, 0 errors.`);
