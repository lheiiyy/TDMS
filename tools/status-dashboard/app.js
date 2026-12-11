/* TDMS-STATUS-DASH, TDMS-STATUS-LIVE: the only file with fetch, the clock and localStorage. Read-only GitHub REST calls.
 * Everything that comes from GitHub is untrusted and is written with textContent only. */
(function () {
  'use strict';
  var core = globalThis.StatusCore;
  var API = 'https://api.github.com';
  var REFRESH_MS = 60000;
  var KEY_REPO = 'status.repo';
  var KEY_TOKEN = 'status.token';
  var REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

  var mem = {};
  function store(op, key, val) {
    try {
      if (op === 'get') return localStorage.getItem(key);
      if (op === 'set') localStorage.setItem(key, val);
      else localStorage.removeItem(key);
    } catch {
      if (op === 'get') return mem[key] || null;
      if (op === 'set') mem[key] = val;
      else delete mem[key];
    }
    return null;
  }

  var etags = {};
  // Last good result per panel key: { res, at, extra }. Kept per panel (spec section 9).
  var lastGood = {};
  var PANEL_KEYS = ['issues', 'prs', 'commits', 'plan', 'state', 'runs'];
  var lastOkAt = null;
  var timer = null;
  var busy = false;

  function $(id) {
    return document.getElementById(id);
  }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }
  function clear(n) {
    while (n.firstChild) n.removeChild(n.firstChild);
  }
  function hhmm(ms) {
    var d = new Date(ms);
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  function link(cfg, type, number, text) {
    var a = el('a', null, text);
    a.setAttribute(
      'href',
      'https://github.com/' +
        cfg.repo +
        '/' +
        (type === 'pr' ? 'pull' : 'issues') +
        '/' +
        Number(number),
    );
    a.setAttribute('rel', 'noopener noreferrer');
    a.setAttribute('target', '_blank');
    return a;
  }

  // One GET with ETag. Returns { ok, data } or { ok:false, kind: auth|rate|perm|net, status, reset }.
  async function get(cfg, path) {
    var headers = { Authorization: 'Bearer ' + cfg.token, Accept: 'application/vnd.github+json' };
    var cached = etags[path];
    if (cached) headers['If-None-Match'] = cached.etag;
    var res;
    try {
      res = await fetch(API + path, { headers: headers });
    } catch {
      return { ok: false, kind: 'net' };
    }
    if (res.status === 304 && cached) return { ok: true, data: cached.data };
    if (res.status === 401) return { ok: false, kind: 'auth', status: 401 };
    if (res.status === 403 || res.status === 429) {
      var remaining = res.headers.get('x-ratelimit-remaining');
      if (remaining === '0' || res.status === 429)
        return {
          ok: false,
          kind: 'rate',
          status: res.status,
          reset: Number(res.headers.get('x-ratelimit-reset')) * 1000,
        };
      return { ok: false, kind: 'perm', status: 403 };
    }
    if (!res.ok) return { ok: false, kind: 'net', status: res.status };
    var data = await res.json();
    var etag = res.headers.get('etag');
    if (etag) etags[path] = { etag: etag, data: data };
    return { ok: true, data: data };
  }

  function decodePlan(content) {
    var bin = atob(String(content).replace(/\s/g, ''));
    var bytes = Uint8Array.from(bin, function (c) {
      return c.charCodeAt(0);
    });
    return new TextDecoder().decode(bytes);
  }

  function checksOf(runs) {
    var list = (runs && runs.check_runs) || [];
    if (!list.length) return 'no checks';
    if (
      list.some(function (r) {
        return r.status !== 'completed';
      })
    )
      return 'pending';
    if (
      list.every(function (r) {
        return (
          r.conclusion === 'success' || r.conclusion === 'skipped' || r.conclusion === 'neutral'
        );
      })
    )
      return 'passing';
    return 'failing';
  }

  async function load(cfg) {
    var base = '/repos/' + cfg.repo;
    var out = { panels: {} };
    var issues = await get(cfg, base + '/issues?state=open&per_page=100');
    var prs = await get(cfg, base + '/pulls?state=open&per_page=100');
    out.panels.issues = issues;
    out.panels.prs = prs;
    var loopIssues = issues.ok
      ? issues.data.filter(function (i) {
          return !i.pull_request;
        })
      : [];
    out.issues = issues.ok ? issues.data : [];
    out.prs = prs.ok ? prs.data : [];
    out.comments = {};
    out.since = {};
    out.checks = {};
    await Promise.all(
      loopIssues.map(async function (i) {
        var c = await get(cfg, base + '/issues/' + Number(i.number) + '/comments?per_page=100');
        if (c.ok) out.comments[i.number] = c.data;
        var names = i.labels.map(function (l) {
          return l.name;
        });
        if (names.indexOf('code-working') !== -1) {
          var ev = await get(cfg, base + '/issues/' + Number(i.number) + '/events?per_page=100');
          if (ev.ok) {
            var times = ev.data.filter(function (e) {
              return e.event === 'labeled' && e.label && e.label.name === 'code-working';
            });
            if (times.length) out.since[i.number] = Date.parse(times[times.length - 1].created_at);
          }
        }
      }),
    );
    await Promise.all(
      out.prs.map(async function (p) {
        var c = await get(cfg, base + '/commits/' + encodeURIComponent(p.head.sha) + '/check-runs');
        out.checks[p.number] = c.ok
          ? checksOf(c.data)
          : c.kind === 'perm'
            ? 'no permission'
            : 'unknown';
      }),
    );
    out.panels.commits = await get(cfg, base + '/commits?sha=main&per_page=5');
    out.panels.plan = await get(cfg, base + '/contents/docs/PLAN.md');
    out.panels.state = await get(cfg, base + '/contents/docs/PROJECT-STATE.md');
    out.panels.runs = await get(cfg, base + '/actions/runs?per_page=5');
    out.extra = {
      issues: { comments: out.comments, since: out.since },
      prs: { checks: out.checks },
    };
    return out;
  }

  // Replaces a failed panel (offline, server error, rate limit) with its last good result, marked stale.
  // Auth and permission failures are not hidden behind old data.
  function applyLastGood(data, now) {
    PANEL_KEYS.forEach(function (k) {
      var r = data.panels[k];
      if (r.ok) {
        lastGood[k] = { res: r, at: now, extra: data.extra[k] };
        return;
      }
      if (r.kind === 'auth' || r.kind === 'perm' || !lastGood[k]) return;
      var g = lastGood[k];
      data.panels[k] = { ok: true, data: g.res.data, stale: g.at, error: r };
      if (g.extra)
        Object.keys(g.extra).forEach(function (x) {
          data[x] = g.extra[x];
        });
    });
  }

  function staleNote(r) {
    if (!r || !r.stale) return null;
    var why = r.error && r.error.kind === 'rate' ? panelError(r.error) + '. ' : '';
    return el('p', 'note warn', why + 'Stale since ' + hhmm(r.stale));
  }
  function addStale(body, r) {
    var n = staleNote(r);
    if (n) body.appendChild(n);
  }

  function rateOf(panels) {
    var hit = null;
    Object.keys(panels).forEach(function (k) {
      var r = panels[k].ok ? panels[k].error : panels[k];
      if (r && r.kind === 'rate') hit = r;
    });
    return hit;
  }

  function panelError(r) {
    if (r.kind === 'perm') return 'No permission for this panel';
    if (r.kind === 'rate')
      return 'Rate limit reached' + (r.reset ? '; resets at ' + hhmm(r.reset) : '');
    if (r.kind === 'auth') return 'Token rejected or expired';
    return 'Could not load';
  }

  function renderNeeds(cfg, data, now) {
    var body = $('needs').querySelector('.body');
    clear(body);
    if (!data.panels.issues.ok || !data.panels.prs.ok) {
      body.appendChild(
        el('div', 'msg', panelError(!data.panels.issues.ok ? data.panels.issues : data.panels.prs)),
      );
      return;
    }
    addStale(body, data.panels.issues.stale ? data.panels.issues : data.panels.prs);
    var planRows = data.planRows || [];
    var items = core.needsYou({
      now: now,
      issues: data.issues.map(function (i) {
        return Object.assign({}, i, { codeWorkingSince: data.since[i.number] });
      }),
      prs: data.prs,
      comments: data.comments,
      plan: planRows,
      done: data.done || [],
    });
    if (!items.length) {
      body.appendChild(el('p', 'ok', 'Nothing needs you now.'));
      return;
    }
    var ul = el('ul');
    items.forEach(function (it) {
      var li = el('li', 'item');
      li.appendChild(el('span', 'pill', 'Rule ' + it.rule));
      if (it.link) li.appendChild(link(cfg, it.link.type, it.link.number, it.text));
      else li.appendChild(el('span', null, it.text));
      ul.appendChild(li);
    });
    body.appendChild(ul);
  }

  var TURN_ORDER = ['Owner', 'Lead', 'Code', 'none'];
  function renderLoop(cfg, data, now) {
    var body = $('loop').querySelector('.body');
    clear(body);
    if (!data.panels.issues.ok) {
      body.appendChild(el('div', 'msg', panelError(data.panels.issues)));
      return;
    }
    addStale(body, data.panels.issues);
    body.appendChild(el('h3', null, 'Current loop work'));
    var work = core.loopWork(data.issues);
    if (!work.length) body.appendChild(el('p', 'note', 'No open Autopilot issues.'));
    else {
      var wl = el('ul');
      work.forEach(function (w) {
        var li = el('li', 'item');
        li.appendChild(link(cfg, 'issue', w.number, '#' + Number(w.number) + ' ' + w.name));
        li.appendChild(el('div', 'note', 'Turn: ' + w.turn + '. ' + w.labels.join(', ')));
        wl.appendChild(li);
      });
      body.appendChild(wl);
    }
    var groups = {};
    data.issues
      .filter(function (i) {
        return !i.pull_request;
      })
      .forEach(function (i) {
        var t = core.turnOf(i);
        (groups[t] = groups[t] || []).push(i);
      });
    var any = false;
    TURN_ORDER.forEach(function (t) {
      if (!groups[t]) return;
      any = true;
      body.appendChild(el('h3', null, 'Turn: ' + t));
      var ul = el('ul');
      groups[t].forEach(function (i) {
        var li = el('li', 'item');
        var isStale = core.stale(
          Object.assign({}, i, { codeWorkingSince: data.since[i.number] }),
          now,
        );
        li.appendChild(link(cfg, 'issue', i.number, '#' + Number(i.number) + ' ' + i.title));
        li.appendChild(
          el(
            'div',
            'note',
            i.labels
              .map(function (l) {
                return l.name;
              })
              .join(', ') + (isStale ? '. STALE: no reply for over 90 minutes' : ''),
          ),
        );
        ul.appendChild(li);
      });
      body.appendChild(ul);
    });
    if (!any) body.appendChild(el('p', 'note', 'No open loop issues.'));
    body.appendChild(el('h3', null, 'Open pull requests'));
    if (!data.panels.prs.ok) body.appendChild(el('div', 'msg', panelError(data.panels.prs)));
    else if (!data.prs.length) {
      addStale(body, data.panels.prs);
      body.appendChild(el('p', 'note', 'None.'));
    } else {
      addStale(body, data.panels.prs);
      var pl = el('ul');
      data.prs.forEach(function (p) {
        var li = el('li', 'item');
        li.appendChild(link(cfg, 'pr', p.number, 'PR #' + Number(p.number) + ' ' + p.title));
        var chk = data.checks[p.number] || 'unknown';
        var cls = chk === 'passing' ? 'ok' : chk === 'failing' ? 'bad' : 'warn';
        var d = el('div', 'note');
        d.appendChild(el('span', cls, 'Checks: ' + chk));
        d.appendChild(
          el(
            'span',
            null,
            '. Mergeable: ' +
              (p.mergeable === true ? 'yes' : p.mergeable === false ? 'no' : 'unknown') +
              (p.draft ? '. Draft' : ''),
          ),
        );
        li.appendChild(d);
        pl.appendChild(li);
      });
      body.appendChild(pl);
    }
    body.appendChild(el('h3', null, 'Last Loop fire run'));
    if (!data.panels.runs.ok) body.appendChild(el('div', 'msg', panelError(data.panels.runs)));
    else {
      addStale(body, data.panels.runs);
      var runs = (data.panels.runs.data.workflow_runs || []).filter(function (r) {
        return /loop fire/i.test(r.name || '');
      });
      body.appendChild(
        el(
          'p',
          'note',
          runs.length
            ? (runs[0].conclusion || runs[0].status) + ' at ' + hhmm(Date.parse(runs[0].created_at))
            : 'No recent run.',
        ),
      );
    }
    body.appendChild(el('h3', null, 'Last five merges on main'));
    if (!data.panels.commits.ok)
      body.appendChild(el('div', 'msg', panelError(data.panels.commits)));
    else {
      addStale(body, data.panels.commits);
      var cl = el('ul');
      data.panels.commits.data.forEach(function (c) {
        var li = el(
          'li',
          null,
          String(c.sha).slice(0, 7) + ' ' + String(c.commit.message).split('\n')[0],
        );
        cl.appendChild(li);
      });
      body.appendChild(cl);
    }
  }

  function bar(done, total) {
    var b = el('div', 'bar');
    b.setAttribute('role', 'progressbar');
    b.setAttribute('aria-valuemin', '0');
    b.setAttribute('aria-valuemax', String(total));
    b.setAttribute('aria-valuenow', String(done));
    var s = el('span');
    s.style.width = (total ? Math.round((done * 100) / total) : 0) + '%';
    b.appendChild(s);
    return b;
  }

  var STATUS_CLASS = {
    Done: 'ok',
    'In progress': 'warn',
    Next: 'warn',
    Blocked: 'bad',
    'Not started': 'note',
  };

  function renderPlan(data) {
    var body = $('plan').querySelector('.body');
    clear(body);
    if (!data.panels.plan.ok) {
      body.appendChild(el('div', 'msg', panelError(data.panels.plan)));
      return;
    }
    if (!data.panels.state.ok) {
      body.appendChild(el('div', 'msg', 'Slice status: ' + panelError(data.panels.state)));
      return;
    }
    addStale(body, data.panels.plan);
    addStale(body, data.panels.state);
    if (data.planError) {
      body.appendChild(el('div', 'msg bad', data.planError));
      return;
    }
    var prog = data.progress;
    body.appendChild(
      el(
        'p',
        null,
        prog.done +
          ' of ' +
          prog.total +
          ' done, ' +
          prog.inProgress +
          ' in progress, ' +
          prog.blocked +
          ' blocked, ' +
          (prog.nextCount ? prog.nextCount + ' next, ' : '') +
          prog.notStarted +
          ' not started',
      ),
    );
    body.appendChild(bar(prog.done, prog.total));
    if (data.milestones.length) {
      body.appendChild(el('h3', null, 'Milestones'));
      var ml = el('ul');
      data.milestones.forEach(function (m) {
        var tag =
          m.state === 'reached' ? 'reached' : m.state === 'pending' ? 'not yet' : 'not tracked';
        ml.appendChild(
          el(
            'li',
            m.state === 'reached' ? 'ok' : null,
            m.id + ' (after ' + m.after + '): ' + tag + '. ' + m.what,
          ),
        );
      });
      body.appendChild(ml);
    }
    if (prog.next)
      body.appendChild(el('p', null, 'Next: ' + prog.next.id + ' ' + prog.next.feature));
    prog.phases.forEach(function (p) {
      var d = el('details');
      d.appendChild(el('summary', null, p.phase + ': ' + p.done + ' of ' + p.total));
      d.appendChild(bar(p.done, p.total));
      var ul = el('ul');
      prog.rows
        .filter(function (r) {
          return r.phase === p.phase;
        })
        .forEach(function (r) {
          var li = el('li');
          li.appendChild(el('span', STATUS_CLASS[r.status] || 'note', r.status));
          li.appendChild(el('span', null, ' ' + r.id + ' ' + r.feature));
          if (r.note) li.appendChild(el('div', 'note', r.note));
          ul.appendChild(li);
        });
      d.appendChild(ul);
      body.appendChild(d);
    });
  }

  function showSetup(message) {
    $('setup').classList.remove('hidden');
    $('grid').classList.add('hidden');
    $('forget').classList.add('hidden');
    $('setup-msg').textContent =
      message || 'Enter the repository and a read-only token. Both stay in this browser only.';
    $('repo').value = store('get', KEY_REPO) || '';
  }

  async function refresh() {
    if (busy) return;
    var cfg = { repo: store('get', KEY_REPO), token: store('get', KEY_TOKEN) };
    if (!cfg.repo || !cfg.token || !REPO_RE.test(cfg.repo)) {
      showSetup();
      return;
    }
    busy = true;
    try {
      var data = await load(cfg);
      var panels = Object.keys(data.panels).map(function (k) {
        return data.panels[k];
      });
      if (
        panels.some(function (p) {
          return !p.ok && p.kind === 'auth';
        })
      ) {
        showSetup('Token rejected or expired');
        return;
      }
      var failedAll = panels.every(function (p) {
        return !p.ok;
      });
      var now = Date.now();
      if (!failedAll) lastOkAt = now;
      applyLastGood(data, now);
      data.issues = data.panels.issues.ok ? data.panels.issues.data : [];
      data.prs = data.panels.prs.ok ? data.panels.prs.data : [];
      $('setup').classList.add('hidden');
      $('grid').classList.remove('hidden');
      $('forget').classList.remove('hidden');
      data.planRows = [];
      data.planError = null;
      data.done = [];
      data.milestones = [];
      if (data.panels.plan.ok && data.panels.state.ok) {
        try {
          var planMd = decodePlan(data.panels.plan.data.content);
          data.planRows = core.parsePlan(planMd);
          if (!data.planRows.length)
            throw new Error('The plan file has changed shape: no FS rows were found.');
          var table = core.parseStatusTable(
            decodePlan(data.panels.state.data.content),
            data.planRows.map(function (r) {
              return r.id;
            }),
          );
          var openTitles = data.issues.concat(data.prs).map(function (x) {
            return x.title;
          });
          data.progress = core.planProgress(data.planRows, table, openTitles);
          data.milestones = core.milestoneState(core.parseMilestones(planMd), data.progress);
          data.done = data.progress.rows
            .filter(function (r) {
              return r.status === 'Done';
            })
            .map(function (r) {
              return r.id;
            });
        } catch (e) {
          data.planError = String((e && e.message) || e);
        }
      }
      renderNeeds(cfg, data, now);
      renderLoop(cfg, data, now);
      renderPlan(data);
      var head =
        data.panels.commits.ok && data.panels.commits.data[0]
          ? String(data.panels.commits.data[0].sha).slice(0, 7)
          : 'unknown';
      var rate = rateOf(data.panels);
      $('meta').textContent =
        cfg.repo +
        ', main ' +
        head +
        ', refreshed ' +
        hhmm(now) +
        (rate ? '. ' + panelError(rate) : '') +
        (failedAll && lastOkAt ? '. Stale since ' + hhmm(lastOkAt) : '');
    } catch {
      $('meta').textContent =
        'Could not refresh' + (lastOkAt ? '. Stale since ' + hhmm(lastOkAt) : '');
    } finally {
      busy = false;
    }
  }

  function schedule() {
    if (timer) clearInterval(timer);
    timer = setInterval(function () {
      if (!document.hidden) refresh();
    }, REFRESH_MS);
  }

  $('save').addEventListener('click', function () {
    var repo = $('repo').value.trim();
    var token = $('token').value.trim();
    if (!REPO_RE.test(repo)) {
      $('setup-msg').textContent = 'The repository must look like owner/name.';
      return;
    }
    if (!token) {
      $('setup-msg').textContent = 'Enter a token.';
      return;
    }
    store('set', KEY_REPO, repo);
    store('set', KEY_TOKEN, token);
    $('token').value = '';
    etags = {};
    refresh();
  });
  $('forget').addEventListener('click', function () {
    store('del', KEY_TOKEN);
    store('del', KEY_REPO);
    etags = {};
    lastGood = {};
    lastOkAt = null;
    showSetup();
  });
  $('refresh').addEventListener('click', refresh);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) refresh();
  });
  schedule();
  refresh();
})();
