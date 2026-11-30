/* Plan an evaluation: the eval plan one-pager as a form. Answers are kept in this browser only (localStorage,
   when it is available). The plan is built from the form itself, so the section headings and questions on the
   page are the ones in the Markdown, the print view and the status line. */
(function () {
  'use strict';

  var form = document.querySelector('[data-plan]');
  if (!form) return;

  var KEY = 'lai.evalPlan';
  var Z95 = 1.959963984540054;
  var stats = window.LAIStats;
  var statusEl = document.querySelector('[data-plan-status]');
  var printEl = document.querySelector('[data-plan-print-out]');
  var commit = form.getAttribute('data-commit');
  var sections = Array.prototype.slice.call(form.querySelectorAll('.plan__sec'));

  Array.prototype.forEach.call(document.querySelectorAll('[data-js-only]'), function (el) { el.hidden = false; });

  /* ---------- saving ---------- */
  function values() {
    var v = {};
    Array.prototype.forEach.call(form.elements, function (el) { if (el.name) v[el.name] = el.value; });
    return v;
  }
  function save() {
    try { window.localStorage.setItem(KEY, JSON.stringify(values())); } catch (e) { /* storage unavailable */ }
  }
  function restore() {
    var saved = null;
    try { saved = JSON.parse(window.localStorage.getItem(KEY) || 'null'); } catch (e) { saved = null; }
    if (!saved || typeof saved !== 'object') return;
    Array.prototype.forEach.call(form.elements, function (el) {
      if (el.name && typeof saved[el.name] === 'string') el.value = saved[el.name];
    });
  }

  /* ---------- numbers ---------- */
  function num(name) {
    var el = form.elements[name];
    if (!el || el.value.trim() === '') return null;
    var n = Number(el.value);
    return isFinite(n) ? n : null;
  }
  function int(n) { return Math.round(n).toLocaleString('en-US'); }

  /* Model calls to run the locked test set once: items x variants x runs. */
  function callsLine() {
    var items = num('items'), variants = num('variants'), runs = num('runs');
    if (!items || !variants || !runs || items < 1 || variants < 1 || runs < 1) return '';
    return 'Running the locked test set once takes ' + int(items) + ' items × ' + int(variants) +
      (variants === 1 ? ' variant' : ' variants') + ' × ' + int(runs) + (runs === 1 ? ' run' : ' runs') +
      ' = ' + int(items * variants * runs) + ' model calls.';
  }

  /* Wilson 95% interval at the expected pass rate on the planned number of items. */
  function intervalLine() {
    var items = num('items'), pct = num('expected');
    if (!stats || !items || items < 1 || pct === null || pct < 0 || pct > 100) return '';
    var n = Math.round(items);
    var ci = stats.wilson(pct / 100, n, Z95);
    return 'With ' + int(n) + ' items and a pass rate near ' + pct + '%, the 95% interval runs from about ' +
      (ci.low * 100).toFixed(1) + '% to ' + (ci.high * 100).toFixed(1) +
      '%. It covers which items were drawn, not run-to-run variation.';
  }

  function updateCalcs() {
    var lines = { calls: callsLine(), interval: intervalLine() };
    Object.keys(lines).forEach(function (k) {
      var el = form.querySelector('[data-plan-calc="' + k + '"]');
      if (!el) return;
      el.textContent = lines[k];
      el.hidden = !lines[k];
    });
    return lines;
  }

  /* ---------- reading the form ---------- */
  function fieldsOf(sec) {
    return Array.prototype.map.call(sec.querySelectorAll('.plan__field'), function (f) {
      var ctl = f.querySelector('input, textarea');
      return { label: f.querySelector('label').textContent, value: ctl.value.trim(), name: ctl.name };
    });
  }
  function read() {
    var calcs = updateCalcs();
    return sections.map(function (sec) {
      var n = sec.getAttribute('data-n');
      var extra = [];
      var heading = sec.getAttribute('data-heading');
      if (heading === 'Prompt variants and repeats' && calcs.calls) extra.push(calcs.calls);
      if (heading === 'Slices and sample size' && calcs.interval) extra.push(calcs.interval);
      if (heading === 'Stopping rules' && commit) extra.push(commit);
      return { n: n, heading: heading, fields: fieldsOf(sec), extra: extra };
    });
  }

  function status(plan) {
    var numbered = plan.filter(function (s) { return s.n; });
    var blank = numbered.filter(function (s) { return s.fields.every(function (f) { return !f.value; }); });
    var started = numbered.length - blank.length;
    if (!started) return 'Nothing filled in yet. Start with the decision: everything else follows from it.';
    var msg = started + ' of ' + numbered.length + ' sections have an answer.';
    if (blank.length) msg += ' Still blank: ' + blank.map(function (s) { return s.heading; }).join(', ') + '.';
    else msg += ' Every section has something in it.';
    return msg;
  }

  /* ---------- Markdown ---------- */
  function title(plan) {
    var sys = plan[0].fields.filter(function (f) { return f.name === 'system'; })[0];
    return 'Eval plan' + (sys && sys.value ? ': ' + sys.value : '');
  }
  function markdown(plan) {
    var out = ['# ' + title(plan), ''];
    plan.forEach(function (s) {
      if (s.n) out.push('## ' + s.n + '. ' + s.heading, '');
      s.fields.forEach(function (f) {
        if (f.value.indexOf('\n') !== -1) out.push('**' + f.label + '**', '', f.value, '');
        else out.push('**' + f.label + '** ' + f.value, '');
      });
      s.extra.forEach(function (line) { out.push(line, ''); });
    });
    out.push('---', '', 'Made with the eval plan builder from the AI Evaluation Field Guide, https://aievalfieldguide.com/eval-plan (CC BY 4.0).', '');
    return out.join('\n');
  }

  /* ---------- print view ---------- */
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function renderPrint(plan) {
    printEl.textContent = '';
    printEl.appendChild(el('h1', '', title(plan)));
    plan.forEach(function (s) {
      if (s.n) printEl.appendChild(el('h2', '', s.n + '. ' + s.heading));
      s.fields.forEach(function (f) {
        var row = el('div', 'plan__pq');
        row.appendChild(el('p', 'plan__pl', f.label));
        row.appendChild(el('p', f.value ? 'plan__pv' : 'plan__pv plan__pv--blank', f.value || ' '));
        printEl.appendChild(row);
      });
      s.extra.forEach(function (line) { printEl.appendChild(el('p', 'plan__px', line)); });
    });
    printEl.appendChild(el('p', 'plan__pfoot', 'AI Evaluation Field Guide · aievalfieldguide.com/eval-plan · CC BY 4.0'));
  }

  /* ---------- buttons ---------- */
  function flash(btn, text) {
    var was = btn.getAttribute('data-label') || btn.textContent;
    btn.setAttribute('data-label', was);
    btn.textContent = text;
    window.setTimeout(function () { btn.textContent = was; }, 1800);
  }
  function copyText(text, btn) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { flash(btn, 'Copied'); }, function () { fallbackCopy(text, btn); });
    } else fallbackCopy(text, btn);
  }
  function fallbackCopy(text, btn) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    flash(btn, ok ? 'Copied' : 'Copy failed');
  }
  function slug(s) { return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60); }

  document.querySelector('[data-plan-copy]').addEventListener('click', function (e) { copyText(markdown(read()), e.currentTarget); });
  document.querySelector('[data-plan-download]').addEventListener('click', function () {
    var plan = read();
    var blob = new Blob([markdown(plan)], { type: 'text/markdown;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (slug(title(plan)) || 'eval-plan') + '.md';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    window.setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  });
  document.querySelector('[data-plan-print]').addEventListener('click', function () { renderPrint(read()); window.print(); });
  document.querySelector('[data-plan-clear]').addEventListener('click', function () {
    if (!window.confirm('Clear every answer on this page? This cannot be undone.')) return;
    form.reset();
    try { window.localStorage.removeItem(KEY); } catch (e) { /* storage unavailable */ }
    refresh();
  });

  /* ---------- wiring ---------- */
  var timer = null;
  function refresh() {
    var plan = read();
    if (statusEl) statusEl.textContent = status(plan);
  }
  form.addEventListener('input', function () {
    refresh();
    window.clearTimeout(timer);
    timer = window.setTimeout(save, 300);
  });
  window.addEventListener('beforeprint', function () { renderPrint(read()); });

  restore();
  refresh();
})();
