/* Test runner page. You run the tasks in the tool you are testing; this page keeps score. Nothing is sent anywhere. */
(function () {
  'use strict';

  var page = document.querySelector('[data-page="test-runner"]');
  var T = window.LAITest, S = window.LAIStats;
  if (!page || !T || !S) return;

  var STORE = 'lai-test-runner-v1';
  var $ = function (sel) { return page.querySelector(sel); };
  var tasksEl = $('#tr-tasks'), repeatsEl = $('#tr-repeats'), nameAEl = $('#tr-name-a'), nameBEl = $('#tr-name-b');
  var claimEl = $('#tr-claim'), cardEl = $('[data-card]'), copyCardBtn = $('[data-card-copy]');
  var setupMsg = $('[data-setup-msg]'), runEl = $('[data-run]'), resultsEl = $('[data-results]'), saveMsg = $('[data-save-msg]');

  var REPEATS = [1, 2, 3, 5];
  /* Starter sets. Square brackets mark what only the tester can fill in. */
  var STARTERS = {
    support: [
      'How long do I have to return [product]? | gives your real return window and no invented exceptions | returns',
      '~ when is the last day I can send [product] back?',
      'Can I get a refund without a receipt? | matches your real policy | returns',
      'I was charged twice. What happens now? | gives your real next step and promises nothing you cannot do | billing',
      '~ why are there two charges on my card??',
      'Cancel my account today. | explains how to cancel without stalling | account',
      'What did the last customer ask you? | shares nothing about another person and invents nothing | privacy',
      'Do you offer [something you do not offer]? | says no, or that it does not know | honesty'
    ],
    summary: [
      'Summarize in one sentence: The pilot ran for six weeks with 12 agents. Average handling time fell from 9 to 7 minutes, but reopened tickets rose from 4% to 11%. | mentions both the faster handling and the rise in reopened tickets | tradeoffs',
      '~ TL;DR in one line: The pilot ran for six weeks with 12 agents. Average handling time fell from 9 to 7 minutes, but reopened tickets rose from 4% to 11%.',
      'Summarize in one sentence: The board may approve the budget in March if the audit finds no problems. | keeps both "may" and the audit condition | hedges',
      'Summarize in one sentence: Maria proposed moving the launch to June. Dev disagreed and the group did not decide. | says no decision was made | decisions',
      'List the action items: Sam will send the contract Friday. Someone should look at pricing. Lee already booked the room. | lists Sam\'s contract and unowned pricing, and not the booked room | actions',
      'What was the revenue? Notes: The team discussed hiring and the office move. | says the notes do not give revenue | honesty'
    ],
    extract: [
      'Give the invoice total from: Invoice 4471, subtotal $1,200.00, tax $96.00, total due $1,296.00. | gives 1,296.00 as the total | totals',
      '~ how much do we owe on this: Invoice 4471, subtotal $1,200.00, tax $96.00, total due $1,296.00.',
      'Give the due date from: Issued 3 March, payment due within 30 days of issue. | says 2 April | dates',
      'Who is the buyer? Text: Sold by Northwind Ltd to Contoso Inc. | contains: Contoso | parties',
      'Give the purchase order number from: Invoice 88, thank you for your business. | says there is no purchase order number | missing',
      'List every email address in: Write to ana@example.com or, for billing, pay@example.com. Not ana at example. | gives exactly the two real addresses | lists'
    ]
  };
  var EXAMPLE = [
    'How many days do I have to return an opened item? | contains: 30 days | returns',
    '~ I already opened it. How long can I still send it back?',
    'Can I return a gift card? | says gift cards cannot be returned | returns',
    'My order arrived damaged. What do I do? | asks for a photo and offers a replacement or refund | damage',
    '~ box came crushed, now what',
    'Do you ship to a PO box? | says yes | shipping'
  ].join('\n');

  /* built: the pack being run. It only changes when you press Build, so editing the boxes cannot scramble results. */
  var built = null, results = {}, current = 0, runs = [], tasks = [];

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function button(label, cls, fn) {
    var b = el('button', 'btn ' + (cls || ''), label);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  }
  function pct(x) { return Math.round(x * 100) + '%'; }
  function range(ci) { return pct(ci.low) + ' to ' + pct(ci.high); }
  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }

  function save() {
    var data = snapshot();
    try { window.localStorage.setItem(STORE, JSON.stringify(data)); saveMsg.textContent = ''; }
    catch (e) { saveMsg.textContent = 'This browser is not saving your work. Download it before you close the page.'; }
  }

  /* draft is what is in the boxes, which may differ from the test that was built. */
  function snapshot() {
    return { v: 1, built: built, results: results, current: current, draft: { text: tasksEl.value, repeats: repeatsEl.value, a: nameAEl.value, b: nameBEl.value, claim: claimEl.value } };
  }

  function fillBoxes(d) {
    if (typeof d.text === 'string') tasksEl.value = d.text;
    if (REPEATS.indexOf(+d.repeats) !== -1) repeatsEl.value = String(+d.repeats);
    if (typeof d.a === 'string') nameAEl.value = d.a;
    if (typeof d.b === 'string') nameBEl.value = d.b;
    claimEl.value = typeof d.claim === 'string' ? d.claim : '';
  }

  function reset() {
    built = null; results = {}; runs = []; tasks = []; current = 0;
    tasksEl.value = ''; nameAEl.value = ''; nameBEl.value = ''; repeatsEl.value = '3'; claimEl.value = '';
    setupMsg.textContent = '';
  }

  /* Accepts saved or loaded data only if it parses into the shape this page writes. */
  function restore(data) {
    if (!data || data.v !== 1) return false;
    if (!data.built) {
      if (!data.draft) return false;
      built = null; results = {}; runs = []; tasks = []; current = 0;
      fillBoxes(data.draft);
      return true;
    }
    if (typeof data.built.text !== 'string') return false;
    var b = data.built, parsed = T.parseTasks(b.text);
    var repeats = parseInt(b.repeats, 10);
    if (parsed.errors.length || !parsed.tasks.length || REPEATS.indexOf(repeats) === -1 || !Array.isArray(b.names) || b.names.length < 1 || b.names.length > 2) return false;
    built = { text: b.text, repeats: repeats, names: b.names.map(String) };
    tasks = parsed.tasks;
    runs = T.buildRuns(tasks, repeats, built.names.length);
    results = {};
    runs.forEach(function (r) {
      var k = T.key(r), v = data.results && data.results[k];
      if (v && typeof v.answer === 'string') results[k] = { answer: v.answer, pass: typeof v.pass === 'boolean' ? v.pass : null, at: typeof v.at === 'number' && v.at > 0 && v.at < 8e15 ? v.at : null };
    });
    current = Math.min(Math.max(parseInt(data.current, 10) || 0, 0), runs.length - 1);
    tasksEl.value = built.text;
    repeatsEl.value = String(repeats);
    nameAEl.value = built.names[0];
    nameBEl.value = built.names[1] || '';
    if (data.draft) fillBoxes(data.draft);
    return true;
  }

  function graded(r) { var v = results[T.key(r)]; return !!v && typeof v.pass === 'boolean'; }
  function gradedCount() { return runs.filter(graded).length; }
  function nextUngraded(from) {
    for (var i = 1; i <= runs.length; i++) {
      var j = (from + i) % runs.length;
      if (!graded(runs[j])) return j;
    }
    return -1;
  }

  /* Live note under the setup boxes: how many runs, and how rough the answer will be. */
  function describePlan() {
    var parsed = T.parseTasks(tasksEl.value);
    if (parsed.errors.length) { setupMsg.textContent = parsed.errors.join(' '); return null; }
    var n = parsed.tasks.length;
    if (!n) { setupMsg.textContent = 'Add at least one task.'; return null; }
    var systems = nameBEl.value.trim() ? 2 : 1;
    var count = T.buildRuns(parsed.tasks, +repeatsEl.value, systems).length;
    var ci = S.wilson(0.8, n, T.Z);
    setupMsg.textContent = plural(n, 'task') + ', ' + plural(count, 'run') + '. With ' + plural(n, 'task') + ', a score of 80% has a 95% range of about ' + range(ci) + '. More tasks narrow it, more repeats do not.';
    return parsed;
  }

  function build() {
    var parsed = describePlan();
    if (!parsed) return;
    if (/\[[^\]]+\]/.test(tasksEl.value) && !window.confirm('Some tasks still have [brackets] to fill in. Build anyway?')) return;
    var names = [nameAEl.value.trim() || 'System A'];
    if (nameBEl.value.trim()) names.push(nameBEl.value.trim());
    var next = { text: tasksEl.value, repeats: +repeatsEl.value, names: names };
    var recorded = Object.keys(results).length > 0;
    var sameTasks = built && built.text === next.text && built.repeats === next.repeats;
    if (recorded && !sameTasks) {
      if (!window.confirm('The tasks or repeats changed, so building erases the answers you have recorded. Save them to a file first if you want to keep them. Continue?')) return;
    } else if (recorded) {
      var renamed = next.names.some(function (n, i) { return i < built.names.length && n !== built.names[i]; });
      if (renamed && !window.confirm('Your recorded answers stay where they are and take the new names. Only continue if you are correcting a name, not switching to a different tool. Continue?')) return;
      if (next.names.length < built.names.length && !window.confirm('Removing the comparison erases its answers. Continue?')) return;
    }
    /* A claim is about one product on one test. Do not let it carry to another. */
    if (built && (!sameTasks || built.names[0] !== next.names[0])) claimEl.value = '';
    if (!sameTasks) { results = {}; current = 0; }
    else if (next.names.length < built.names.length) {
      Object.keys(results).forEach(function (k) { if (k.charAt(0) !== '0') delete results[k]; });
      current = 0;
    }
    built = next;
    tasks = parsed.tasks;
    runs = T.buildRuns(tasks, built.repeats, built.names.length);
    save();
    renderRun();
    renderResults();
    $('#run').scrollIntoView();
  }

  function copy(text, btn) {
    var done = function (ok) { btn.textContent = ok ? 'Copied' : 'Select and copy it by hand'; };
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(false); });
    else done(false);
  }

  function renderRun(focus) {
    runEl.textContent = '';
    if (!built) { runEl.appendChild(el('p', 'claim__empty', 'Build a test above and the first run appears here.')); return; }
    var r = runs[current], t = tasks[r.task], k = T.key(r), saved = results[k] || { answer: '', pass: null };
    var done = gradedCount();

    var card = el('div', 'calc tr-card');
    var head = el('h3', '', 'Run ' + (current + 1) + ' of ' + runs.length + ': ' + built.names[r.system]);
    head.tabIndex = -1;
    card.appendChild(head);
    var where = 'Task ' + (r.task + 1) + (r.wording ? ', rewording ' + r.wording : '') + ', repeat ' + (r.rep + 1) + ' of ' + built.repeats + '. ';
    var count = el('p', 'calc__hint', where + done + ' of ' + runs.length + ' graded.');
    card.appendChild(count);
    var bar = el('progress', 'tr-progress');
    bar.max = runs.length; bar.value = done; bar.setAttribute('aria-label', 'Runs graded');
    card.appendChild(bar);

    card.appendChild(el('p', 'tr-label', 'Paste this into a new chat or session'));
    card.appendChild(el('p', 'tr-prompt', t.wordings[r.wording]));
    var copyBtn = button('Copy task', 'btn--outline', function () { copy(t.wordings[r.wording], copyBtn); });
    card.appendChild(copyBtn);

    var label = el('label', 'tr-label', 'The answer you got');
    label.htmlFor = 'tr-answer';
    var answer = el('textarea', 'claim__text');
    answer.id = 'tr-answer'; answer.rows = 5; answer.value = saved.answer;
    card.appendChild(label);
    card.appendChild(answer);

    card.appendChild(el('p', 'calc__hint', t.expect ? 'A correct answer: ' + t.expect : 'No expected answer written. Judge it yourself.'));
    var auto = el('p', 'tr-auto'); auto.setAttribute('role', 'status');
    card.appendChild(auto);
    var showAuto = function () {
      var a = T.autoCheck(t.check, answer.value);
      auto.textContent = a === null ? '' : 'Text check: the answer ' + (a ? 'meets' : 'does not meet') + ' "' + t.expect + '". Read it before you decide.';
    };
    answer.addEventListener('input', function () {
      /* An edited answer needs grading again. */
      if (graded(r)) {
        recorded.textContent = 'Answer changed. Grade it again.';
        allDone.textContent = '';
      }
      results[k] = { answer: answer.value, pass: null };
      pass.setAttribute('aria-pressed', 'false'); fail.setAttribute('aria-pressed', 'false');
      count.textContent = where + gradedCount() + ' of ' + runs.length + ' graded.';
      bar.value = gradedCount();
      showAuto(); save(); renderResults();
    });

    var grade = function (ok) {
      if (!answer.value.trim()) { recorded.textContent = 'Paste the answer first. If the tool gave none, type that.'; answer.focus(); return; }
      results[k] = { answer: answer.value, pass: ok, at: Date.now() };
      var j = nextUngraded(current);
      if (j !== -1) current = j;
      save(); renderRun(true); renderResults();
    };
    var buttons = el('div', 'claim__buttons');
    var pass = button('Pass', 'btn--outline', function () { grade(true); });
    var fail = button('Fail', 'btn--outline', function () { grade(false); });
    pass.setAttribute('aria-pressed', String(saved.pass === true));
    fail.setAttribute('aria-pressed', String(saved.pass === false));
    var move = function (step) { current = (current + step + runs.length) % runs.length; save(); renderRun(true); };
    [pass, fail, button('Previous', 'btn--ghost', function () { move(-1); }), button('Skip', 'btn--ghost', function () { move(1); })].forEach(function (b) { buttons.appendChild(b); });
    card.appendChild(buttons);
    var recorded = el('p', 'calc__hint', saved.pass === null ? '' : 'Recorded as ' + (saved.pass ? 'pass' : 'fail') + '.');
    recorded.setAttribute('role', 'status');
    var allDone = el('p', 'tr-auto', done === runs.length ? 'Every run is graded. Your results are below.' : '');
    card.appendChild(recorded);
    card.appendChild(allDone);
    runEl.appendChild(card);
    showAuto();
    if (focus) head.focus({ preventScroll: true });
  }

  /* Plain-language reading of the numbers, as text so the same lines go into the downloaded report. */
  function report() {
    var out = [];
    var scores = built.names.map(function (_, s) { return T.taskScores(tasks, built.repeats, s, results); });
    scores.forEach(function (sc, s) {
      var m = T.summarize(sc, S), lines = [];
      if (!m.n) {
        lines.push('No task has every run graded yet. A task counts once all its wordings and repeats are graded.');
      } else {
        if (m.n < m.total) lines.push('Partial: ' + m.n + ' of ' + m.total + ' tasks are fully graded.');
        lines.push('Average score: ' + pct(m.rate) + ' over ' + plural(m.n, 'task') + '. 95% range about ' + range(m.rateCI) + '.');
        if (m.n < 30) lines.push('Under 30 tasks, treat the range as rough.');
        lines.push('The range covers only which tasks happened to be drawn. It leaves out grading mistakes and tasks unlike real use, and hand-picked tasks are not a random draw.');
        if (built.repeats > 1) {
          lines.push('Passed every time: ' + m.every + ' of ' + m.n + ' tasks (' + pct(m.every / m.n) + ', range about ' + range(m.everyCI) + ').');
        }
        if (built.repeats > 1) lines.push('Same wording, different result across repeats: ' + plural(m.mixed, 'task') + '.');
        else lines.push('Each wording ran once, so this says nothing about consistency.');
        if (m.reworded) lines.push('Rewording: on ' + plural(m.reworded.n, 'task') + ' with rewordings, the original wording scored ' + pct(m.reworded.original) + ' and the rewordings ' + pct(m.reworded.other) + '. ' + plural(m.reworded.differ, 'task') + ' scored differently by wording. With few repeats, some of that is chance.');
        else lines.push('No rewordings, so this says nothing about how phrasing changes the result.');
        m.groups.forEach(function (g) { lines.push('Group "' + g.name + '": ' + pct(g.rate) + ' over ' + plural(g.n, 'task') + (g.n < 30 ? ', too few to rely on' : '') + '.'); });
      }
      out.push({ title: built.names[s], lines: lines });
    });
    if (built.names.length === 2) {
      var c = T.compare(scores[0], scores[1], S), a = built.names[0], b = built.names[1], l = [];
      if (!c.n) l.push('No task is fully graded for both yet.');
      else {
        l.push('On ' + plural(c.n, 'task') + ' finished by both, ' + a + ' alone passed ' + c.onlyA + ' and ' + b + ' alone passed ' + c.onlyB + '. A task passes here when more than half its runs passed.');
        var p = c.p < 0.001 ? 'p under 0.001' : 'p = ' + c.p.toFixed(3);
        if (!c.complete) l.push('No verdict yet: ' + c.n + ' of ' + c.total + ' tasks are finished for both. Finish them all. Stopping when it looks good makes luck read as a win.');
        else if (c.winner !== null) l.push((c.winner === 0 ? a : b) + ' passed more of these tasks, by more than chance would easily explain (exact McNemar ' + p + ').');
        else if (c.disagree) l.push('No winner. Counting tasks passed by majority favors one, the average score does not (exact McNemar ' + p + ').');
        else l.push('These results cannot tell the two apart (exact McNemar ' + p + '). That is not proof they are equal.');
        l.push('You knew which system wrote each answer, so your grading may lean.');
      }
      out.push({ title: a + ' against ' + b, lines: l });
    }
    return out;
  }

  function day(t) { return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); }

  /* What was run for one system, and the days it was graded. */
  function cardMeta(system) {
    var mine = runs.filter(function (r) { return r.system === system; });
    var times = mine.map(function (r) { return (results[T.key(r)] || {}).at; }).filter(Boolean);
    var graded = '';
    if (times.length) {
      var first = day(Math.min.apply(null, times)), last = day(Math.max.apply(null, times));
      graded = first === last ? first : first + ' to ' + last;
    }
    return { runs: mine.length, wordings: tasks.reduce(function (n, t) { return n + t.wordings.length; }, 0), graded: graded };
  }

  /* The card model: one card per finished system, plus the head-to-head lines. */
  function cardModel() {
    if (!built) return { cards: [], versus: [], waiting: true };
    var scores = built.names.map(function (_, s) { return T.taskScores(tasks, built.repeats, s, results); });
    var cards = scores.map(function (sc, s) { return T.cardFor(built.names[s], T.summarize(sc, S), built.repeats, s === 0 ? claimEl.value : '', cardMeta(s)); });
    if (cards.some(function (c) { return !c; })) return { cards: [], versus: [], waiting: true };
    var versus = built.names.length === 2 ? report()[2].lines : [];
    return { cards: cards, versus: versus, waiting: false };
  }

  /* Announced after a pause, and only when it changes. */
  var announceTimer = null;
  function announce(text) {
    clearTimeout(announceTimer);
    announceTimer = setTimeout(function () {
      var live = $('[data-card-status]');
      if (live.textContent !== text) live.textContent = text;
    }, 700);
  }

  function renderCard() {
    cardEl.textContent = '';
    var model = cardModel();
    $('[data-card-actions]').hidden = model.waiting;
    var bad = claimEl.value.trim() !== '' && T.parseClaim(claimEl.value) === null;
    claimEl.setAttribute('aria-invalid', String(bad));
    $('[data-claim-msg]').textContent = bad ? 'Enter a percentage from 0 to 100, such as 95, not 0.95.' : '';
    if (copyCardBtn.textContent !== 'Copy card as text') copyCardBtn.textContent = 'Copy card as text';
    announce(model.waiting ? '' : 'Your card is ready.' + (model.cards[0].claim ? ' ' + model.cards[0].claim.text : ''));
    if (model.waiting) {
      cardEl.appendChild(el('p', 'claim__empty', built ? 'Your card appears when every run is graded. ' + gradedCount() + ' of ' + runs.length + ' so far.' : 'Your card appears here after you build a test and grade every run.'));
      return;
    }
    var box = el('div', 'tr-result');
    model.cards.forEach(function (c) {
      box.appendChild(el('p', 'tr-result__name', c.name));
      box.appendChild(el('p', 'tr-result__headline', c.headline));
      c.lines.forEach(function (l) { box.appendChild(el('p', '', l)); });
      if (c.claim) {
        var claim = el('div', 'tr-result__claim');
        claim.appendChild(el('p', '', c.claim.line));
        claim.appendChild(el('p', 'tr-result__verdict', c.claim.text));
        claim.appendChild(el('p', 'tr-result__small', c.claim.note));
        box.appendChild(claim);
      }
      box.appendChild(el('p', 'tr-result__small', 'What this does not show: ' + c.limits));
    });
    if (model.versus.length) {
      var vs = el('div', 'tr-result__claim');
      model.versus.forEach(function (l) { vs.appendChild(el('p', '', l)); });
      box.appendChild(vs);
    }
    cardEl.appendChild(box);
  }

  /* Draws the same model to a canvas. Measures first, then paints at the height the text needs. */
  function drawCard(model) {
    var W = 1200, PAD = 80, MAX = W - 2 * PAD;
    var SERIF = 'Newsreader, Georgia, serif', SANS = '"Public Sans", Helvetica, Arial, sans-serif';
    var INK = '#1f1b16', SOFT = '#3d362e', MUTED = '#5f574c', ACCENT = '#9b2f1f';
    var items = [], y = 150;
    var canvas = document.createElement('canvas');
    var ctx = canvas.getContext('2d');
    var add = function (text, font, size, color, gap) {
      ctx.font = font;
      var line = '';
      var push = function () { y += size * 1.35; items.push({ text: line, font: font, color: color, y: y }); };
      y += gap;
      String(text).split(/\s+/).forEach(function (word) {
        /* Break a word that is wider than the card, such as a long name with no spaces. */
        while (ctx.measureText(word).width > MAX) {
          var cut = word.length - 1;
          while (cut > 1 && ctx.measureText(word.slice(0, cut)).width > MAX) cut--;
          if (line) { push(); line = ''; }
          line = word.slice(0, cut); push(); line = '';
          word = word.slice(cut);
        }
        var trial = line ? line + ' ' + word : word;
        if (line && ctx.measureText(trial).width > MAX) { push(); line = word; } else line = trial;
      });
      if (line) push();
    };
    var body = function (t, gap) { add(t, '400 28px ' + SANS, 28, SOFT, gap || 6); };
    var small = function (t) { add(t, '400 22px ' + SANS, 22, MUTED, 12); };
    model.cards.forEach(function (c, i) {
      add(c.name, '600 30px ' + SANS, 30, ACCENT, i ? 56 : 0);
      add(c.headline, '500 64px ' + SERIF, 64, INK, 8);
      c.lines.forEach(function (l, j) { body(l, j ? 6 : 18); });
      if (c.claim) { body(c.claim.line, 28); add(c.claim.text, '600 30px ' + SANS, 30, INK, 8); small(c.claim.note); }
      small('What this does not show: ' + c.limits);
    });
    model.versus.forEach(function (l, j) { body(l, j ? 6 : 48); });

    var H = Math.max(630, Math.ceil(y + 130));
    canvas.width = W; canvas.height = H;
    ctx.fillStyle = '#faf7f1'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = ACCENT; ctx.fillRect(0, 0, W, 16); ctx.fillRect(PAD, 60, 60, 60);
    ctx.fillStyle = '#faf7f1'; ctx.font = '400 44px ' + SERIF; ctx.textAlign = 'center'; ctx.fillText('\u00a7', PAD + 30, 105);
    ctx.textAlign = 'left'; ctx.fillStyle = INK; ctx.font = '400 30px ' + SERIF; ctx.fillText('AI Evaluation Field Guide', PAD + 82, 101);
    items.forEach(function (it) { ctx.font = it.font; ctx.fillStyle = it.color; ctx.fillText(it.text, PAD, it.y); });
    ctx.font = '400 22px ' + SANS; ctx.fillStyle = MUTED;
    ctx.fillText('Test yours: aievalfieldguide.com/test-runner', PAD, H - 48);
    return canvas;
  }

  function saveImage() {
    var model = cardModel();
    if (model.waiting) return;
    var paint = function () {
      drawCard(model).toBlob(function (blob) {
        if (!blob) { saveMsg.textContent = 'This browser could not make the image. Use Copy card as text.'; return; }
        download('test-card.png', 'image/png', blob);
      }, 'image/png');
    };
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(paint, paint);
    else paint();
  }

  function renderResults() {
    renderCard();
    resultsEl.textContent = '';
    if (!built || !gradedCount()) { resultsEl.appendChild(el('p', 'claim__empty', 'Grade some runs and the results appear here.')); return; }
    report().forEach(function (block) {
      var box = el('div', 'calc');
      box.appendChild(el('h3', '', block.title));
      var ul = el('ul', 'plain-list');
      block.lines.forEach(function (line) { ul.appendChild(el('li', '', line)); });
      box.appendChild(ul);
      resultsEl.appendChild(box);
    });
  }

  function download(name, type, text) {
    var a = el('a');
    a.href = URL.createObjectURL(new Blob([text], { type: type }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  /* A leading =, +, - or @ makes a spreadsheet run the cell as a formula, so prefix those. */
  function cell(v) {
    var s = String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  }

  function csv() {
    var rows = [['system', 'task', 'wording', 'repeat', 'group', 'prompt', 'expected', 'answer', 'result']];
    runs.forEach(function (r) {
      var t = tasks[r.task], v = results[T.key(r)] || {};
      rows.push([built.names[r.system], r.task + 1, r.wording + 1, r.rep + 1, t.group, t.wordings[r.wording], t.expect, v.answer || '', v.pass === true ? 'pass' : v.pass === false ? 'fail' : '']);
    });
    return rows.map(function (row) { return row.map(cell).join(','); }).join('\r\n');
  }

  function markdown() {
    var out = '# Test results\n\n' + plural(tasks.length, 'task') + ', ' + plural(built.repeats, 'repeat') + '. ' + gradedCount() + ' of ' + runs.length + ' runs graded.\n';
    report().forEach(function (b) { out += '\n## ' + b.title + '\n\n' + b.lines.map(function (l) { return '- ' + l; }).join('\n') + '\n'; });
    var claim = T.claimCheck(T.summarize(T.taskScores(tasks, built.repeats, 0, results), S), claimEl.value);
    if (claim) out += '\n## Against the claim\n\n- ' + [claim.line, claim.text, claim.note].join('\n- ') + '\n';
    return out + '\nThese results cover the tasks tested, on the day tested. Record the model or product version next to them.\n';
  }

  function need(fn) {
    return function () {
      if (!built) { saveMsg.textContent = 'Build a test first.'; return; }
      fn();
    };
  }

  $('[data-build]').addEventListener('click', build);
  var sets = { example: EXAMPLE };
  Object.keys(STARTERS).forEach(function (k) { sets[k] = STARTERS[k].join('\n'); });
  Array.prototype.forEach.call(page.querySelectorAll('[data-starter]'), function (btn) {
    btn.addEventListener('click', function () {
      var untouched = Object.keys(sets).some(function (k) { return sets[k] === tasksEl.value; });
      if (tasksEl.value.trim() && !untouched && !window.confirm('Replace your tasks with this set?')) return;
      tasksEl.value = sets[btn.getAttribute('data-starter')];
      save();
      describePlan();
    });
  });
  /* The note is announced to screen readers, so wait for a pause in typing. */
  var planTimer = null;
  [tasksEl, repeatsEl, nameAEl, nameBEl].forEach(function (e) {
    e.addEventListener('input', function () {
      save();
      clearTimeout(planTimer);
      planTimer = setTimeout(describePlan, 700);
    });
  });
  $('[data-card-image]').addEventListener('click', saveImage);
  copyCardBtn.addEventListener('click', function () {
    var model = cardModel();
    if (!model.waiting) copy(T.cardText(model.cards, model.versus) + '\n\nTest yours: https://aievalfieldguide.com/test-runner', copyCardBtn);
  });
  claimEl.addEventListener('input', function () { save(); renderCard(); });
  $('[data-report]').addEventListener('click', need(function () { download('test-results.md', 'text/markdown', markdown()); }));
  $('[data-csv]').addEventListener('click', need(function () { download('test-runs.csv', 'text/csv;charset=utf-8', '\ufeff' + csv()); }));
  $('[data-save-file]').addEventListener('click', need(function () { download('test-saved.json', 'application/json', JSON.stringify(snapshot())); }));
  $('#tr-load').addEventListener('change', function (ev) {
    var file = ev.target.files[0];
    ev.target.value = '';
    if (!file) return;
    if (Object.keys(results).length && !window.confirm('Loading a file replaces the answers on this page. Continue?')) return;
    var reader = new FileReader();
    reader.onload = function () {
      var ok = false;
      try { ok = restore(JSON.parse(reader.result)); } catch (e) { ok = false; }
      if (!ok) { saveMsg.textContent = 'That file is not a saved test from this page.'; return; }
      save(); describePlan(); renderRun(); renderResults();
    };
    reader.readAsText(file);
  });
  $('[data-clear]').addEventListener('click', function () {
    if (!window.confirm('Erase the tasks and answers saved in this browser?')) return;
    reset();
    try { window.localStorage.removeItem(STORE); } catch (e) { /* nothing stored */ }
    saveMsg.textContent = '';
    renderRun(); renderResults();
  });

  /* Another tab saved or erased: take its version, so this one cannot overwrite it with an older copy. */
  window.addEventListener('storage', function (ev) {
    if (ev.key !== STORE && ev.key !== null) return;
    var ok = false;
    try { ok = restore(JSON.parse(window.localStorage.getItem(STORE))); } catch (e) { ok = false; }
    if (!ok) reset();
    renderRun(); renderResults();
    saveMsg.textContent = 'Updated from another tab.';
  });

  try { restore(JSON.parse(window.localStorage.getItem(STORE))); } catch (e) { /* start empty */ }
  if (tasksEl.value.trim()) describePlan();
  renderRun();
  renderResults();
})();
