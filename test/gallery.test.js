const test = require('node:test');
const assert = require('node:assert');
const { loadPage } = require('./fake-page.js');

const tools = [
  { file: 'tools/a.html', title: 'A', description: '', keywords: [], related: ['tools/b.html'] },
  { file: 'tools/b.html', title: 'B', description: '', keywords: ['bee'], related: [] }
];
const external = [{ file: 'https://ext.example/', title: 'Ext', description: '<img src=x onerror=alert(1)>', keywords: [] }];

async function openGallery() {
  const location = {
    pathname: '/',
    value: '',
    get hash() { return this.value; },
    set hash(v) { this.value = v ? '#' + v : ''; }
  };
  const page = loadPage('index.html', {
    location,
    history: { replaceState() { location.value = ''; } },
    fetch: async url => ({ ok: true, json: async () => (url === 'tools.json' ? tools : external) })
  });
  await page.document.dispatch('DOMContentLoaded');
  return { ...page, location, cards: page.el('grid-view').children };
}

test('opening a tool loads it once, and history can reopen it after Back', async () => {
  const { cards, el, windowEl, location } = await openGallery();
  await cards[0].click();
  await windowEl.dispatch('hashchange');
  assert.strictEqual(el('tool-frame').navigations, 1);

  location.hash = '';
  await windowEl.dispatch('hashchange');
  assert.strictEqual(el('viewer').style.display, 'none');
  location.hash = encodeURIComponent('tools/a.html');
  await windowEl.dispatch('hashchange');
  assert.strictEqual(el('viewer').style.display, 'flex');
});

test('keywords show again after viewing a tool that has none', async () => {
  const { cards, el } = await openGallery();
  await cards[0].click();
  assert.strictEqual(el('tool-keywords').style.display, 'none');
  await cards[1].click();
  assert.notStrictEqual(el('tool-keywords').style.display, 'none');
});

test('search results show a description as text, not markup', async () => {
  const { el } = await openGallery();
  await el('overlay-search').dispatch('input', { target: { value: 'ext' } });
  const [result] = el('search-results').children;
  assert.strictEqual(result.textContent, 'Ext<img src=x onerror=alert(1)>');
});

test('the edit button is only offered for files in this repo', async () => {
  const { cards, el, store } = await openGallery();
  store.gh_token = 'x';
  await cards[2].click();
  assert.strictEqual(el('edit-file').style.display, 'none');
  await cards[0].click();
  assert.strictEqual(el('edit-file').style.display, 'flex');
});
