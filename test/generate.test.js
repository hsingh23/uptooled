const test = require('node:test');
const assert = require('node:assert');
const { extractMetadata, fetchSite } = require('../generate.js');

test('keeps the whole description when it contains the other kind of quote', () => {
  const html = `<title>Drop</title><meta name="description" content="Workbook for Drop N' Glow pricing"><meta name='keywords' content='a, b "c"'>`;
  assert.deepStrictEqual(extractMetadata(html, 'x'), {
    title: 'Drop',
    description: "Workbook for Drop N' Glow pricing",
    keywords: ['a', 'b "c"']
  });
});

test('decodes HTML entities, because the gallery shows this as plain text', () => {
  const html = '<title>Search &amp; Download</title><meta name="description" content="Tom&#39;s &#x201C;best&#x201D; &bogus; &#99999999;">';
  const { title, description } = extractMetadata(html, 'x');
  assert.strictEqual(title, 'Search & Download');
  assert.strictEqual(description, "Tom's “best” &bogus; &#99999999;");
});

test('falls back to the given title when the page has none', () => {
  assert.deepStrictEqual(extractMetadata('<p>hi</p>', 'fallback'), { title: 'fallback', description: '', keywords: [] });
});

test('an error page is not used as the site title', async t => {
  t.mock.method(console, 'error', () => {});
  t.mock.method(globalThis, 'fetch', async () => new Response('<title>Page not found</title>', { status: 404 }));
  assert.strictEqual((await fetchSite('https://a.example/', false, '')).title, 'https://a.example/');
});
