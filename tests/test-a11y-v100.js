#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const uiJs = fs.readFileSync(path.join(ROOT, 'js', 'ui.js'), 'utf8');
const appJs = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'styles', 'app.css'), 'utf8');

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log('  ✔ ' + name);
}

console.log('\n========================================');
console.log(' Masar RTC — Accessibility Verification');
console.log('========================================\n');

check('#app omits role="application" and wraps screens in <main id="main-content" tabindex="-1">', () => {
  assert(!/id="app"[^>]*role="application"/.test(html), '#app must not have role="application"');
  assert(/<main\s+id="main-content"\s+tabindex="-1">/.test(html), 'Missing <main id="main-content" tabindex="-1">');
  assert(/<\/main>/.test(html), 'Missing closing </main>');
  const mainOpen = html.indexOf('<main id="main-content"');
  const mainClose = html.indexOf('</main>');
  const firstScreen = html.indexOf('id="screen-splash"');
  const lastScreen = html.indexOf('id="screen-a-broadcast"');
  assert(mainOpen < firstScreen && lastScreen < mainClose, 'All static .screen views must reside inside <main>');
});

check('div tags in index.html are balanced', () => {
  const opens = (html.match(/<div\b/g) || []).length;
  const closes = (html.match(/<\/div>/g) || []).length;
  assert.strictEqual(opens, closes, `Unbalanced div tags: ${opens} opens vs ${closes} closes`);
});

check('All .glass-header elements use semantic <header> tags', () => {
  assert(!/<div[^>]*class="[^"]*glass-header/.test(html), 'index.html still has <div class="glass-header">');
  assert(!/<div[^>]*class="[^"]*glass-header/.test(appJs), 'app.js still has <div class="glass-header">');
  const headers = html.match(/<header\s+class="glass-header">/g) || [];
  assert(headers.length >= 19, `Expected >= 19 <header class="glass-header">, found ${headers.length}`);
});

check('All three bottom navigation bars use <nav> with distinct Arabic aria-label attributes', () => {
  const navIds = ['nav-student', 'nav-volunteer', 'nav-admin'];
  const labels = new Set();
  for (const id of navIds) {
    const m = html.match(new RegExp(`<nav\\s+id="${id}"[^>]*aria-label="([^"]+)"`));
    assert(m && m[1].trim().length > 0, `Missing <nav id="${id}" aria-label="...">`);
    labels.add(m[1].trim());
  }
  assert.strictEqual(labels.size, 3, 'Bottom nav aria-labels must be distinct');
});

check('.skip-link targets #main-content and styles/app.css sizes #main-content', () => {
  assert(/<a\s+class="skip-link"\s+href="#main-content">/.test(html), '.skip-link must target #main-content');
  assert(/#main-content\{[^}]*position:relative[^}]*width:100%[^}]*height:100%/.test(css), '#main-content must set position:relative, width:100%, height:100%');
});

check('All icon-btn back buttons and #vh-av have localized aria-label', () => {
  const iconBtns = html.match(/<button[^>]*class="[^"]*icon-btn[^"]*"[^>]*>/g) || [];
  assert(iconBtns.length >= 20, `Expected >= 20 icon-btn elements, found ${iconBtns.length}`);
  for (const btn of iconBtns) {
    assert(/aria-label="[^"]+"/.test(btn), `Unlabeled icon-btn in index.html: ${btn}`);
  }
  assert(/<button[^>]*id="vh-av"[^>]*aria-label="[^"]+"/.test(html), '#vh-av must have aria-label');
  const dynBack = appJs.match(/<button[^>]*class="icon-btn"[^>]*>/g) || [];
  for (const btn of dynBack) {
    assert(/aria-label="[^"]+"/.test(btn), `Unlabeled dynamic icon-btn in app.js: ${btn}`);
  }
});

check('openPicker close button and #csp-search have accessible names in js/ui.js', () => {
  assert(/data-close\s+aria-label="إغلاق"/.test(uiJs), 'openPicker close button missing aria-label="إغلاق"');
  assert(/for="csp-search"/.test(uiJs) && /id="csp-search"[^>]*aria-label="[^"]+"/.test(uiJs), '#csp-search missing label/aria-label');
});

check('All <label> elements in index.html have explicit for attributes matching element IDs', () => {
  const labels = html.match(/<label\b[^>]*>/g) || [];
  assert(labels.length >= 10, `Expected >= 10 <label> elements, found ${labels.length}`);
  for (const lbl of labels) {
    const m = lbl.match(/for="([^"]+)"/);
    assert(m && m[1], `Label missing for attribute: ${lbl}`);
    assert(html.includes(`id="${m[1]}"`), `Label for="${m[1]}" has no matching id in index.html`);
  }
});

check('Admin user search and role filter have associated labels', () => {
  assert(/for="au-search"/.test(html) && /id="au-search"/.test(html), 'Missing label/id for admin user search');
  assert(/for="au-role"/.test(html) && /id="au-role"/.test(html), 'Missing label/id for #au-role');
});

check('Static inline error spans have role="alert" and aria-live="assertive"', () => {
  for (const id of ['err-name', 'err-phone', 'err-branch']) {
    const m = html.match(new RegExp(`<span[^>]*id="${id}"[^>]*>`));
    assert(m, `Missing error span #${id}`);
    assert(/role="alert"/.test(m[0]), `#${id} missing role="alert"`);
    assert(/aria-live="assertive"/.test(m[0]), `#${id} missing aria-live="assertive"`);
  }
});

check('No bare <label class="lbl"> without for remains in app.js', () => {
  const bareLabels = appJs.match(/<label\s+class="lbl">/g) || [];
  assert.strictEqual(bareLabels.length, 0, `Found ${bareLabels.length} <label class="lbl"> without for in app.js`);
});

check('RTCUI.field, setFieldError, and clearFieldError wire ARIA attributes properly', () => {
  const elements = {};
  function makeEl(id) {
    const attrs = {};
    const classes = new Set();
    return {
      id,
      innerHTML: '',
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        contains: (c) => classes.has(c)
      },
      setAttribute: (k, v) => { attrs[k] = String(v); },
      getAttribute: (k) => (k in attrs ? attrs[k] : null),
      removeAttribute: (k) => { delete attrs[k]; }
    };
  }
  elements['test-input'] = makeEl('test-input');
  elements['test-err'] = makeEl('test-err');

  const sandbox = {
    window: {
      RTCSec: { esc: (s) => String(s == null ? '' : s), safeColor: (c) => c, safeIcon: (i) => i, haptic: () => {} }
    },
    document: {
      getElementById: (id) => elements[id] || null
    }
  };
  sandbox.window.window = sandbox.window;
  vm.runInNewContext(uiJs, sandbox);
  const RTCUI = sandbox.window.RTCUI;

  assert.strictEqual(typeof RTCUI.field, 'function', 'RTCUI.field must be exported');
  assert.strictEqual(typeof RTCUI.setFieldError, 'function', 'RTCUI.setFieldError must be exported');
  assert.strictEqual(typeof RTCUI.clearFieldError, 'function', 'RTCUI.clearFieldError must be exported');

  const markup = RTCUI.field({
    id: 'demo-id',
    label: 'الاسم',
    required: true,
    control: '<input id="demo-id" class="inp">',
    errorId: 'demo-err',
    errorText: 'مطلوب'
  });
  assert(markup.includes('for="demo-id"'), 'RTCUI.field must emit for attribute');
  assert(markup.includes('role="alert"'), 'RTCUI.field error span must emit role="alert"');
  assert(markup.includes('aria-live="assertive"'), 'RTCUI.field error span must emit aria-live="assertive"');

  RTCUI.setFieldError('test-input', 'test-err', 'حقل مطلوب');
  assert.strictEqual(elements['test-input'].getAttribute('aria-invalid'), 'true');
  assert.strictEqual(elements['test-input'].getAttribute('aria-describedby'), 'test-err');
  assert(elements['test-input'].classList.contains('bad'));
  assert.strictEqual(elements['test-err'].getAttribute('role'), 'alert');
  assert.strictEqual(elements['test-err'].getAttribute('aria-live'), 'assertive');
  assert(elements['test-err'].classList.contains('show'));

  RTCUI.clearFieldError('test-input', 'test-err');
  assert.strictEqual(elements['test-input'].getAttribute('aria-invalid'), null);
  assert.strictEqual(elements['test-input'].getAttribute('aria-describedby'), null);
  assert(!elements['test-input'].classList.contains('bad'));
  assert(!elements['test-err'].classList.contains('show'));
});

console.log(`\n✅ All ${passed} accessibility checks passed!\n`);
