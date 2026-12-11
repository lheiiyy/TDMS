/* TDMS-STATUS-DASH, TDMS-STATUS-LIVE: pure derivation rules for the status dashboard (docs/design-status-dashboard.md).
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

  // The status words allowed in the Slice status table of docs/PROJECT-STATE.md.
  var STATUSES = ['Done', 'In progress', 'Next', 'Blocked'];
  var NOT_STARTED = 'Not started';

  function cells(line) {
    return line
      .split('|')
      .slice(1, -1)
      .map(function (c) {
        return c.trim();
      });
  }

  // Lines of the section whose heading matches, up to the next heading of any level; null if absent.
  function section(markdown, heading) {
    var lines = String(markdown || '').split(/\r?\n/);
    var start = -1;
    for (var i = 0; i < lines.length; i++) {
      if (heading.test(lines[i])) {
        start = i;
        break;
      }
    }
    if (start < 0) return null;
    var out = [];
    for (var j = start + 1; j < lines.length; j++) {
      if (/^#{1,6}\s/.test(lines[j])) break;
      out.push(lines[j]);
    }
    return out;
  }

  function plainText(value) {
    return String(value == null ? '' : value)
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\*\*|~~|`/g, '')
      .trim();
  }

  // Same rules as tools/roadmap-page/core.mjs (a parity test keeps them equal). Returns a Map of FS id
  // to { status, note }. Throws on a missing table, an unknown word, an unknown id or a duplicate row.
  function parseStatusTable(markdown, knownIds) {
    var lines = section(markdown, /^##\s+Slice status\s*$/);
    if (!lines) throw new Error('docs/PROJECT-STATE.md has no "## Slice status" table');
    var known = new Set(knownIds);
    var rows = new Map();
    var inTable = false;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (line.indexOf('|') !== 0) {
        if (inTable) break;
        continue;
      }
      inTable = true;
      var c = cells(line);
      var id = c[0];
      var status = c[1];
      var note = c[2] === undefined ? '' : c[2];
      if (id === 'ID' || /^-+$/.test(id)) continue;
      if (!/^FS-\d{2}$/.test(id) || !known.has(id)) {
        throw new Error('Slice status: "' + id + '" is not an FS id in docs/PLAN.md');
      }
      if (STATUSES.indexOf(status) === -1) {
        throw new Error(
          'Slice status: ' + id + ' has "' + status + '"; use one of ' + STATUSES.join(', '),
        );
      }
      if (rows.has(id)) throw new Error('Slice status: duplicate row for ' + id);
      rows.set(id, { status: status, note: note });
    }
    return rows;
  }

  // Rows of the PLAN section 12 milestone table: { id, after, what }.
  function parseMilestones(planMarkdown) {
    var lines = section(planMarkdown, /^##\s+12\.\s/) || [];
    return lines
      .filter(function (l) {
        return /^\|\s*(?:M\d+|REL-\d+)\s*\|/.test(l);
      })
      .map(function (l) {
        var c = cells(l);
        return { id: c[0], after: c[1], what: plainText(c[2]) };
      });
  }

  // reached: the "After" FS id is Done. REL-1 names a phase, not an FS id, so it is not tracked.
  function milestoneState(milestones, progress) {
    var byId = {};
    ((progress && progress.rows) || []).forEach(function (r) {
      byId[r.id] = r.status;
    });
    return (milestones || []).map(function (m) {
      var state = !/^FS-\d{2}$/.test(m.after)
        ? 'not tracked'
        : byId[m.after] === 'Done'
          ? 'reached'
          : 'pending';
      return { id: m.id, after: m.after, what: m.what, state: state };
    });
  }

  // Open Autopilot issues (not PRs), including small slices that have no FS row. Lowest number first.
  function loopWork(issues) {
    return (issues || [])
      .filter(function (i) {
        return i && !i.pull_request && /^Autopilot:\s*\S/i.test(String(i.title || ''));
      })
      .map(function (i) {
        return {
          number: i.number,
          name: String(i.title)
            .replace(/^Autopilot:\s*/i, '')
            .trim(),
          turn: turnOf(i),
          labels: labelNames(i),
        };
      })
      .sort(function (a, b) {
        return a.number - b.number;
      });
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

  // Overall and per-phase progress. The Slice status table (a Map from parseStatusTable) is the only
  // source of Done and Blocked; an open title that names an FS id lifts Not started or Next to In progress.
  function planProgress(rows, statusMap, openTitles) {
    var table = statusMap || new Map();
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
      blocked: 0,
      next: null,
      notStarted: 0,
      nextCount: 0,
      rows: [],
      phases: phases,
    };
    rows.forEach(function (r) {
      var entry = table.get(r.id);
      var status = entry ? entry.status : NOT_STARTED;
      if ((status === NOT_STARTED || status === 'Next') && mentions(r.id)) status = 'In progress';
      if (status === 'Done') res.done++;
      else if (status === 'In progress') res.inProgress++;
      else if (status === 'Blocked') res.blocked++;
      else if (status === 'Next') res.nextCount++;
      else res.notStarted++;
      if (status !== 'Done' && status !== 'Blocked' && !res.next) res.next = r;
      res.rows.push({
        id: r.id,
        feature: r.feature,
        status: status,
        note: plainText(entry ? entry.note : ''),
        phase: r.phase,
        blockedBy: r.blockedBy,
      });
      if (!(r.phase in phaseIndex)) {
        phaseIndex[r.phase] = phases.length;
        phases.push({ phase: r.phase, total: 0, done: 0 });
      }
      var p = phases[phaseIndex[r.phase]];
      p.total++;
      if (status === 'Done') p.done++;
    });
    return res;
  }

  var api = {
    parsePlan: parsePlan,
    parseStatusTable: parseStatusTable,
    parseMilestones: parseMilestones,
    milestoneState: milestoneState,
    loopWork: loopWork,
    STATUSES: STATUSES,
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
