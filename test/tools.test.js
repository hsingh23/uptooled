process.env.TZ = 'America/Chicago';

const test = require('node:test');
const assert = require('node:assert');
const { loadPage } = require('./fake-page.js');

function dateAt(iso) {
  const now = new Date(iso).getTime();
  return class extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  };
}

test('invoice shows the dates that were entered', () => {
  const { context, el } = loadPage('tools/Invoice.html');
  el('invoiceDate').value = '2026-03-01';
  el('dueDate').value = '2026-03-15';
  context.updatePreview();
  assert.strictEqual(el('previewInvoiceDate').textContent, new Date(2026, 2, 1).toLocaleDateString());
  assert.strictEqual(el('previewDueDate').textContent, new Date(2026, 2, 15).toLocaleDateString());
});

test('invoice defaults to the local date in the evening', () => {
  const { context, el } = loadPage('tools/Invoice.html', { Date: dateAt('2026-03-01T20:00:00-06:00') });
  context.setDefaultDates();
  assert.strictEqual(el('invoiceDate').value, '2026-03-01');
  assert.strictEqual(el('dueDate').value, '2026-03-15');
});

test('a final price of 0 makes the invoice free; an empty one uses hours x rate', () => {
  const { context, el } = loadPage('tools/Invoice.html');
  el('hours').value = '10';
  el('rate').value = '80';
  context.updatePreview();
  assert.strictEqual(el('previewTotal').textContent, '800.00');
  el('finalPrice').value = '0';
  context.updatePreview();
  assert.strictEqual(el('previewTotal').textContent, '0.00');
});

test('generating an invoice drops the previous invoice\'s price override', async () => {
  const invoice = { clientName: 'New client', hours: 10, rate: 80, couponCode: '', finalPrice: null };
  const { context, el } = loadPage('tools/Invoice.html', {
    fetch: async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(invoice) }] } }] }) })
  });
  el('geminiApiKey').value = 'k';
  el('invoiceData').value = '10 hours at 80';
  el('finalPrice').value = '50';
  el('couponCode').value = 'OLD';
  await context.generateInvoice();
  assert.strictEqual(el('previewTotal').textContent, '800.00');
  assert.strictEqual(el('discountRow').style.display, 'none');
});

test('reordering a filtered todo list keeps the hidden todos', () => {
  const { context, document, evaluate, store } = loadPage('tools/todos.html', { lucide: { createIcons() {} } });
  evaluate(`todos = [{id:'a'}, {id:'done', completed:true}, {id:'b'}]`);
  document.querySelectorAll = () => [{ dataset: { id: 'b' } }, { dataset: { id: 'a' } }];
  context.persistOrderFromDOM();
  assert.deepStrictEqual(JSON.parse(store.md_todos_v1).map(t => t.id), ['b', 'done', 'a']);
});

test('a todo can contain HTML', () => {
  const { context, evaluate, el, document } = loadPage('tools/todos.html', { lucide: { createIcons() {} } });
  el('todoList').querySelectorAll = document.querySelectorAll = () => [];
  evaluate(`todos = [{id:'a', text:'fix <div> & "x"'}]`);
  context.renderTodos();
  assert.ok(el('todoList').innerHTML.includes('>fix &#60;div&#62; &#38; &#34;x&#34;</div>'));
});

function habitTracker(now) {
  const auth = () => ({ onAuthStateChanged() {} });
  return loadPage('tools/habit-tracker.html', {
    Date: dateAt(now),
    firebase: { initializeApp() {}, auth, database: () => ({}) }
  });
}

test('habit day key is the calendar day, also just after midnight in summer', () => {
  const { context } = habitTracker('2026-07-04T00:30:00-05:00');
  assert.strictEqual(context.getDayKey(), '26-185');
  assert.strictEqual(context.getDateFromKey('26-185').getDate(), 4);
});

test('habit monthly average ignores the same month of other years', () => {
  const { context, evaluate, el } = habitTracker('2026-11-10T12:00:00-06:00');
  evaluate(`habitsData = {'25-310': {completed: 0, total: 12}, '26-310': {completed: 12, total: 12}}`);
  context.updateStats();
  assert.strictEqual(el('monthlyAvg').textContent, '100%');
});

test('dependency updater leaves specs without a version alone', () => {
  const { context } = loadPage('tools/latest-json.html', {});
  for (const spec of ['workspace:*', 'file:../lib', 'github:me/lib', 'npm:react@18.0.0', '*', 'latest']) {
    assert.strictEqual(context.compareVersions(spec, '19.0.0'), 'skipped', spec);
  }
  for (const spec of ['^18.0.0', '~18.0.0', '>=18.0.0', '>= 18.0.0', '18.0.0', 'v18.0.0']) {
    assert.strictEqual(context.compareVersions(spec, '19.0.0'), 'major', spec);
  }
  assert.strictEqual(context.compareVersions('^19.0.0', '19.0.0'), 'current');
});

test('white stays white in an extracted palette', () => {
  const pixels = new Uint8ClampedArray(64).fill(255);
  const { document, evaluate } = loadPage('tools/colors.html', {
    Image: class { set src(_) { this.width = this.height = 4; this.onload(); } }
  });
  const createElement = document.createElement;
  document.createElement = tag => Object.assign(createElement(tag), {
    getContext: () => ({ drawImage() {}, getImageData: () => ({ data: pixels }) })
  });
  evaluate('currentImage = "x"; extractColorsFromImage()');
  assert.strictEqual(evaluate('extractedColors.map(c => rgbToHex(c.r, c.g, c.b)).join()'), '#ffffff');
});
