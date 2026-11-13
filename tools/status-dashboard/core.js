/* TDMS-STATUS-DASH: pure derivation rules for the status dashboard (docs/design-status-dashboard.md).
 * No I/O and no clock: the caller passes the current time as a number. Classic script: it sets
 * globalThis.StatusCore in a browser and exports with CommonJS under Node. */
(function (root) {
  'use strict';

  var STALE_MINUTES = 90;
  var MINUTE_MS = 60000;

  function labelNames(issue) {
    return ((issue && issue.labels) || []).map(function (l) {
      return typeof l === 'string' ? l : l && l.name;
    });
  }

  // Rows of the FS tables in PLAN.md: id, feature, blockedBy, size (any token), phase heading.
  function parsePlan(markdown) {
    var rows = [];
    var phase = '';
    String(markdown || '')
      .split(/\r?\n/)
      .forEach(function (line) {
        var h = /^###\s+(.+?)\s*$/.exec(line);
        if (h) {
          phase = h[1];
          return;
        }
        var m = /^\|\s*(FS-\d{2})\s*\|/.exec(line);
        if (!m || m[1] === 'FS-00') return;
        var cells = line.split('|').map(function (c) {
          return c.trim();
        });
        // cells: ['', id, feature, acceptance, blocked by, size, workflow, '']
        if (cells.length < 7) return;
        rows.push({
          id: cells[1],
          feature: cells[2],
          blockedBy: cells[4],
          size: cells[5],
          phase: phase,
        });
      });
    return rows;
  }

  // FS ids with a merged PR to main whose title is "<type>: FS-nn ..." (id right after the type prefix).
  function fsDone(prs) {
    var out = new Set();
    (prs || []).forEach(function (pr) {
      if (!pr || !pr.merged_at || !pr.base || pr.base.ref !== 'main') return;
      var m = /^[a-z]+(?:\([^)]*\))?!?:\s*(FS-\d{2})(?!\w|\.\.)/i.exec(String(pr.title || ''));
      if (m && m[1].toUpperCase() !== 'FS-00') out.add(m[1].toUpperCase());
    });
    return out;
  }

  // Who acts next, from the labels of the github-loop skill: Lead, Owner, Code or none.
  function turnOf(issue) {
    var l = labelNames(issue);
    var has = function (n) {
      return l.indexOf(n) !== -1;
    };
    if (has('done')) return 'none';
    if (has('needs-leo') || has('awaiting-approval')) return 'Owner';
    if (has('code-working') || has('reviewed')) return 'Code';
    if (has('to-code') || has('to-review')) return 'Lead';
    return 'none';
  }

  // First line of a loop comment: <!-- loop:v1 from=.. type=.. pr=N head=SHA verdict=.. -->
  function parseLoopHeader(body) {
    var first = String(body || '').split(/\r?\n/, 1)[0];
    var m = /^<!--\s*loop:v1\s+(.*?)\s*-->/.exec(first);
    if (!m) return null;
    var kv = {};
    m[1].split(/\s+/).forEach(function (t) {
      var i = t.indexOf('=');
      if (i > 0) kv[t.slice(0, i)] = t.slice(i + 1);
    });
    return {
      from: kv.from || null,
      type: kv.type || null,
      pr: kv.pr && /^\d+$/.test(kv.pr) ? Number(kv.pr) : null,
      head: kv.head || null,
      verdict: kv.verdict || null,
    };
  }

  // Risk line of the latest Lead plan comment. No plan or no Risk line: high (the owner taps Merge).
  function riskOf(comments) {
    var list = comments || [];
    for (var i = list.length - 1; i >= 0; i--) {
      var h = parseLoopHeader(list[i] && list[i].body);
      if (h && h.from === 'lead' && h.type === 'plan') {
        var m = /^Risk:\s*(low|normal|high)\b/im.exec(String(list[i].body));
        return m ? m[1].toLowerCase() : 'high';
      }
    }
    return 'high';
  }

  // A code-working claim older than 90 minutes. codeWorkingSince is a millisecond timestamp.
  function stale(issue, now) {
    if (labelNames(issue).indexOf('code-working') === -1) return false;
    var since = issue.codeWorkingSince;
    if (typeof since !== 'number') return false;
    return now - since > STALE_MINUTES * MINUTE_MS;
  }

  function latestResultPr(comments) {
    var list = comments || [];
    for (var i = list.length - 1; i >= 0; i--) {
      var h = parseLoopHeader(list[i] && list[i].body);
      if (h && h.from === 'code' && h.type === 'result' && h.pr) return h.pr;
    }
    return null;
  }

  function questionLine(comments) {
    var list = comments || [];
    for (var i = list.length - 1; i >= 0; i--) {
      var h = parseLoopHeader(list[i] && list[i].body);
      if (h && h.type === 'question') {
        var lines = String(list[i].body).split(/\r?\n/).slice(1);
        for (var j = 0; j < lines.length; j++) if (lines[j].trim()) return lines[j].trim();
      }
    }
    return '';
  }

  // Ordered actions for the owner (spec section 6). Each item: { rule, text, link: { type, number } | null }.
  // A real decision is a Blocked by text that names something other than FS ids.
  function isDecision(blockedBy) {
    var t = String(blockedBy || '').trim();
    if (!t || /^none\b/i.test(t)) return false;
    return (
      t
        .replace(/\bFS-\d+[a-z]?\b/gi, '')
        .replace(/\band\b/gi, '')
        .replace(/[\s,;&+/()]+/g, '').length > 0
    );
  }

  // Blocked by lists only FS ids (and no decision): the row just waits for them.
  function waitsFor(blockedBy) {
    var t = String(blockedBy || '').trim();
    if (!t || /^none\b/i.test(t) || isDecision(t)) return null;
    return t.match(/\bFS-\d+[a-z]?\b/gi).join(', ');
  }

  function needsYou(state) {
    var issues = (state.issues || []).filter(function (i) {
      return !i.pull_request;
    });
    var prs = state.prs || [];
    var comments = state.comments || {};
    var openPr = {};
    prs.forEach(function (p) {
      openPr[p.number] = true;
    });
    var byNumber = function (a, b) {
      return a.number - b.number;
    };
    var out = [];
    var linked = {};
    var handled = {};

    issues.forEach(function (i) {
      var pr = latestResultPr(comments[i.number]);
      if (pr) linked[pr] = true;
    });

    var withLabel = function (n) {
      return issues
        .filter(function (i) {
          return labelNames(i).indexOf(n) !== -1;
        })
        .sort(byNumber);
    };

    withLabel('awaiting-approval').forEach(function (i) {
      out.push({
        rule: 1,
        text: 'Reply `APPROVED` or `REVISE:` on #' + i.number,
        link: { type: 'issue', number: i.number },
      });
    });

    var rule2 = [];
    var rule3 = [];
    withLabel('reviewed').forEach(function (i) {
      if (labelNames(i).indexOf('needs-leo') === -1) return;
      var pr = latestResultPr(comments[i.number]);
      if (!pr || !openPr[pr]) return;
      handled[i.number] = true;
      if (riskOf(comments[i.number]) === 'high') {
        rule2.push({
          rule: 2,
          text:
            'Tap Merge on PR #' +
            pr +
            ' (merge commit), then reply `CONTINUE: merged` on #' +
            i.number,
          link: { type: 'pr', number: pr },
        });
      } else {
        rule3.push({
          rule: 3,
          text: 'Comment `OK i-merge #' + pr + '`',
          link: { type: 'pr', number: pr },
        });
      }
    });
    out = out.concat(rule2, rule3);

    withLabel('needs-leo').forEach(function (i) {
      if (handled[i.number]) return;
      var q = questionLine(comments[i.number]);
      out.push({
        rule: 4,
        text: 'Answer #' + i.number + ' with `CONTINUE:` or `REVISE:`' + (q ? ': ' + q : ''),
        link: { type: 'issue', number: i.number },
      });
    });

    prs
      .slice()
      .sort(byNumber)
      .forEach(function (p) {
        if (!linked[p.number])
          out.push({
            rule: 5,
            text: 'Review PR #' + p.number,
            link: { type: 'pr', number: p.number },
          });
      });

    issues
      .filter(function (i) {
        return stale(i, state.now);
      })
      .sort(byNumber)
      .forEach(function (i) {
        var mins = Math.floor((state.now - i.codeWorkingSince) / MINUTE_MS);
        out.push({
          rule: 6,
          text: 'No reply for ' + mins + ' minutes on #' + i.number + '; fire the Code task',
          link: { type: 'issue', number: i.number },
        });
      });

    var done = new Set(state.done || []);
    (state.plan || [])
      .filter(function (r) {
        return !done.has(r.id) && isDecision(r.blockedBy);
      })
      .slice(0, 3)
      .forEach(function (r) {
        out.push({
          rule: 7,
          text: 'Decision needed: ' + r.blockedBy + ' (' + r.id + ')',
          link: null,
        });
      });
    return out;
  }

  // Overall and per-phase progress; a row is in progress when an open title names its id.
  function planProgress(rows, doneIds, openTitles) {
    var done = new Set(doneIds || []);
    var titles = openTitles || [];
    var mentions = function (id) {
      var re = new RegExp('\\b' + id + '(?!\\w|\\.\\.)');
      return titles.some(function (t) {
        return re.test(String(t));
      });
    };
    var phases = [];
    var phaseIndex = {};
    var res = {
      total: rows.length,
      done: 0,
      inProgress: 0,
      notStarted: 0,
      next: null,
      rows: [],
      phases: phases,
    };
    rows.forEach(function (r) {
      var status = done.has(r.id) ? 'done' : mentions(r.id) ? 'in progress' : 'not started';
      if (status === 'done') res.done++;
      else if (status === 'in progress') res.inProgress++;
      else res.notStarted++;
      if (status !== 'done' && !res.next) res.next = r;
      res.rows.push({
        id: r.id,
        feature: r.feature,
        status: status,
        phase: r.phase,
        blockedBy: r.blockedBy,
      });
      if (!(r.phase in phaseIndex)) {
        phaseIndex[r.phase] = phases.length;
        phases.push({ phase: r.phase, total: 0, done: 0 });
      }
      var p = phases[phaseIndex[r.phase]];
      p.total++;
      if (status === 'done') p.done++;
    });
    return res;
  }

  var api = {
    parsePlan: parsePlan,
    fsDone: fsDone,
    turnOf: turnOf,
    isDecision: isDecision,
    waitsFor: waitsFor,
    needsYou: needsYou,
    parseLoopHeader: parseLoopHeader,
    riskOf: riskOf,
    stale: stale,
    planProgress: planProgress,
  };
  root.StatusCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
