/* Shared chrome: menu, responsive <details>, and the search dialog. */
(function () {
  'use strict';

  var root = document.body.getAttribute('data-root') || '';
  var isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');

  /* ---------- motion ----------
     CSS eases colour/border changes. Content that appears gets .is-entering for one eased entry animation:
     elements un-hidden, <details> opened, and new results. Nothing animates on first paint, and nothing at
     all when the reader asks for reduced motion. */
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  var motionArmed = false;
  function animateIn(el) {
    if (!motionArmed || reduceMotion.matches || !el || el.nodeType !== 1) return;
    el.classList.remove('is-entering');
    void el.offsetWidth; /* restart the animation if it is already running */
    el.classList.add('is-entering');
  }
  /* Run `done` after el's exit animation, or straight away when there is none. */
  function animateOut(el, cls, done) {
    var finished = false;
    var finish = function () { if (finished) return; finished = true; el.classList.remove(cls); done(); };
    el.classList.add(cls);
    if (reduceMotion.matches || getComputedStyle(el).animationName === 'none') { finish(); return; }
    el.addEventListener('animationend', function (e) { if (e.target === el) finish(); });
    setTimeout(finish, 400); /* safety net if animationend never fires */
  }
  document.addEventListener('animationend', function (e) {
    if (e.animationName !== 'lai-enter' && e.animationName !== 'lai-drop') return;
    var host = e.target.closest && e.target.closest('.is-entering');
    if (host) host.classList.remove('is-entering');
  });
  new MutationObserver(function (records) {
    records.forEach(function (r) {
      if (r.type === 'attributes' && r.oldValue !== null && !r.target.hidden) animateIn(r.target);
    });
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['hidden'], attributeOldValue: true });
  document.addEventListener('toggle', function (e) {
    if (e.target.tagName === 'DETAILS' && e.target.open && !e.target.classList.contains('is-collapsing')) animateIn(e.target);
  }, true);
  /* Result areas that are rebuilt on input: animate new content, but not while someone is typing. */
  var lastRender = new WeakMap();
  var resultsObserver = new MutationObserver(function (records) {
    var now = Date.now();
    records.forEach(function (r) {
      if (r.type !== 'childList' || !r.addedNodes.length) return;
      var quick = now - (lastRender.get(r.target) || 0) < 600;
      lastRender.set(r.target, now);
      if (quick) return;
      Array.prototype.forEach.call(r.addedNodes, animateIn);
    });
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-results], [data-brief-out]'), function (el) {
    resultsObserver.observe(el, { childList: true });
  });
  /* Exit: page scripts hide content with `el.hidden = true`. Intercept that setter so a visible element plays a
     short eased exit first and only then gets the attribute. `el.hidden` reads true straight away, so scripts
     see the state they set. If a sibling is shown in the same task (a tab or filter swap), the hide stays instant
     so the old and new content are never both in the layout. Setting hidden = false mid-exit cancels it. */
  var hiddenProp = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'hidden');
  var leaving = new WeakMap();   /* el -> cancel() */
  var shownParents = new Set();  /* parents with a child un-hidden in the current task */
  var clearShown = null;
  function noteShown(el) {
    if (!el.parentNode) return;
    shownParents.add(el.parentNode);
    if (!clearShown) clearShown = setTimeout(function () { shownParents.clear(); clearShown = null; }, 0);
  }
  if (hiddenProp && hiddenProp.get && hiddenProp.set) {
    Object.defineProperty(HTMLElement.prototype, 'hidden', {
      configurable: true,
      enumerable: hiddenProp.enumerable,
      get: function () { return leaving.has(this) || hiddenProp.get.call(this); },
      set: function (value) {
        var el = this;
        var cancel = leaving.get(el);
        if (value === true && cancel) return;            /* already on its way out */
        if (cancel) cancel();
        var wasHidden = hiddenProp.get.call(el);
        if (value !== true) {                             /* showing, or the 'until-found' string */
          if (wasHidden && !value) noteShown(el);
          hiddenProp.set.call(el, value);
          return;
        }
        if (wasHidden || !motionArmed || reduceMotion.matches || !el.isConnected || !el.getClientRects().length) {
          hiddenProp.set.call(el, true);
          return;
        }
        var done = false, timer;
        var finish = function (apply) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          el.removeEventListener('animationend', onEnd);
          el.classList.remove('is-leaving');
          leaving.delete(el);
          if (apply) hiddenProp.set.call(el, true);
        };
        var onEnd = function (e) { if (e.target === el && e.animationName === 'lai-leave') finish(true); };
        leaving.set(el, function () { finish(false); });
        Promise.resolve().then(function () {
          if (done) return;
          if (shownParents.has(el.parentNode)) { finish(true); return; }
          el.classList.remove('is-entering');
          el.classList.add('is-leaving');
          if (getComputedStyle(el).animationName !== 'lai-leave') { finish(true); return; }
          el.addEventListener('animationend', onEnd);
          timer = setTimeout(function () { finish(true); }, 400); /* safety net */
        });
      }
    });
  }
  /* Containers: a <details> grows and shrinks to its height instead of jumping. Content fades in as it opens
     (the toggle handler above) and out as it closes. Clicking again mid-way reverses from where it is. */
  var cssTime = function (name, fallback) {
    var v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));
    return isNaN(v) ? fallback : v * 1000;
  };
  var cssVar = function (name, fallback) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  };
  var sliding = new WeakMap(); /* details -> { anim, opening } */
  function slideDetails(d, open) {
    var summary = d.querySelector(':scope > summary');
    var running = sliding.get(d);
    var from = d.getBoundingClientRect().height;
    if (running) running.anim.cancel();
    d.classList.remove('is-collapsing');
    var to;
    if (open) { d.open = true; to = d.getBoundingClientRect().height; }
    else { d.open = false; to = d.getBoundingClientRect().height; d.open = true; d.classList.add('is-collapsing'); }
    var anim = d.animate({ height: [from + 'px', to + 'px'] }, {
      duration: open ? cssTime('--dur-slow', 320) : cssTime('--dur', 200) * 1.2,
      easing: open ? cssVar('--ease-out', 'ease-out') : cssVar('--ease-in-out', 'ease-in-out')
    });
    d.style.overflow = 'hidden';
    sliding.set(d, { anim: anim, opening: open });
    anim.onfinish = function () {
      sliding.delete(d);
      d.style.overflow = '';
      d.classList.remove('is-collapsing');
      if (!open) d.open = false;
      if (summary && !open && document.activeElement === summary) summary.focus();
    };
  }
  document.addEventListener('click', function (e) {
    if (e.defaultPrevented || !motionArmed || reduceMotion.matches) return;
    var summary = e.target.closest && e.target.closest('summary');
    var d = summary && summary.parentElement;
    if (!d || d.tagName !== 'DETAILS' || d.querySelector(':scope > summary') !== summary) return;
    if (d.classList.contains('nav-group') || e.target.closest('a')) return; /* the dropdown floats; it has its own motion */
    e.preventDefault();
    var running = sliding.get(d);
    var isOpen = running ? running.opening : d.open;
    slideDetails(d, !isOpen);
  });

  /* Scroll reveal: sections and cards below the fold rise in as they reach the viewport. What is on screen at
     load is left alone, so nothing above the fold flickers. Off for reduced motion and for print. */
  if (!reduceMotion.matches && 'IntersectionObserver' in window) {
    var revealIo = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        var el = en.target;
        revealIo.unobserve(el);
        el.classList.add('reveal-in');
        el.classList.remove('reveal-pending');
        setTimeout(function () { el.classList.remove('reveal-in'); el.style.removeProperty('--reveal-delay'); }, 900);
      });
    }, { rootMargin: '0px 0px -8% 0px' });
    var fold = window.innerHeight;
    var revealSet = document.querySelectorAll('main > section, main > article > section, .category__head, .law-item, .case, .room__card, .chapter, .callout, .pn');
    Array.prototype.forEach.call(revealSet, function (el, i) {
      if (el.closest('.reveal-pending') || el.getBoundingClientRect().top < fold) return;
      if (el.classList.contains('law-item')) {
        var siblings = Array.prototype.indexOf.call(el.parentNode.children, el);
        el.style.setProperty('--reveal-delay', (siblings % 3) * 70 + 'ms');
      }
      el.classList.add('reveal-pending');
      revealIo.observe(el);
    });
  }

  var armMotion = function () { setTimeout(function () { motionArmed = true; }, 0); };
  if (document.readyState === 'complete') armMotion(); else window.addEventListener('load', armMotion);

  /* ---------- mobile menu ---------- */
  var menuBtn = document.querySelector('[data-menu-toggle]');
  var nav = document.getElementById('site-nav');
  if (menuBtn && nav) {
    var setMenu = function (open) {
      menuBtn.setAttribute('aria-expanded', String(open));
      if (open) { nav.classList.remove('is-closing'); nav.classList.add('is-open'); return; }
      if (!nav.classList.contains('is-open')) return;
      animateOut(nav, 'is-closing', function () { if (menuBtn.getAttribute('aria-expanded') === 'false') nav.classList.remove('is-open'); });
    };
    menuBtn.addEventListener('click', function () { setMenu(menuBtn.getAttribute('aria-expanded') !== 'true'); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && menuBtn.getAttribute('aria-expanded') === 'true') { setMenu(false); menuBtn.focus(); }
    });
    window.matchMedia('(min-width: 1181px)').addEventListener('change', function (e) { if (e.matches) setMenu(false); });
  }

  /* ---------- <details> that are always open on wide screens ---------- */
  function syncDetails(selector, query, mobileFirstOpen) {
    var items = document.querySelectorAll(selector);
    if (!items.length) return;
    var mq = window.matchMedia(query);
    Array.prototype.forEach.call(items, function (d) {
      var summary = d.querySelector('summary');
      if (summary) summary.addEventListener('click', function (e) { if (mq.matches) e.preventDefault(); });
    });
    var apply = function () {
      Array.prototype.forEach.call(items, function (d, i) {
        d.open = mq.matches ? true : (mobileFirstOpen && i === 0);
        var summary = d.querySelector('summary');
        if (summary) { if (mq.matches) summary.tabIndex = -1; else summary.removeAttribute('tabindex'); }
      });
    };
    apply();
    mq.addEventListener('change', apply);
  }
  /* Tools is a <details> dropdown on wide screens (native, works without JS) and an always-open list in the mobile menu. */
  syncDetails('.nav-group', '(max-width: 1180px)', false);
  syncDetails('.toc', '(min-width: 1100px)', false);
  syncDetails('.aside-block', '(min-width: 700px)', true);

  var group = document.querySelector('.nav-group');
  if (group) {
    var wide = window.matchMedia('(min-width: 1181px)');
    var closeGroup = function () { if (wide.matches) group.open = false; };
    document.addEventListener('click', function (e) { if (!group.contains(e.target)) closeGroup(); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && wide.matches && group.open) { group.open = false; group.querySelector('summary').focus(); }
    });
    group.addEventListener('focusout', function (e) { if (e.relatedTarget && !group.contains(e.relatedTarget)) closeGroup(); });
  }

  /* ---------- search ---------- */
  var KIND_ORDER = { Pattern: 0, Section: 1, Page: 2, Rubric: 3, Review: 4, Changelog: 5 };
  var TYPE_FILTERS = [
    { id: 'all', label: 'All', kinds: null },
    { id: 'laws', label: 'Patterns', kinds: ['Pattern'] },
    { id: 'sections', label: 'Sections', kinds: ['Section'] },
    { id: 'pages', label: 'Pages', kinds: ['Page'] },
    { id: 'tools', label: 'Tools', kinds: ['Rubric', 'Review'] },
    { id: 'changelog', label: 'Changelog', kinds: ['Changelog'] }
  ];
  var dlg = null;
  var searchData = null;
  var loading = false;
  var state = { query: '', type: 'all', active: 0, results: [] };
  var returnFocus = null;

  function norm(s) {
    return String(s).toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
  }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function highlight(text, tokens) {
    var lower = norm(text), ranges = [];
    tokens.forEach(function (t) {
      if (!t) return;
      var from = 0, i;
      while ((i = lower.indexOf(t, from)) !== -1) { ranges.push([i, i + t.length]); from = i + t.length; }
    });
    ranges.sort(function (a, b) { return a[0] - b[0]; });
    var merged = [];
    ranges.forEach(function (r) {
      var last = merged[merged.length - 1];
      if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]); else merged.push(r.slice());
    });
    var out = '', pos = 0;
    merged.forEach(function (r) {
      out += escapeHtml(text.slice(pos, r[0])) + '<mark>' + escapeHtml(text.slice(r[0], r[1])) + '</mark>';
      pos = r[1];
    });
    return out + escapeHtml(text.slice(pos));
  }
  function snippet(text, tokens) {
    var lower = norm(text), idx = -1;
    for (var i = 0; i < tokens.length; i++) {
      var j = lower.indexOf(tokens[i]);
      if (j !== -1 && (idx === -1 || j < idx)) idx = j;
    }
    if (idx === -1) return text.slice(0, 140) + (text.length > 140 ? '…' : '');
    var start = Math.max(0, idx - 60), end = Math.min(text.length, idx + 120);
    if (start > 0) { var sp = text.indexOf(' ', start); if (sp !== -1 && sp < idx) start = sp + 1; }
    if (end < text.length) { var ep = text.lastIndexOf(' ', end); if (ep > idx) end = ep; }
    return (start > 0 ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '');
  }

  function run() {
    var tokens = norm(state.query).split(/\s+/).filter(Boolean);
    var all = [];
    if (!tokens.length) {
      all = searchData.filter(function (e) { return e.k === 'Pattern'; }).map(function (e) { return { e: e, score: 0 }; });
    } else {
      searchData.forEach(function (e) {
        var title = norm(e.t), sub = norm(e.s || ''), body = norm(e.x || '');
        var hay = title + ' ' + sub + ' ' + body;
        for (var i = 0; i < tokens.length; i++) if (hay.indexOf(tokens[i]) === -1) return;
        var score = 1;
        if (title.indexOf(norm(state.query).trim()) !== -1) score += 100;
        tokens.forEach(function (t) { if (title.indexOf(t) !== -1) score += 20; if (sub.indexOf(t) !== -1) score += 5; });
        if (e.k === 'Pattern') score += 10;
        all.push({ e: e, score: score });
      });
    }
    all.sort(function (a, b) {
      return b.score - a.score || KIND_ORDER[a.e.k] - KIND_ORDER[b.e.k] || String(a.e.n).localeCompare(String(b.e.n));
    });
    var counts = {};
    TYPE_FILTERS.forEach(function (f) {
      counts[f.id] = f.kinds ? all.filter(function (r) { return f.kinds.indexOf(r.e.k) !== -1; }).length : all.length;
    });
    var filter = TYPE_FILTERS.filter(function (f) { return f.id === state.type; })[0];
    var shown = filter.kinds ? all.filter(function (r) { return filter.kinds.indexOf(r.e.k) !== -1; }) : all;
    state.results = shown.slice(0, 40);
    state.active = 0;
    render(tokens, counts);
  }

  function render(tokens, counts) {
    var chips = dlg.querySelector('.search-types');
    chips.innerHTML = '';
    TYPE_FILTERS.forEach(function (f) {
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('aria-pressed', String(f.id === state.type));
      b.textContent = f.label + (f.id === 'all' ? ' ' + counts.all : ' ' + counts[f.id]);
      b.addEventListener('click', function () { state.type = f.id; run(); dlg.querySelector('input').focus(); });
      chips.appendChild(b);
    });
    var list = dlg.querySelector('.search-results');
    if (!state.results.length) {
      list.innerHTML = '<p class="search-empty">No matches for “' + escapeHtml(state.query) + '”. Try a pattern name or a word from its text.</p>';
      dlg.querySelector('input').removeAttribute('aria-activedescendant');
      return;
    }
    list.innerHTML = state.results.map(function (r, i) {
      var e = r.e;
      var title = highlight(e.t, tokens);
      var sub = e.x ? highlight(snippet(e.x, tokens), tokens) : (e.s ? highlight(e.s, tokens) : '');
      return '<a class="search-row" role="option" id="sr-' + i + '" href="' + escapeHtml(root + e.u) + '" aria-selected="' + (i === state.active) + '" data-i="' + i + '">' +
        '<span class="search-row__kind">' + escapeHtml(e.k) + ' ' + escapeHtml(e.n) + '</span>' +
        '<span><span class="search-row__title">' + title + '</span>' + (sub ? '<span class="search-row__sub">' + sub + '</span>' : '') + '</span>' +
        '<span class="search-row__go">↵ open</span></a>';
    }).join('');
    dlg.querySelector('input').setAttribute('aria-activedescendant', 'sr-' + state.active);
    Array.prototype.forEach.call(list.querySelectorAll('.search-row'), function (a) {
      a.addEventListener('mousemove', function () { setActive(+a.getAttribute('data-i'), false); });
    });
  }

  function setActive(i, scroll) {
    var rows = dlg.querySelectorAll('.search-row');
    if (!rows.length) return;
    state.active = (i + rows.length) % rows.length;
    Array.prototype.forEach.call(rows, function (r, n) { r.setAttribute('aria-selected', String(n === state.active)); });
    dlg.querySelector('input').setAttribute('aria-activedescendant', 'sr-' + state.active);
    if (scroll) rows[state.active].scrollIntoView({ block: 'nearest' });
  }

  function build() {
    var wrap = document.createElement('div');
    wrap.className = 'search-overlay';
    wrap.innerHTML =
      '<div class="search-dialog" role="dialog" aria-modal="true" aria-label="Search the patterns">' +
      '<div class="search-dialog__input"><input type="text" role="combobox" aria-expanded="true" aria-controls="search-list" aria-autocomplete="list" ' +
      'placeholder="Search patterns, sections, tools" autocomplete="off" spellcheck="false" aria-label="Search"><kbd>esc</kbd></div>' +
      '<div class="search-types" role="group" aria-label="Result type"></div>' +
      '<div class="search-results" id="search-list" role="listbox" aria-label="Results"></div>' +
      '<div class="search-hints"><span>↑↓ move</span><span>↵ open</span><span>' + (isMac ? '⌘' : 'Ctrl') + '↵ new tab</span></div></div>';
    document.body.appendChild(wrap);
    wrap.addEventListener('mousedown', function (e) { if (e.target === wrap) closeSearch(); });
    var input = wrap.querySelector('input');
    input.addEventListener('input', function () { state.query = input.value; run(); });
    wrap.addEventListener('keydown', onKey);
    return wrap;
  }

  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); closeSearch(); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(state.active + 1, true); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive(state.active - 1, true); return; }
    if (e.key === 'Enter' && e.target.tagName === 'INPUT') {
      var row = dlg.querySelectorAll('.search-row')[state.active];
      if (row) {
        e.preventDefault();
        if (e.metaKey || e.ctrlKey) window.open(row.href, '_blank', 'noopener'); else window.location.href = row.href;
      }
      return;
    }
    if (e.key === 'Tab') {
      var f = dlg.querySelectorAll('input, button');
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }

  function openSearch(trigger) {
    if (dlg) return;
    returnFocus = trigger || document.activeElement;
    dlg = build();
    document.body.classList.add('is-locked');
    var input = dlg.querySelector('input');
    input.focus();
    var start = function () { run(); };
    if (window.LAI_SEARCH) { searchData = window.LAI_SEARCH; start(); return; }
    if (loading) return;
    loading = true;
    dlg.querySelector('.search-results').innerHTML = '<p class="search-empty">Loading…</p>';
    var s = document.createElement('script');
    s.src = root + 'js/search-index.js';
    s.onload = function () { loading = false; searchData = window.LAI_SEARCH; if (dlg) { state.query = input.value; start(); } };
    s.onerror = function () { loading = false; if (dlg) dlg.querySelector('.search-results').innerHTML = '<p class="search-empty">Search could not load. Use the patterns index instead.</p>'; };
    document.head.appendChild(s);
  }

  function closeSearch() {
    if (!dlg) return;
    var closing = dlg;
    animateOut(closing, 'is-closing', function () { closing.remove(); });
    dlg = null;
    state.query = '';
    state.type = 'all';
    document.body.classList.remove('is-locked');
    if (returnFocus && returnFocus.focus) returnFocus.focus();
  }

  Array.prototype.forEach.call(document.querySelectorAll('[data-search-open]'), function (b) {
    b.addEventListener('click', function () { openSearch(b); });
  });
  document.addEventListener('keydown', function (e) {
    var t = e.target, typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (dlg) closeSearch(); else openSearch(); }
    else if (e.key === '/' && !typing && !dlg && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); openSearch(); }
  });
})();
