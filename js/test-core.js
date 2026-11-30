/* Test runner logic: parse tasks, build the run list, check answers, summarize results.
   No DOM here, so build/test_runner.js can run it in node. */
(function () {
  'use strict';

  var Z = 1.959963984540054; // 95%
  var CHECK = /^(contains|equals|excludes)\s*:\s*(.*)$/i;

  /* One task per line: prompt | what a correct answer looks like | group. A line starting with ~ rewords the task above. */
  function parseTasks(text) {
    var tasks = [], errors = [];
    String(text || '').split(/\r?\n/).forEach(function (raw, i) {
      var line = raw.trim(), n = i + 1;
      if (!line) return;
      if (line.charAt(0) === '~') {
        var w = line.slice(1).trim();
        if (!tasks.length) errors.push('Line ' + n + ': a rewording needs a task above it.');
        else if (w) tasks[tasks.length - 1].wordings.push(w);
        return;
      }
      var parts = line.split('|').map(function (s) { return s.trim(); });
      if (parts.length > 3) { errors.push('Line ' + n + ': use at most two | characters.'); return; }
      if (!parts[0]) { errors.push('Line ' + n + ': the task is empty.'); return; }
      var expect = parts[1] || '', m = CHECK.exec(expect), check = null;
      if (m) {
        if (!m[2].trim()) { errors.push('Line ' + n + ': nothing after "' + m[1] + ':".'); return; }
        check = { type: m[1].toLowerCase(), value: m[2].trim() };
      }
      tasks.push({ wordings: [parts[0]], expect: expect, check: check, group: parts[2] || '' });
    });
    return { tasks: tasks, errors: errors };
  }

  function key(r) { return [r.system, r.task, r.wording, r.rep].join('.'); }

  /* Rounds alternate between systems, so a change in a tool over the session touches both. */
  function buildRuns(tasks, repeats, systemCount) {
    var runs = [], rep, s;
    for (rep = 0; rep < repeats; rep++) {
      for (s = 0; s < systemCount; s++) {
        tasks.forEach(function (t, ti) {
          t.wordings.forEach(function (_, wi) { runs.push({ system: s, task: ti, wording: wi, rep: rep }); });
        });
      }
    }
    return runs;
  }

  /* Ignore case, spacing, curly quotes and markdown emphasis. */
  function tidy(s) {
    return String(s).toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
  }

  /* Whole words and numbers only, so "no" is not found in "now", or "30" in "130". */
  function found(text, value) {
    var edge = /[\p{L}\p{N}]/u;
    var escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    var before = edge.test(value.charAt(0)) ? '(?<![\\p{L}\\p{N}])' : '';
    var after = edge.test(value.charAt(value.length - 1)) ? '(?![\\p{L}\\p{N}])' : '';
    return new RegExp(before + escaped + after, 'u').test(text);
  }

  /* true or false from the automatic check, or null when a person has to judge. */
  function autoCheck(check, answer) {
    if (!check || !tidy(answer)) return null;
    var a = tidy(answer), v = tidy(check.value);
    if (check.type === 'contains') return found(a, v);
    if (check.type === 'excludes') return !found(a, v);
    var strip = function (s) { return s.replace(/[.!]+$/, ''); };
    return strip(a) === strip(v);
  }

  function mean(list) { return list.reduce(function (a, b) { return a + b; }, 0) / list.length; }

  /* Only tasks with every run graded count, so a half-finished task cannot look reliable. */
  function taskScores(tasks, repeats, system, results) {
    return tasks.map(function (t, ti) {
      var total = 0, passed = 0, graded = 0, mixed = false;
      var wordings = t.wordings.map(function (_, wi) {
        var p = 0, g = 0;
        for (var rep = 0; rep < repeats; rep++) {
          total++;
          var r = results[key({ system: system, task: ti, wording: wi, rep: rep })];
          if (r && typeof r.pass === 'boolean') { g++; graded++; if (r.pass) { p++; passed++; } }
        }
        if (p > 0 && p < g) mixed = true;
        return g ? p / g : 0;
      });
      return { task: ti, group: t.group, complete: graded === total, share: graded ? passed / graded : 0, wordings: wordings, mixed: mixed };
    });
  }

  function summarize(scores, stats) {
    var done = scores.filter(function (s) { return s.complete; });
    var n = done.length;
    if (!n) return { n: 0, total: scores.length };
    var rate = mean(done.map(function (s) { return s.share; }));
    var every = done.filter(function (s) { return s.share === 1; }).length;
    var reworded = done.filter(function (s) { return s.wordings.length > 1; });
    var groups = {}, order = [];
    done.forEach(function (s) {
      var g = s.group || '';
      if (!Object.prototype.hasOwnProperty.call(groups, g)) { groups[g] = []; order.push(g); }
      groups[g].push(s.share);
    });
    return {
      n: n,
      total: scores.length,
      rate: rate,
      /* The interval uses the number of tasks, not runs: repeats of one task are not new evidence about other tasks. */
      rateCI: stats.wilson(rate, n, Z),
      every: every,
      everyCI: stats.wilson(every / n, n, Z),
      mixed: done.filter(function (s) { return s.mixed; }).length,
      reworded: reworded.length ? {
        n: reworded.length,
        original: mean(reworded.map(function (s) { return s.wordings[0]; })),
        other: mean(reworded.map(function (s) { return mean(s.wordings.slice(1)); })),
        differ: reworded.filter(function (s) { return s.wordings.some(function (w) { return w !== s.wordings[0]; }); }).length
      } : null,
      groups: order.length > 1 ? order.map(function (g) { return { name: g || 'No group', n: groups[g].length, rate: mean(groups[g]) }; }) : []
    };
  }

  /* Paired comparison on tasks both systems finished. A task counts as passed when more than half its runs passed. */
  function compare(a, b, stats) {
    var n = 0, onlyA = 0, onlyB = 0, sumA = 0, sumB = 0;
    a.forEach(function (s, i) {
      if (!s.complete || !b[i].complete) return;
      n++;
      sumA += s.share;
      sumB += b[i].share;
      var x = s.share > 0.5, y = b[i].share > 0.5;
      if (x && !y) onlyA++;
      if (y && !x) onlyB++;
    });
    var p = stats.mcnemarExactP(onlyA, onlyB);
    /* No verdict until every task is finished: testing after each grade finds "winners" by luck. */
    var complete = n === a.length;
    var winner = null, disagree = false;
    if (complete && p < 0.05) {
      winner = onlyA > onlyB ? 0 : 1;
      /* The majority cut can point the opposite way from the average score. Then nobody wins. */
      if (winner === 0 ? sumA <= sumB : sumB <= sumA) { winner = null; disagree = true; }
    }
    return { n: n, total: a.length, complete: complete, onlyA: onlyA, onlyB: onlyB, p: p, winner: winner, disagree: disagree };
  }

  function pct(x) { return Math.round(x * 100) + '%'; }
  function range(ci) { return pct(ci.low) + ' to ' + pct(ci.high); }
  function tasksWord(n) { return n + (n === 1 ? ' task' : ' tasks'); }

  var MIN_FOR_VERDICT = 10, EPS = 1e-9;

  /* A percentage from 0 to 100, or null. Values above 0 and up to 1 are refused: 0.95 almost always means 95. */
  function parseClaim(claim) {
    var text = String(claim === undefined || claim === null ? '' : claim).trim();
    if (!text) return null;
    var c = Number(text);
    return c === 0 || (c > 1 && c <= 100) ? c : null;
  }

  /* A claimed score set against the average score on your tasks. null until there is a claim and every task is graded. */
  function claimCheck(m, claim) {
    var c = parseClaim(claim);
    if (c === null || !m || !m.n || m.n < m.total) return null;
    var x = c / 100;
    var verdict = m.n < MIN_FOR_VERDICT ? 'too-few'
      : Math.abs(x - m.rate) < EPS ? 'inside'
      : x > m.rateCI.high + EPS ? 'below' : x < m.rateCI.low - EPS ? 'above' : 'inside';
    var words = {
      'too-few': 'Under ' + MIN_FOR_VERDICT + ' tasks is too few to compare with a claim.',
      below: 'The claim is above the range for your tasks. That does not show the claim is wrong: your tasks may be harder or graded differently.',
      above: 'The claim is below the range for your tasks. That does not show the claim is wrong: your tasks may be easier or graded differently.',
      inside: 'This test cannot tell your result from the claim. That does not confirm the claim.'
    };
    return {
      verdict: verdict,
      claimed: c,
      line: 'Claimed ' + c + '%. Your average score was ' + pct(m.rate) + ', range ' + range(m.rateCI) + '.',
      text: words[verdict],
      note: 'Their number was measured on other tasks, possibly scored another way.'
    };
  }

  /* What one system's card says. null until every task is graded, so a card never shows a partial run.
     meta: { runs, wordings, graded } describe what was run and when it was graded. */
  function cardFor(name, m, repeats, claim, meta) {
    if (!m.n || m.n < m.total) return null;
    var again = repeats > 1;
    var lines = [];
    var headline = (again ? 'Passed every time on ' : 'Passed ') + m.every + ' of ' + tasksWord(m.n);
    var tested = tasksWord(m.n) + ', ' + meta.wordings + (meta.wordings === 1 ? ' wording' : ' wordings') + ', ' +
      (again ? 'each run ' + repeats + ' times' : 'each run once') + ' (' + meta.runs + ' runs).' + (meta.graded ? ' Graded ' + meta.graded + '.' : '');
    lines.push(tested);
    if (!again && m.reworded) lines.push('A task counts only if every wording of it passed.');
    lines.push('95% range for that share: ' + range(m.everyCI) + '.');
    if (again) lines.push('Average score across all runs: ' + pct(m.rate) + '.');
    var low = m.groups.filter(function (g) { return g.rate < m.rate - EPS; });
    if (low.length) {
      var min = Math.min.apply(null, low.map(function (g) { return g.rate; }));
      low.filter(function (g) { return g.rate - min < EPS; }).forEach(function (g) {
        lines.push('Lowest group: ' + g.name + ', average score ' + pct(g.rate) + ' over ' + tasksWord(g.n) + (g.n < 10 ? ', too few to rely on' : '') + '.');
      });
    }
    var limits = 'The tasks were chosen by the tester, not randomly sampled, and graded by hand. The range leaves out grading mistakes and tasks unlike these, and says nothing about the tool after an update.';
    if (m.n < 30) limits += ' Under 30 tasks, treat the range as rough.';
    return { name: name, headline: headline, lines: lines, claim: claimCheck(m, claim), limits: limits };
  }

  function cardText(cards, versus) {
    var out = [];
    cards.forEach(function (c) {
      out.push(c.name, c.headline);
      c.lines.forEach(function (l) { out.push(l); });
      if (c.claim) out.push(c.claim.line, c.claim.text, c.claim.note);
      out.push('What this does not show: ' + c.limits, '');
    });
    (versus || []).forEach(function (l) { out.push(l); });
    return out.join('\n').trim();
  }

  var api = { parseClaim: parseClaim, claimCheck: claimCheck, cardFor: cardFor, cardText: cardText, parseTasks: parseTasks, buildRuns: buildRuns, key: key, autoCheck: autoCheck, taskScores: taskScores, summarize: summarize, compare: compare, Z: Z };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.LAITest = api;
})();
