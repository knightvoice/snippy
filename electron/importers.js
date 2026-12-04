// Pure import parsers (no Electron deps) for CSV and Espanso YAML.
// Each returns an array of { abbreviation, expansion, label } snippets.

// Parse a CSV into rows of fields (handles quotes, "" escapes, embedded newlines).
function parseCSV(text) {
  const rows = [];
  let row = [], field = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false; }
      else field += c;
    } else if (c === '"') { inQ = true; }
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\r') { /* ignore */ }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((f) => f.trim() !== ''));
}

function csvToSnippets(text) {
  const rows = parseCSV(text);
  if (!rows.length) return [];
  let start = 0;
  const head = rows[0].map((h) => h.toLowerCase().trim());
  let iAbbr = 0, iExp = 1, iLabel = -1;
  const hasHeader = head.some((h) => /abbrev|shortcut|trigger|keyword|abbreviation/.test(h))
    && head.some((h) => /expan|content|replace|snippet|text/.test(h));
  if (hasHeader) {
    start = 1;
    const find = (re) => head.findIndex((h) => re.test(h));
    iAbbr = find(/abbrev|shortcut|trigger|keyword|abbreviation/);
    iExp = find(/expan|content|replace|snippet|text/);
    iLabel = find(/label|name|title|description/);
  }
  const out = [];
  for (let i = start; i < rows.length; i++) {
    const r = rows[i];
    const abbreviation = (r[iAbbr] || '').trim();
    const expansion = r[iExp] != null ? r[iExp] : '';
    if (!abbreviation && !expansion) continue;
    out.push({ abbreviation, expansion, label: iLabel >= 0 ? (r[iLabel] || '') : '' });
  }
  return out;
}

// Minimal Espanso YAML parser: pulls trigger/triggers + replace (incl. | blocks).
function espansoToSnippets(text) {
  const lines = text.split(/\r?\n/);
  const out = [];
  let cur = null;
  const push = () => { if (cur && cur.abbreviation) out.push(cur); cur = null; };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const mTrig = line.match(/^(\s*)-?\s*trigger:\s*(.*)$/);
    const mTrigs = line.match(/^(\s*)-?\s*triggers:\s*\[(.*)\]/);
    const mRep = line.match(/^(\s*)replace:\s*(.*)$/);
    if (line.match(/^\s*-\s*(trigger|triggers):/)) push(); // new entry begins
    if (mTrigs) {
      if (!cur) cur = { abbreviation: '', expansion: '', label: '' };
      const first = mTrigs[2].split(',')[0].trim().replace(/^["']|["']$/g, '');
      cur.abbreviation = first;
    } else if (mTrig) {
      if (!cur) cur = { abbreviation: '', expansion: '', label: '' };
      cur.abbreviation = mTrig[2].trim().replace(/^["']|["']$/g, '');
    } else if (mRep) {
      if (!cur) cur = { abbreviation: '', expansion: '', label: '' };
      const val = mRep[2].trim();
      if (val === '|' || val === '>' || val === '|-' || val === '>-') {
        const indent = mRep[1].length;
        const block = [];
        let j = i + 1;
        for (; j < lines.length; j++) {
          if (lines[j].trim() === '') { block.push(''); continue; }
          const ind = lines[j].match(/^(\s*)/)[1].length;
          if (ind <= indent) break;
          block.push(lines[j].slice(indent + 2));
        }
        cur.expansion = block.join(val.startsWith('>') ? ' ' : '\n').replace(/\s+$/, '');
        i = j - 1;
      } else {
        cur.expansion = val.replace(/^["']|["']$/g, '').replace(/\\n/g, '\n');
      }
    }
  }
  push();
  return out;
}

module.exports = { parseCSV, csvToSnippets, espansoToSnippets };
