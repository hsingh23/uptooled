const fs = require('fs');
const path = require('path');

const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decodeEntities(text) {
  return text.replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi, (match, dec, hex, name) => {
    if (name) return NAMED_ENTITIES[name.toLowerCase()] ?? match;
    const code = dec ? parseInt(dec, 10) : parseInt(hex, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

function metaContent(html, name) {
  const match = html.match(new RegExp(`<meta[^>]+name=['"]${name}['"][^>]+content=(['"])([\\s\\S]*?)\\1`, 'i'));
  return match ? decodeEntities(match[2]).trim() : '';
}

function extractMetadata(html, fallbackTitle) {
  const titleMatch = html.match(/<title>([^<]*)<\/title>/i);
  return {
    title: titleMatch ? decodeEntities(titleMatch[1]).trim() : fallbackTitle,
    description: metaContent(html, 'description'),
    keywords: metaContent(html, 'keywords').split(',').map(k => k.trim()).filter(Boolean)
  };
}

async function generateTools() {
  const toolsDir = path.join(__dirname, 'tools');
  const toolFiles = fs.readdirSync(toolsDir).filter(f => f.endsWith('.html'));
  const tools = toolFiles.map(file => {
    const fullPath = path.join(toolsDir, file);
    const html = fs.readFileSync(fullPath, 'utf8');
    const { title, description, keywords } = extractMetadata(html, path.parse(file).name);
    return { file: `tools/${file}`, title, description, keywords };
  });
  // determine related tools based on shared keyword tokens
  const wordSets = tools.map(t =>
    new Set(
      t.keywords
        .flatMap(k => k.toLowerCase().split(/\s+/))
        .filter(Boolean)
    )
  );
  tools.forEach((tool, idx) => {
    const scores = tools
      .map((t, j) => {
        if (j === idx) return { file: t.file, count: 0 };
        let count = 0;
        for (const w of wordSets[idx]) if (wordSets[j].has(w)) count++;
        return { file: t.file, count };
      })
      .filter(s => s.count > 0)
      .sort((a, b) => b.count - a.count)
      .slice(0, 3)
      .map(s => s.file);
    tool.related = scores;
  });
  fs.writeFileSync(path.join(__dirname, 'tools.json'), JSON.stringify(tools, null, 2) + '\n');
}

function sanitizeFilename(url) {
  return url.replace(/[^a-z0-9]/gi, '_');
}

function parseCSV(data) {
  const lines = data.trim().split(/\r?\n/).filter(Boolean);
  const headers = lines.shift().split(',').map(h => h.trim().toLowerCase());
  const urlIdx = headers.indexOf('url');
  const cacheIdx = headers.indexOf('cache');
  return lines.map(line => {
    const cols = line.split(',');
    const url = cols[urlIdx] ? cols[urlIdx].trim() : '';
    const cacheFlag = cols[cacheIdx] ? cols[cacheIdx].trim().toLowerCase() : 'n';
    return { url, cache: cacheFlag.startsWith('y') };
  }).filter(r => r.url);
}

async function fetchSite(url, useCache, cacheDir) {
  const cacheFile = path.join(cacheDir, sanitizeFilename(url) + '.html');
  let html = '';
  if (useCache && fs.existsSync(cacheFile)) {
    html = fs.readFileSync(cacheFile, 'utf8');
  } else {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      html = await res.text();
      if (useCache) {
        fs.mkdirSync(cacheDir, { recursive: true });
        fs.writeFileSync(cacheFile, html);
      }
    } catch (err) {
      console.error('Failed to fetch', url, err);
      return { file: url, title: url, description: '', keywords: [] };
    }
  }
  return { file: url, ...extractMetadata(html, url) };
}

async function generateExternalSites() {
  const csvPath = path.join(__dirname, 'external-sites.csv');
  if (!fs.existsSync(csvPath)) {
    console.error('external-sites.csv not found');
    return [];
  }
  const cacheDir = path.join(__dirname, 'site-cache');
  const csvData = fs.readFileSync(csvPath, 'utf8');
  const entries = parseCSV(csvData);
  const tasks = entries.map(e => fetchSite(e.url, e.cache, cacheDir));
  const sites = await Promise.all(tasks);
  fs.writeFileSync(path.join(__dirname, 'external-sites.json'), JSON.stringify(sites, null, 2) + '\n');
  return sites;
}

async function main() {
  await generateTools();
  await generateExternalSites();
}

if (require.main === module) {
  main().catch(err => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { extractMetadata, fetchSite, generateTools };
