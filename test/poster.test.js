const test = require('node:test');
const assert = require('node:assert');
const { loadPage } = require('./fake-page.js');

async function openPoster() {
  const page = loadPage('tools/Poster Creator.html', { Event: class {} });
  const { document, el, windowEl } = page;
  const canvas = el('poster-canvas');
  const drawn = [];
  const measureText = text => ({ width: text.length * 10, actualBoundingBoxAscent: 10, actualBoundingBoxDescent: 10 });
  const ctx = new Proxy({ measureText }, {
    get: (target, name) => target[name] ?? ((...args) => { drawn.push([name, ...args]); })
  });
  Object.assign(canvas, {
    getContext: () => ctx,
    toBlob: () => { drawn.push(['toBlob']); },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: canvas.width, height: canvas.height })
  });
  document.fonts = { load: async () => {} };
  el('canvas-size').value = 'square';
  el('margin-input').value = '20';
  el('text-input').value = 'HELLO';
  await document.dispatch('DOMContentLoaded');
  await new Promise(resolve => setImmediate(resolve));
  drawn.length = 0;

  const textDrawn = () => drawn.filter(([name]) => name === 'fillText').pop().slice(1);
  const drag = async (from, to) => {
    await canvas.dispatch('mousedown', { clientX: from[0], clientY: from[1] });
    await canvas.dispatch('mousemove', { clientX: to[0], clientY: to[1] });
    await canvas.dispatch('mouseup');
  };
  const type = async text => {
    el('text-input').value = text;
    await el('text-input').dispatch('input');
  };
  return { el, windowEl, drawn, textDrawn, drag, type };
}

test('the downloaded poster has no selection box', async () => {
  const { el, drawn, drag } = await openPoster();
  await drag([540, 540], [300, 300]);
  drawn.length = 0;
  await el('download-btn').click();
  const exported = drawn.slice(0, drawn.findIndex(([name]) => name === 'toBlob'));
  assert.ok(exported.some(([name]) => name === 'fillText'));
  assert.ok(!exported.some(([name]) => name === 'strokeRect'));
});

test('resizing the window keeps text where it was dragged', async () => {
  const { windowEl, textDrawn, drag, el, drawn } = await openPoster();
  await drag([540, 540], [300, 300]);
  assert.deepStrictEqual(textDrawn(), ['HELLO', 300, 300]);
  drawn.length = 0;
  await windowEl.dispatch('resize');
  await el('download-btn').click();
  assert.deepStrictEqual(textDrawn(), ['HELLO', 300, 300]);
});

test('each undo goes back one edit, and redo comes forward again', async () => {
  const { el, textDrawn, type } = await openPoster();
  await type('ONE');
  await type('TWO');
  await el('undo-btn').click();
  assert.strictEqual(textDrawn()[0], 'ONE');
  await el('undo-btn').click();
  assert.strictEqual(textDrawn()[0], 'HELLO');
  await type('NEW');
  await el('undo-btn').click();
  assert.strictEqual(textDrawn()[0], 'HELLO');
  await el('redo-btn').click();
  assert.strictEqual(textDrawn()[0], 'NEW');
});
