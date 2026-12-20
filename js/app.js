/* LifeVisionU56 engine. No content here: lessons are in data-lessons.js, mocks in data-mocks.js.
   No network calls. Progress lives in localStorage under one key. */
(function () {
  'use strict';
  var L = window.LESSONS, M = window.MOCKS;
  var KEY = 'lvu56.v1', LET = 'ABCD';
  var app = document.getElementById('app');
  var resetBtn = document.getElementById('reset-btn');
  var quiz = null, timerId = null, submitArmed = false, resetArmed = 0;

  /* ---------------------------------------------------------------- state */
  var mem = null;
  function load() {
    var s = {};
    try { s = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { s = mem || {}; }
    s.quiz = s.quiz || {}; s.mock = s.mock || {}; s.run = s.run || {};
    if (typeof s.showTimer !== 'boolean') s.showTimer = true;
    return s;
  }
  function save() {
    mem = st;
    try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* private mode: keep in memory */ }
  }
  var st = load();

  /* --------------------------------------------------------------- lookups */
  var lessons = [], lessonById = {}, mockById = {};
  L.modules.forEach(function (m, mi) {
    m.lessons.forEach(function (l, li) {
      var rec = { lesson: l, module: m, mi: mi, li: li, pos: lessons.length };
      lessons.push(rec); lessonById[l.id] = rec;
    });
  });
  M.mocks.forEach(function (mock) {
    var flat = [];
    mock.sections.forEach(function (sec) {
      var push = function (it, passage) {
        flat.push({ item: it, kind: sec.type, sec: sec, passage: passage || null, num: flat.length + 1 });
      };
      if (sec.type === 'cloze') sec.passages.forEach(function (p) { p.items.forEach(function (it) { push(it, p); }); });
      else sec.items.forEach(function (it) { push(it); });
    });
    mockById[mock.id] = { mock: mock, flat: flat };
  });

  /* --------------------------------------------------------------- helpers */
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function fmt(s) {
    return esc(s)
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/_{3,}/g, '<span class="blank"></span>')
      .replace(/✗/g, '<span class="x">✗</span>')
      .replace(/✓/g, '<span class="v">✓</span>');
  }
  function segs(stem) {
    var out = [], re = /\[\[(.+?)\]\]/g, m;
    while ((m = re.exec(stem))) out.push(m[1]);
    return out;
  }
  function optionsOf(rec) { return rec.kind === 'error' ? segs(rec.item.stem) : rec.item.options; }
  function shuffle(n) {
    var a = [], i, j, t;
    for (i = 0; i < n; i++) a.push(i);
    for (i = n - 1; i > 0; i--) { j = Math.floor(Math.random() * (i + 1)); t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function clock(secs) {
    var m = Math.floor(secs / 60), s = Math.floor(secs % 60);
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }
  function pct(a, b) { return b ? Math.round(100 * a / b) : 0; }
  function stopTimer() { if (timerId) { clearInterval(timerId); timerId = null; } }
  function setTab(name) {
    document.getElementById('tab-modules').className = name === 'modules' ? 'on' : '';
    document.getElementById('tab-mocks').className = name === 'mocks' ? 'on' : '';
  }
  function show(html, tab) { setTab(tab); app.innerHTML = html; }

  /* ------------------------------------------------------- teaching blocks */
  function block(b) {
    var h = '';
    switch (b.t) {
      case 'key': return '<div class="keybox">' + fmt(b.x) + '</div>';
      case 'h': return '<h3>' + fmt(b.x) + '</h3>';
      case 'p': return '<p>' + fmt(b.x) + '</p>';
      case 'list': return '<ul class="plain">' + b.items.map(function (x) { return '<li>' + fmt(x) + '</li>'; }).join('') + '</ul>';
      case 'table':
        h = '<div class="tablewrap"><table><thead><tr>' + b.head.map(function (x) { return '<th>' + fmt(x) + '</th>'; }).join('') + '</tr></thead><tbody>';
        b.rows.forEach(function (r) { h += '<tr>' + r.map(function (x) { return '<td>' + fmt(x) + '</td>'; }).join('') + '</tr>'; });
        return h + '</tbody></table></div>';
      case 'chain':
        return '<div class="chain">' + b.items.map(function (x, i) {
          return (i ? '<span class="arr" aria-hidden="true">→</span>' : '') + '<span class="node">' + fmt(x) + '</span>';
        }).join('') + '</div>';
      case 'timeline':
        return '<ol class="timeline">' + b.items.map(function (x) {
          return '<li><b>' + fmt(x.a) + '</b><span>' + fmt(x.b) + '</span></li>';
        }).join('') + '</ol>';
      case 'decide':
        h = '<div class="decide"><div class="q">' + fmt(b.q) + '</div>';
        b.rows.forEach(function (r) {
          h += '<div class="row"><span class="a">' + fmt(r.a) + '</span><span class="to" aria-hidden="true">→</span><span class="r">' + fmt(r.r) + '</span>' +
            (r.ex ? '<span class="e">' + fmt(r.ex) + '</span>' : '') + '</div>';
        });
        return h + '</div>';
      case 'formula':
        return '<div class="formula">' + b.parts.map(function (x, i) {
          return (i ? '<span class="plus">+</span>' : '') + '<span class="part">' + fmt(x) + '</span>';
        }).join('') + '</div>';
      case 'ex':
        return '<ul class="exlist">' + b.items.map(function (x) {
          var c = x.charAt(0) === '✓' ? 'ok' : (x.charAt(0) === '✗' ? 'bad' : '');
          return '<li class="' + c + '">' + fmt(x) + '</li>';
        }).join('') + '</ul>';
      case 'watch':
        return '<div class="watch"><h4>Watch out</h4><ul>' + b.items.map(function (x) { return '<li>' + fmt(x) + '</li>'; }).join('') + '</ul></div>';
    }
    return '';
  }

  /* ---------------------------------------------------------- Modules tab */
  function bestPill(id) {
    var q = st.quiz[id];
    if (!q) return '<span class="pill">Quiz not tried</span>';
    return '<span class="pill ' + (q.best >= 8 ? 'good' : 'gold') + '">Best ' + q.best + '/' + q.total + '</span>';
  }
  function viewModules(focus) {
    var done = lessons.filter(function (r) { return st.quiz[r.lesson.id]; }).length;
    var h = '<section class="card hero"><div class="kicker">Units 5 and 6 · self-study</div>' +
      '<h1>Get ready for the midterm</h1>' +
      '<p>Four modules, ten short lessons. Read the lesson first, then try its 10-question quiz. When you feel ready, sit a mock exam.</p>' +
      '<div class="meter gold"><span style="width:' + pct(done, lessons.length) + '%"></span></div>' +
      '<div class="tiny">Quizzes tried: ' + done + ' of ' + lessons.length + '</div></section>';
    L.modules.forEach(function (m) {
      h += '<section class="card mod" id="mod-' + m.id + '"><div class="kicker">' + m.lessons.length + ' lessons</div><h2>' + esc(m.title) + '</h2><div class="blurb">' + esc(m.blurb) + '</div>';
      m.lessons.forEach(function (l, i) {
        h += '<a class="lrow" href="#/lesson/' + l.id + '"><span class="lnum">' + (i + 1) + '</span><span class="lt"><b>' + esc(l.title) + '</b><span>' + esc(l.sub) + '</span></span>' + bestPill(l.id) + '</a>';
      });
      h += '</section>';
    });
    show(h, 'modules');
    var el = focus && document.getElementById('mod-' + focus);
    if (el) el.scrollIntoView(); else window.scrollTo(0, 0);
  }

  function viewLesson(id) {
    var r = lessonById[id];
    if (!r) return viewModules();
    var l = r.lesson;
    var h = '<a class="back" href="#/modules/' + r.module.id + '">← All modules</a>' +
      '<article class="card lesson"><div class="kicker">' + esc(r.module.title) + ' · Lesson ' + (r.li + 1) + '</div>' +
      '<h1>' + esc(l.title) + '</h1><p class="sub">' + esc(l.sub) + '</p>' + l.blocks.map(block).join('') + '</article>' +
      '<section class="card"><h2>Ready?</h2><p style="margin-top:6px">Try the quiz: 10 questions. You can answer every one from this page.</p>' +
      '<div class="btnrow"><a class="btn primary" href="#/quiz/' + l.id + '">Start the quiz</a>' + bestPill(l.id) + '</div></section>';
    show(h, 'modules');
    window.scrollTo(0, 0);
  }

  /* ------------------------------------------------------------ lesson quiz */
  function startQuiz(id) {
    var r = lessonById[id];
    quiz = { id: id, i: 0, score: 0, picked: null, missed: [], order: r.lesson.quiz.map(function () { return shuffle(4); }) };
  }
  function viewQuiz(id) {
    var r = lessonById[id];
    if (!r) return viewModules();
    if (!quiz || quiz.id !== id) startQuiz(id);
    var items = r.lesson.quiz, h;
    if (quiz.i >= items.length) return quizEnd(r);
    var q = items[quiz.i], ord = quiz.order[quiz.i], answered = quiz.picked !== null;
    h = '<a class="back" href="#/lesson/' + id + '">← Back to the lesson</a><section class="card">' +
      '<div class="qhead"><span class="kicker">' + esc(r.lesson.title) + '</span><span class="kicker">Question ' + (quiz.i + 1) + ' of ' + items.length + '</span></div>' +
      '<div class="meter"><span style="width:' + pct(quiz.i + (answered ? 1 : 0), items.length) + '%"></span></div>' +
      '<p class="stem">' + fmt(q.stem) + '</p><div class="opts">';
    ord.forEach(function (o, n) {
      var c = 'opt';
      if (answered) { if (o === q.answer) c += ' right'; else if (o === quiz.picked) c += ' wrong'; }
      h += '<button type="button" class="' + c + '" data-act="qpick" data-o="' + o + '"' + (answered ? ' disabled' : '') + '><span class="let">' + LET[n] + '</span><span>' + esc(q.options[o]) + '</span></button>';
    });
    h += '</div>';
    if (answered) {
      var ok = quiz.picked === q.answer;
      h += '<div class="fb ' + (ok ? 'ok' : 'no') + '"><b>' + (ok ? 'Correct!' : 'Not quite. The answer is: ' + esc(q.options[q.answer])) + '</b>' + fmt(q.why) + '</div>' +
        '<div class="btnrow"><button type="button" class="btn primary" data-act="qnext" id="qnext">' + (quiz.i + 1 < items.length ? 'Next question' : 'See my score') + '</button></div>';
    }
    h += '</section>';
    show(h, 'modules');
    var nx = document.getElementById('qnext');
    if (nx) nx.focus();
  }
  function quizEnd(r) {
    var id = r.lesson.id, n = r.lesson.quiz.length, prev = st.quiz[id];
    if (!quiz.saved) {
      st.quiz[id] = { best: Math.max(quiz.score, prev ? prev.best : 0), total: n, tries: (prev ? prev.tries : 0) + 1 };
      save(); quiz.saved = true; quiz.wasBest = !prev || quiz.score > prev.best;
    }
    var msg = quiz.score === n ? 'Perfect. You know this lesson.' : quiz.score >= 8 ? 'Well done. Check the ones you missed.' :
      quiz.score >= 5 ? 'Good start. Read the lesson again, then try again.' : 'Read the lesson again slowly, then try again.';
    var next = lessons[r.pos + 1];
    var h = '<section class="card score"><div class="kicker">' + esc(r.lesson.title) + '</div>' +
      '<div class="big">' + quiz.score + '<small> / ' + n + '</small></div><p>' + msg + '</p>' +
      '<p class="tiny" style="margin-top:6px">Best score: ' + st.quiz[id].best + '/' + n + (quiz.wasBest && quiz.score > 0 ? ' (new best)' : '') + '</p>' +
      '<div class="btnrow"><button type="button" class="btn primary" data-act="qagain">Try again</button>' +
      '<a class="btn" href="#/lesson/' + id + '">Read the lesson again</a>' +
      (next ? '<a class="btn" href="#/lesson/' + next.lesson.id + '">Next lesson</a>' : '<a class="btn" href="#/mocks">Go to the mock exams</a>') + '</div>';
    if (quiz.missed.length) {
      h += '<div class="missed"><h3>Questions to look at again</h3><ul>' + quiz.missed.map(function (i) {
        var q = r.lesson.quiz[i];
        return '<li>' + fmt(q.stem) + '<br><span class="v">✓</span> <b>' + esc(q.options[q.answer]) + '</b> – ' + fmt(q.why) + '</li>';
      }).join('') + '</ul></div>';
    }
    show(h + '</section>', 'modules');
    window.scrollTo(0, 0);
  }

  /* ------------------------------------------------------------ Mock exams */
  function viewMocks() {
    var h = '<section class="card hero"><div class="kicker">Mock exams</div><h1>Two practice midterms</h1>' +
      '<p>Each mock has 40 questions in four parts and covers both units. Try Mock A first. Revise your weak areas, then sit Mock B.</p>' +
      '<p class="tiny">School-style practice papers. The real exam may look different.</p></section>';
    M.mocks.forEach(function (mock) {
      var rec = st.mock[mock.id], run = st.run[mock.id];
      h += '<section class="card"><div class="qhead"><h2>' + esc(mock.title) + '</h2>' +
        (rec ? '<span class="pill ' + (rec.best >= 32 ? 'good' : 'gold') + '">Best ' + rec.best + '/40</span>' : '<span class="pill">Not tried</span>') + '</div>' +
        '<p class="tiny">40 questions · about ' + mock.minutes + ' minutes</p><div class="btnrow">' +
        '<a class="btn primary" href="#/mock/' + mock.id + '">' + (run ? 'Continue' : (rec ? 'Sit it again' : 'Open')) + '</a>' +
        (rec ? '<a class="btn" href="#/mock/' + mock.id + '/result">See my last result</a>' : '') + '</div></section>';
    });
    show(h, 'mocks');
    window.scrollTo(0, 0);
  }

  function viewMockStart(id) {
    var mr = mockById[id];
    if (!mr) return viewMocks();
    var run = st.run[id], mock = mr.mock;
    var h = '<a class="back" href="#/mocks">← Mock exams</a><section class="card"><div class="kicker">Mock midterm</div><h1 style="margin:6px 0 8px">' + esc(mock.title) + '</h1>' +
      '<p><b>40 questions</b>, four options each. Suggested time: <b>' + mock.minutes + ' minutes</b>.</p><ol class="startlist">';
    mock.sections.forEach(function (s) {
      var n = s.type === 'cloze' ? s.passages.reduce(function (a, p) { return a + p.items.length; }, 0) : s.items.length;
      h += '<li>' + esc(s.title.replace(/^Part \d+ · /, '')) + ' (' + n + ' questions)</li>';
    });
    h += '</ol><p>You can change your answers until you press <b>Submit</b>. Then you will see your score and the reason for every answer.</p>' +
      '<label class="check"><input type="checkbox" id="timer-toggle"' + (st.showTimer ? ' checked' : '') + '> Show a small timer (it only counts up)</label>' +
      '<div class="btnrow">';
    if (run) {
      var done = Object.keys(run.ans).length;
      h += '<button type="button" class="btn primary" data-act="mgo" data-id="' + id + '">Continue (' + done + ' of 40 answered)</button>' +
        '<button type="button" class="btn" data-act="mnew" data-id="' + id + '">Start again from question 1</button>';
    } else {
      h += '<button type="button" class="btn primary" data-act="mnew" data-id="' + id + '">Start ' + esc(mock.title) + '</button>';
    }
    show(h + '</div></section>', 'mocks');
    window.scrollTo(0, 0);
  }

  function stemHtml(rec) {
    var it = rec.item, n = 0;
    if (rec.kind === 'error') {
      return esc(it.stem).replace(/\[\[(.+?)\]\]/g, function (_, s) {
        return '<span class="seg"><sup>(' + LET[n++] + ')</sup><u>' + s + '</u></span>';
      });
    }
    if (rec.kind === 'cloze') return 'Gap (' + it.gap + ')';
    return fmt(it.stem).replace(/\[\[(.+?)\]\]/g, '<u>$1</u>');
  }
  function gapWord(run, it) {
    return run && run.ans[it.id] !== undefined ? esc(it.options[run.ans[it.id]]) : '&nbsp;';
  }
  function passageHtml(p, fill) {
    var byGap = {};
    p.items.forEach(function (it) { byGap[it.gap] = it; });
    return '<div class="passage"><h3>' + esc(p.title) + '</h3>' + esc(p.text).replace(/\{(\d+)\}/g, function (_, g) {
      var it = byGap[g];
      return '<span class="gapbox">(' + g + ') <span class="w" id="gap-' + it.id + '">' + fill(it) + '</span></span>';
    }) + '</div>';
  }

  function viewMockRun(id) {
    var mr = mockById[id], run = st.run[id];
    if (!mr) return viewMocks();
    if (!run) return viewMockStart(id);
    submitArmed = false;
    var h = '<div class="examstrip"><div class="row"><b>' + esc(mr.mock.title) + ' · <span id="mcount"></span></b>' +
      '<span><span class="timer" id="mtimer"></span> <button type="button" class="linkbtn" data-act="ttoggle" id="ttoggle"></button></span></div>' +
      '<div class="meter"><span id="mbar"></span></div></div>';
    var lastSec = null, lastPass = null;
    mr.flat.forEach(function (rec) {
      if (rec.sec !== lastSec) {
        if (lastSec) h += '</section>';
        h += '<section class="card sec"><h2>' + esc(rec.sec.title) + '</h2><p class="ins">' + esc(rec.sec.instructions) + '</p>';
        lastSec = rec.sec;
      }
      if (rec.passage && rec.passage !== lastPass) {
        h += passageHtml(rec.passage, function (it) { return gapWord(run, it); });
        lastPass = rec.passage;
      }
      var ord = run.order[rec.item.id], opts = optionsOf(rec), sel = run.ans[rec.item.id];
      h += '<div class="item ' + rec.kind + '" id="it-' + rec.item.id + '"><p class="stem"><span class="n">' + rec.num + '.</span>' + stemHtml(rec) + '</p><div class="opts">';
      ord.forEach(function (o, n) {
        h += '<button type="button" class="opt' + (sel === o ? ' sel' : '') + '" data-act="mpick" data-item="' + rec.item.id + '" data-o="' + o + '" aria-pressed="' + (sel === o) + '"><span class="let">' + LET[n] + '</span><span>' + esc(opts[o]) + '</span></button>';
      });
      h += '</div></div>';
    });
    h += '</section><section class="card submitbox"><p class="msg" id="submsg">When you finish, check your answers, then submit.</p>' +
      '<button type="button" class="btn primary" data-act="msubmit" data-id="' + id + '" id="msubmit">Submit my answers</button></section>';
    show(h, 'mocks');
    updateStrip(id);
    stopTimer();
    timerId = setInterval(function () { updateTimer(id); }, 1000);
    window.scrollTo(0, 0);
  }
  function updateTimer(id) {
    var run = st.run[id], el = document.getElementById('mtimer'), tg = document.getElementById('ttoggle');
    if (!run || !el) return stopTimer();
    el.textContent = st.showTimer ? 'Time ' + clock((Date.now() - run.start) / 1000) : '';
    tg.textContent = st.showTimer ? 'Hide' : 'Show timer';
  }
  function updateStrip(id) {
    var run = st.run[id], n = Object.keys(run.ans).length;
    document.getElementById('mcount').textContent = n + ' of 40 answered';
    document.getElementById('mbar').style.width = pct(n, 40) + '%';
    updateTimer(id);
  }
  function newRun(id) {
    var order = {};
    mockById[id].flat.forEach(function (rec) { order[rec.item.id] = rec.kind === 'error' ? [0, 1, 2, 3] : shuffle(4); });
    st.run[id] = { start: Date.now(), order: order, ans: {} };
    save();
  }
  function submitMock(id) {
    var mr = mockById[id], run = st.run[id], score = 0, prev = st.mock[id];
    mr.flat.forEach(function (rec) { if (run.ans[rec.item.id] === rec.item.answer) score++; });
    st.mock[id] = {
      best: Math.max(score, prev ? prev.best : 0), tries: (prev ? prev.tries : 0) + 1,
      last: { score: score, ans: run.ans, secs: Math.round((Date.now() - run.start) / 1000), newBest: !prev || score > prev.best }
    };
    delete st.run[id];
    save(); stopTimer();
    location.hash = '#/mock/' + id + '/result';
  }

  function clozeSentence(rec, last) {
    // the sentence that holds this gap; other gaps in it show their correct word
    var p = rec.passage, parts = p.text.match(/[^.!?]+[.!?]+['"]?\s*/g) || [p.text], s = p.text, byGap = {};
    p.items.forEach(function (it) { byGap[it.gap] = it; });
    parts.forEach(function (x) { if (x.indexOf('{' + rec.item.gap + '}') >= 0) s = x; });
    return esc(s.trim()).replace(/\{(\d+)\}/g, function (_, g) {
      return +g === rec.item.gap ? '<span class="gapbox">(' + g + ') <span class="w">&nbsp;</span></span>' : esc(byGap[g].options[byGap[g].answer]);
    });
  }
  function viewMockResult(id) {
    var mr = mockById[id], rec0 = st.mock[id];
    if (!mr || !rec0) return viewMocks();
    var last = rec0.last, secT = [], scT = {}, scopes = M.scopes;
    Object.keys(scopes).forEach(function (k) { scT[k] = { got: 0, of: 0 }; });
    mr.flat.forEach(function (rec) {
      var ok = last.ans[rec.item.id] === rec.item.answer, s = secT[secT.length - 1];
      if (!s || s.sec !== rec.sec) { s = { sec: rec.sec, got: 0, of: 0 }; secT.push(s); }
      s.of++; scT[rec.item.scope].of++;
      if (ok) { s.got++; scT[rec.item.scope].got++; }
    });
    var p = pct(last.score, 40);
    var msg = p >= 80 ? 'Excellent work. Keep your strong areas warm and fix the last few mistakes.' :
      p >= 60 ? 'A good result. Revise the weaker areas below, then try the other mock.' :
        'Do not worry. Revise the modules below, one lesson at a time, then try again.';
    var h = '<a class="back" href="#/mocks">← Mock exams</a><section class="card score"><div class="kicker">' + esc(mr.mock.title) + ' · result</div>' +
      '<div class="big">' + last.score + '<small> / 40</small></div><p>' + msg + '</p>' +
      '<p class="tiny" style="margin-top:6px">Time: ' + clock(last.secs) + ' · Best score: ' + rec0.best + '/40' + (last.newBest ? ' (new best)' : '') + '</p></section>';
    h += '<div class="resgrid"><section class="card"><h2>Score by part</h2>';
    secT.forEach(function (s) {
      h += '<div class="resrow"><div class="top"><span>' + esc(s.sec.title) + '</span><b>' + s.got + '/' + s.of + '</b></div><div class="meter"><span style="width:' + pct(s.got, s.of) + '%"></span></div></div>';
    });
    h += '</section><section class="card"><h2>Score by topic</h2>';
    var worst = null;
    Object.keys(scopes).forEach(function (k) { if (scT[k].of && (worst === null || scT[k].got / scT[k].of < scT[worst].got / scT[worst].of)) worst = k; });
    Object.keys(scopes).forEach(function (k) {
      var t = scT[k], full = t.got === t.of, mod = L.modules.filter(function (m) { return m.id === scopes[k].module; })[0];
      h += '<div class="resrow"><div class="top"><span>' + esc(scopes[k].label) + '</span><b>' + t.got + '/' + t.of + '</b></div>' +
        '<div class="meter' + (full ? '' : ' gold') + '"><span style="width:' + pct(t.got, t.of) + '%"></span></div>' +
        (full ? '<span class="tiny">All correct.</span>' :
          '<a href="#/modules/' + mod.id + '">' + (k === worst ? 'Revise this first: ' : 'Revise ') + esc(mod.title) + ' →</a>') + '</div>';
    });
    h += '</section></div><section class="card"><h2>Review every question</h2><p class="tiny">Your answer, the right answer and the reason.</p>';
    var lastSec = null;
    mr.flat.forEach(function (rec) {
      var it = rec.item, opts = optionsOf(rec), mine = last.ans[it.id], ok = mine === it.answer;
      if (rec.sec !== lastSec) { h += '<h3 style="margin-top:22px">' + esc(rec.sec.title) + '</h3>'; lastSec = rec.sec; }
      var lab = function (o) { return rec.kind === 'error' ? '(' + LET[o] + ') ' + esc(opts[o]) : esc(opts[o]); };
      h += '<div class="rev ' + (ok ? 'ok' : 'no') + '" id="rev-' + it.id + '"><p class="stem"><span class="n">' + rec.num + '.</span> ' +
        (rec.kind === 'cloze' ? clozeSentence(rec) : stemHtml(rec)) + '</p>' +
        '<p class="line"><span class="mark">' + (ok ? '✓' : '✗') + '</span> Your answer: <b>' + (mine === undefined ? 'no answer' : lab(mine)) + '</b></p>' +
        (ok ? '' : '<p class="line"><span class="v">✓</span> Right answer: <b>' + lab(it.answer) + '</b></p>') +
        (rec.kind === 'error' ? '<p class="line">Correct form: <b>' + esc(it.fix) + '</b></p>' : '') +
        '<p class="why">' + fmt(it.why) + '</p></div>';
    });
    h += '</section><div class="btnrow"><a class="btn primary" href="#/mock/' + id + '">Sit this mock again</a><a class="btn" href="#/mocks">All mock exams</a><a class="btn" href="#/modules">Back to the modules</a></div>';
    show(h, 'mocks');
    window.scrollTo(0, 0);
  }

  /* ---------------------------------------------------------------- events */
  app.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-act]') : null;
    if (!b) return;
    var act = b.getAttribute('data-act'), id = b.getAttribute('data-id');
    if (act === 'qpick' && quiz && quiz.picked === null) {
      var r = lessonById[quiz.id], o = +b.getAttribute('data-o');
      quiz.picked = o;
      if (o === r.lesson.quiz[quiz.i].answer) quiz.score++; else quiz.missed.push(quiz.i);
      viewQuiz(quiz.id);
    } else if (act === 'qnext' && quiz) {
      quiz.i++; quiz.picked = null; viewQuiz(quiz.id); window.scrollTo(0, 0);
    } else if (act === 'qagain' && quiz) {
      var qid = quiz.id; startQuiz(qid); viewQuiz(qid); window.scrollTo(0, 0);
    } else if (act === 'mnew') {
      newRun(id); location.hash = '#/mock/' + id + '/run';
    } else if (act === 'mgo') {
      location.hash = '#/mock/' + id + '/run';
    } else if (act === 'mpick') {
      var mid = b.getAttribute('data-item').split('-')[0], run = st.run[mid], item = b.getAttribute('data-item');
      if (!run) return;
      run.ans[item] = +b.getAttribute('data-o');
      save();
      var all = b.parentNode.querySelectorAll('.opt'), i;
      for (i = 0; i < all.length; i++) { all[i].classList.remove('sel'); all[i].setAttribute('aria-pressed', 'false'); }
      b.classList.add('sel'); b.setAttribute('aria-pressed', 'true');
      var gap = document.getElementById('gap-' + item);
      if (gap) gap.textContent = b.lastChild.textContent;
      updateStrip(mid);
      if (submitArmed) { submitArmed = false; document.getElementById('msubmit').textContent = 'Submit my answers'; document.getElementById('submsg').textContent = 'When you finish, check your answers, then submit.'; }
    } else if (act === 'ttoggle') {
      st.showTimer = !st.showTimer; save();
      var parts = location.hash.split('/'); updateTimer(parts[2]);
    } else if (act === 'msubmit') {
      var left = 40 - Object.keys(st.run[id].ans).length;
      if (!submitArmed) {
        submitArmed = true;
        document.getElementById('submsg').textContent = left ? 'You have ' + left + ' question' + (left > 1 ? 's' : '') + ' with no answer. Press again to submit anyway.' : 'All 40 answered. Press again to submit. You cannot change answers after this.';
        b.textContent = 'Yes, submit now';
      } else submitMock(id);
    }
  });
  app.addEventListener('change', function (e) {
    if (e.target.id === 'timer-toggle') { st.showTimer = e.target.checked; save(); }
  });
  resetBtn.addEventListener('click', function () {
    if (Date.now() - resetArmed < 6000) {
      st = { quiz: {}, mock: {}, run: {}, showTimer: true }; quiz = null; resetArmed = 0;
      try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
      mem = st;
      resetBtn.textContent = 'Progress deleted'; resetBtn.className = 'linkbtn';
      setTimeout(function () { resetBtn.textContent = 'Reset my progress'; }, 2500);
      if (location.hash === '#/modules' || location.hash === '') route(); else location.hash = '#/modules';
    } else {
      resetArmed = Date.now();
      resetBtn.textContent = 'Press again to delete all my scores'; resetBtn.className = 'linkbtn warn';
      setTimeout(function () { if (resetArmed && Date.now() - resetArmed >= 5900) { resetArmed = 0; resetBtn.textContent = 'Reset my progress'; resetBtn.className = 'linkbtn'; } }, 6000);
    }
  });

  /* ---------------------------------------------------------------- router */
  function route() {
    var p = location.hash.replace(/^#\/?/, '').split('/');
    stopTimer();
    if (p[0] !== 'quiz') quiz = null;
    if (p[0] === 'lesson') return viewLesson(p[1]);
    if (p[0] === 'quiz') { quiz = null; viewQuiz(p[1]); return window.scrollTo(0, 0); }
    if (p[0] === 'mocks') return viewMocks();
    if (p[0] === 'mock') {
      if (p[2] === 'run') return viewMockRun(p[1]);
      if (p[2] === 'result') return viewMockResult(p[1]);
      return viewMockStart(p[1]);
    }
    return viewModules(p[0] === 'modules' ? p[1] : null);
  }
  window.addEventListener('hashchange', route);
  route();
})();
