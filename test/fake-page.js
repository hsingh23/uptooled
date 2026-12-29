const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');

class FakeElement {
  constructor(tag = 'div') {
    this.tag = tag;
    this.children = [];
    this.parentElement = null;
    this.style = {};
    this.dataset = {};
    this.listeners = {};
    this.value = '';
    this.text = '';
    const classes = new Set();
    this.classList = {
      add: c => classes.add(c),
      remove: c => classes.delete(c),
      contains: c => classes.has(c),
      toggle: c => (classes.has(c) ? classes.delete(c) : classes.add(c))
    };
  }
  get textContent() { return this.text + this.children.map(c => c.textContent).join(''); }
  set textContent(value) { this.children = []; this.text = String(value); }
  get innerHTML() { return this.html || ''; }
  set innerHTML(value) { this.children = []; this.text = ''; this.html = value; }
  get src() { return this.url; }
  set src(value) { this.url = value; this.navigations = (this.navigations || 0) + 1; }
  append(...nodes) {
    for (const node of nodes) {
      const child = node instanceof FakeElement ? node : Object.assign(new FakeElement('#text'), { text: node });
      child.parentElement = this;
      this.children.push(child);
    }
  }
  appendChild(node) { this.append(node); }
  remove() { this.parentElement.children = this.parentElement.children.filter(c => c !== this); }
  replaceWith(node) {
    const siblings = this.parentElement.children;
    node.parentElement = this.parentElement;
    siblings[siblings.indexOf(this)] = node;
  }
  querySelectorAll(tag) {
    return this.children.flatMap(c => [...(c.tag === tag ? [c] : []), ...c.querySelectorAll(tag)]);
  }
  querySelector(tag) {
    if (!this.querySelectorAll(tag).length) this.append(new FakeElement(tag));
    return this.querySelectorAll(tag)[0];
  }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  dispatch(type, event = {}) {
    return Promise.all((this.listeners[type] || []).map(fn => fn({ preventDefault() {}, target: this, ...event })));
  }
  click() { return this.dispatch('click'); }
  focus() {}
  setAttribute() {}
}

// Runs a page's own script against a fake DOM, so tests exercise the shipped file.
function loadPage(file, globals = {}) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const code = file.endsWith('.html') ? [...source.matchAll(/<script>([\s\S]*?)<\/script>/g)].pop()[1] : source;
  const byId = {};
  const el = id => (byId[id] ||= new FakeElement());
  const document = Object.assign(new FakeElement('document'), {
    getElementById: el,
    getElementsByName: () => [],
    querySelector: el,
    createElement: tag => new FakeElement(tag),
    createTextNode: text => Object.assign(new FakeElement('#text'), { text })
  });
  const store = {};
  const windowEl = new FakeElement('window');
  const context = vm.createContext({
    document,
    console: { ...console, error() {} },
    setTimeout: () => 0,
    clearTimeout() {},
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    atob,
    btoa,
    localStorage: {
      getItem: key => store[key] ?? null,
      setItem: (key, value) => { store[key] = String(value); },
      removeItem: key => { delete store[key]; }
    },
    addEventListener: (type, fn) => windowEl.addEventListener(type, fn),
    ...globals
  });
  context.window = context;
  vm.runInContext(code, context, { filename: file });
  return { context, document, el, windowEl, store, evaluate: expression => vm.runInContext(expression, context) };
}

module.exports = { loadPage };
