const test = require('node:test');
const assert = require('node:assert');
const { loadPage } = require('./fake-page.js');

const tick = () => new Promise(resolve => setImmediate(resolve));

// A GitHub Contents API holding `files`; reads of paths in `held` wait until released.
async function openEditor(files, { file, promptAnswer } = {}) {
  const held = {};
  const editor = { value: '', setOption() {}, refresh() {}, on() {}, clearHistory() {} };
  editor.getValue = () => editor.value;
  editor.setValue = value => { editor.value = value; };
  const reply = (status, body) => ({ status, ok: status < 400, json: async () => body, text: async () => '' });
  const fetch = async (url, { method = 'GET', body } = {}) => {
    const path = decodeURIComponent(url.split('/contents/')[1]);
    const sent = body && JSON.parse(body);
    if (method === 'GET' && held[path]) await held[path];
    if (path === 'tools') {
      return reply(200, Object.keys(files).filter(p => p.startsWith('tools/')).map(p => ({ type: 'file', name: p.slice(6) })));
    }
    const exists = path in files;
    if (method === 'GET') {
      return exists ? reply(200, { sha: 'sha:' + path, content: Buffer.from(files[path]).toString('base64') }) : reply(404, {});
    }
    if (exists !== !!sent.sha) return reply(422, {});
    if (method === 'DELETE') delete files[path];
    else files[path] = Buffer.from(sent.content, 'base64').toString();
    return reply(200, { content: { sha: 'sha:' + path } });
  };
  const page = loadPage('edit.js', {
    location: { search: file ? '?file=' + encodeURIComponent(file) : '', href: 'https://x.example/edit.html', toString() { return this.href; } },
    history: { replaceState() {} },
    innerWidth: 1200,
    CodeMirror: { fromTextArea: () => editor },
    prettier: { format: (text, { parser }) => `${parser}:${text}` },
    prettierPlugins: [],
    confirm: () => true,
    prompt: () => promptAnswer,
    fetch
  });
  page.el('token').value = 't';
  await page.el('save-auth').click();
  await tick();
  const link = name => page.el('file-list').querySelectorAll('a').find(a => a.textContent === name);
  return { ...page, editor, files, held, link };
}

test('rename moves the file and its content', async () => {
  const { el, files, link, editor } = await openEditor({ 'tools/a.html': 'héllo' }, { file: 'tools/a.html', promptAnswer: 'b.html' });
  await el('rename-file').click();
  assert.deepStrictEqual(files, { 'tools/b.html': 'héllo' });
  assert.strictEqual(link('a.html'), undefined);
  editor.value = '';
  await link('b.html').click();
  await tick();
  assert.strictEqual(editor.value, 'héllo');
});

test('rename never overwrites a file that already has the new name', async () => {
  const { el, files } = await openEditor({ 'tools/a.html': 'a', 'tools/b.html': 'b' }, { file: 'tools/a.html', promptAnswer: 'b.html' });
  await el('rename-file').click();
  assert.deepStrictEqual(files, { 'tools/a.html': 'a', 'tools/b.html': 'b' });
});

test('a slow load cannot put one file\'s content into another file', async () => {
  const { el, files, link, held, editor } = await openEditor({ 'tools/a.html': 'a', 'tools/b.html': 'b' }, { file: 'tools/b.html' });
  let release;
  held['tools/a.html'] = new Promise(resolve => { release = resolve; });
  link('a.html').click();
  await el('save-file').click();
  assert.strictEqual(files['tools/a.html'], 'a');
  link('b.html').click();
  await tick();
  release();
  await tick();
  assert.strictEqual(editor.value, 'b');
  await el('save-file').click();
  assert.deepStrictEqual(files, { 'tools/a.html': 'a', 'tools/b.html': 'b' });
});

test('prettify picks the parser from the file type and leaves CSV alone', async () => {
  const csv = 'url,cache\nhttps://a.example,true\n';
  const { el, link, editor } = await openEditor({ 'external-sites.csv': csv, 'tools/a.html': 'a' });
  await el('prettify-main').click();
  assert.strictEqual(editor.value, csv);
  link('a.html').click();
  await tick();
  await el('prettify-main').click();
  assert.strictEqual(editor.value, 'html:a');
});

test('the mobile file list still opens after signing in again', async () => {
  const { el } = await openEditor({ 'tools/a.html': 'a' });
  await el('save-auth').click();
  await tick();
  await el('.mobile-file-toggle').click();
  assert.strictEqual(el('sidebar').classList.contains('mobile-open'), true);
});
