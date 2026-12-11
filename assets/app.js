/* 국내외 유가 한눈에 보기 — 화면 그리기
   data/prices.js 가 window.OIL_DATA 로 넣어 준 값을 읽어 타일·차트·표를 그림.
   외부 라이브러리 없음. 글자는 모두 textContent 로 넣음. */
(function () {
  'use strict';

  var DATA = window.OIL_DATA;
  var SVGNS = 'http://www.w3.org/2000/svg';
  var DAY = 864e5;

  var RANGES = [
    { id: '1m', label: '1개월', months: 1 },
    { id: '3m', label: '3개월', months: 3 },
    { id: '6m', label: '6개월', months: 6 },
    { id: '1y', label: '1년', months: 12 },
    { id: '3y', label: '3년', months: 36 }
  ];
  var DEC = { gasoline: 2, diesel: 2, lpg: 2, premium: 2, kerosene: 2, dubai: 2, brent: 2, wti: 2, oman: 2, usdkrw: 1, jpykrw: 2, cnykrw: 2 };
  var SHORT = { gasoline: '휘발유', diesel: '경유', lpg: 'LPG', premium: '고급휘발유', kerosene: '실내등유', dubai: '두바이', brent: '브렌트', wti: 'WTI', oman: '오만', usdkrw: '달러', jpykrw: '엔', cnykrw: '위안' };
  // 최신 가격 타일은 묶음별로 한 줄씩
  var TILE_GROUPS = [
    { title: '국내 판매가격', keys: ['gasoline', 'diesel', 'lpg'] },
    { title: '국제 원유가격', keys: ['dubai', 'brent', 'wti', 'oman'] },
    { title: '환율', keys: ['usdkrw', 'jpykrw', 'cnykrw'] }
  ];
  var TILES = [].concat.apply([], TILE_GROUPS.map(function (g) { return g.keys; }));
  var SUMMARY = [
    { title: '국내 판매가격 (원/L)', keys: ['gasoline', 'diesel', 'lpg', 'premium', 'kerosene'] },
    { title: '국제 원유가격 ($/배럴)', keys: ['dubai', 'brent', 'wti', 'oman'] },
    { title: '환율 (원, 엔은 100엔당)', keys: ['usdkrw', 'jpykrw', 'cnykrw'] }
  ];
  // slots: 계열 색 번호(--s1~--s4). 한 차트 안에서는 검증된 순서(1→4)대로 씀
  var CHARTS = [
    { id: 'fuel', title: '휘발유·경유 판매가격 추이', unit: '원/L', keys: ['gasoline', 'diesel'], slots: [1, 2],
      note: '전국 주유소 평균 판매가격, 부가세 포함, 일별' },
    { id: 'lpg', title: 'LPG(자동차용부탄) 판매가격 추이', unit: '원/L', keys: ['lpg'], slots: [3],
      note: '전국 자동차충전소 평균 판매가격, 부가세 포함, 일별' },
    { id: 'crude', title: '국제 원유가격 추이', unit: '$/배럴', keys: ['dubai', 'brent', 'wti', 'oman'], slots: [1, 2, 3, 4],
      note: '두바이·오만은 현물, 브렌트는 ICE 선물, WTI는 NYMEX 선물 가격 · 거래일 기준' },
    { id: 'fx', title: '원/달러 환율 추이', unit: '원', keys: ['usdkrw'], slots: [1],
      note: '오피넷이 국제원유가격을 원화로 환산할 때 쓴 환율을 거꾸로 계산한 값 (원/리터 × 158.987 ÷ $/배럴)' },
    // 원/달러·원/100엔·원/위안은 값의 크기가 달라 한 차트에 겹치지 않고 따로 그림
    { id: 'fx-jpy', title: '원/100엔 환율 추이', unit: '원 (100엔당)', keys: ['jpykrw'], slots: [2],
      note: '서울외국환중개 매매기준율 · 은행 영업일 기준' },
    { id: 'fx-cny', title: '원/위안 환율 추이', unit: '원', keys: ['cnykrw'], slots: [3],
      note: '서울외국환중개 위안(CNH) 매매기준율 · 은행 영업일 기준' }
  ];
  function slotOf(cfg, key) { var i = cfg.keys.indexOf(key); return cfg.slots ? cfg.slots[i] : i + 1; }
  var WEEK = ['일', '월', '화', '수', '목', '금', '토'];

  // ── 작은 도우미 ──────────────────────────────────────────────────
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function sv(tag, attrs) {
    var e = document.createElementNS(SVGNS, tag);
    if (attrs) for (var k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }
  var nfCache = {};
  function fmt(v, dec) {
    if (v == null || isNaN(v)) return '–';
    if (!nfCache[dec]) nfCache[dec] = new Intl.NumberFormat('ko-KR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
    return nfCache[dec].format(v);
  }
  function ymd(t) { return new Date(t).toISOString().slice(0, 10); }
  function fmtDate(d) { return d.slice(0, 4) + '.' + (+d.slice(5, 7)) + '.' + (+d.slice(8, 10)); }
  function fmtDateW(d) { return fmtDate(d) + ' (' + WEEK[new Date(d + 'T00:00:00Z').getUTCDay()] + ')'; }
  function store(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* 저장 안 돼도 화면은 동작 */ } }
  function load(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }

  // ── 데이터 준비 ──────────────────────────────────────────────────
  if (!DATA || !DATA.series) {
    var box = el('div', 'error-box', '데이터 파일(data/prices.js)을 읽지 못했습니다. 수집이 아직 한 번도 돌지 않았거나 파일이 없습니다.');
    document.querySelector('.page').insertBefore(box, $('tiles').parentNode);
    return;
  }
  var series = {};
  (DATA.meta.order || Object.keys(DATA.series)).forEach(function (key) {
    var s = DATA.series[key];
    if (!s) return;
    var pts = Object.keys(s.points).sort().map(function (d) {
      return { d: d, t: Date.parse(d + 'T00:00:00Z'), v: +s.points[d] };
    });
    series[key] = { key: key, name: s.name, unit: s.unit, group: s.group, source: s.source, pts: pts };
  });

  var endT = 0;
  TILES.forEach(function (k) {
    var s = series[k];
    if (s && s.pts.length) endT = Math.max(endT, s.pts[s.pts.length - 1].t);
  });

  var state = { range: load('oil-range') || '3m' };
  if (!RANGES.some(function (r) { return r.id === state.range; })) state.range = '3m';

  function rangeObj() { return RANGES.filter(function (r) { return r.id === state.range; })[0]; }
  function startT() {
    var e = new Date(endT), m = rangeObj().months;
    return Date.UTC(e.getUTCFullYear(), e.getUTCMonth() - m, e.getUTCDate());
  }
  function slice(key) {
    var s = series[key];
    if (!s) return [];
    var a = startT();
    return s.pts.filter(function (p) { return p.t >= a && p.t <= endT; });
  }

  // ── 머리말: 갱신 시각·오래된 데이터 알림·수집 상태 ──────────────
  function renderMeta() {
    var u = DATA.meta.updated_at;
    if (u) {
      var d = new Date(u);
      var txt = isNaN(d) ? u : (u.slice(0, 4) + '.' + (+u.slice(5, 7)) + '.' + (+u.slice(8, 10)) + ' ' + u.slice(11, 16));
      $('updated').textContent = txt + ' 갱신';
      var ageH = (Date.now() - d.getTime()) / 36e5;
      if (ageH > 48) {
        var b = $('banner');
        b.textContent = '자료가 ' + Math.floor(ageH / 24) + '일 동안 갱신되지 않았습니다. 아래 "수집 상태"를 확인해 주세요.';
        b.hidden = false;
      }
    }
    var list = $('status-list');
    var names = { opinet_station: '오피넷 주유소 판매가격', opinet_lpg: '오피넷 자동차충전소(LPG)', petronet_crude: '페트로넷 국제원유가격', opinet_fx: '오피넷 원화환산 → 원/달러', smbs_fx: '서울외국환중개 → 원/엔·원/위안' };
    var st = DATA.meta.status || {};
    Object.keys(st).forEach(function (k) {
      var ok = /^성공/.test(st[k]);
      var li = el('li', ok ? 'status-ok' : 'status-fail');
      li.appendChild(el('b', null, (names[k] || k) + ': '));
      li.appendChild(document.createTextNode(st[k]));
      list.appendChild(li);
    });
  }

  // ── 기간 버튼 ────────────────────────────────────────────────────
  function renderRange() {
    var wrap = $('range');
    wrap.textContent = '';
    RANGES.forEach(function (r) {
      var b = el('button', null, r.label);
      b.type = 'button';
      b.setAttribute('aria-pressed', r.id === state.range ? 'true' : 'false');
      b.addEventListener('click', function () {
        if (state.range === r.id) return;
        state.range = r.id;
        store('oil-range', r.id);
        renderRange();
        renderAll();
      });
      wrap.appendChild(b);
    });
  }

  // ── 최신 가격 타일 ──────────────────────────────────────────────
  function deltaRow(label, diff, base, dec) {
    var row = el('div', 'delta-row');
    var lab = el('span', 'delta-label', label);
    lab.appendChild(el('span', 'delta-suffix', ' 대비'));     // 좁은 화면에서는 '대비'를 숨김
    row.appendChild(lab);
    label = label + ' 대비';
    var eps = Math.pow(10, -dec) / 2;
    var cls = diff > eps ? 'up' : diff < -eps ? 'down' : 'flat';
    var arrow = cls === 'up' ? '▲' : cls === 'down' ? '▼' : '–';
    var pct = base ? diff / base * 100 : 0;
    var sign = cls === 'up' ? '+' : cls === 'down' ? '−' : '';
    var pdec = Math.abs(pct) < 0.1 ? 2 : 1;          // 0.01%처럼 작은 변동이 '0.0%'로 보이지 않게
    var text = cls === 'flat' ? '변동 없음' : arrow + ' ' + fmt(Math.abs(diff), dec) + ' (' + sign + fmt(Math.abs(pct), pdec) + '%)';
    var v = el('span', 'delta ' + cls, text);
    v.setAttribute('aria-label', label + ' ' + (cls === 'up' ? '상승 ' : cls === 'down' ? '하락 ' : '') + (cls === 'flat' ? '변동 없음' : fmt(Math.abs(diff), dec) + ', ' + sign + fmt(Math.abs(pct), pdec) + '퍼센트'));
    row.appendChild(v);
    return row;
  }

  function sparkline(pts) {
    var w = 120, h = 34;
    var s = sv('svg', { 'class': 'spark', viewBox: '0 0 ' + w + ' ' + h, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    if (pts.length < 2) return s;
    var t0 = pts[0].t, t1 = pts[pts.length - 1].t;
    var lo = Infinity, hi = -Infinity;
    pts.forEach(function (p) { if (p.v < lo) lo = p.v; if (p.v > hi) hi = p.v; });
    if (hi === lo) { hi += 1; lo -= 1; }
    var X = function (t) { return (t - t0) / (t1 - t0 || 1) * w; };
    var Y = function (v) { return 3 + (1 - (v - lo) / (hi - lo)) * (h - 6); };
    var d = pts.map(function (p, i) { return (i ? 'L' : 'M') + X(p.t).toFixed(1) + ',' + Y(p.v).toFixed(1); }).join('');
    s.appendChild(sv('path', { d: d }));
    return s;
  }

  function buildTile(key, r) {
    var s = series[key];
    var dec = DEC[key];
    var last = s.pts[s.pts.length - 1];
    var prev = s.pts[s.pts.length - 2];
    var part = slice(key);
    var first = part[0];

    var card = el('article', 'tile');
    card.setAttribute('aria-label', s.name);
    var head = el('div', 'tile-head');
    head.appendChild(el('span', 'tile-name', s.name));
    card.appendChild(head);

    var val = el('div', 'tile-value', fmt(last.v, dec));
    val.appendChild(el('span', 'tile-unit', s.unit));
    card.appendChild(val);
    card.appendChild(el('div', 'tile-date', fmtDateW(last.d) + ' 기준'));

    var deltas = el('div', 'tile-deltas');
    if (prev) deltas.appendChild(deltaRow('전일', last.v - prev.v, prev.v, dec));
    if (first && first !== last) deltas.appendChild(deltaRow(r.label, last.v - first.v, first.v, dec));
    card.appendChild(deltas);
    card.appendChild(sparkline(part));
    return card;
  }

  function renderTiles() {
    var wrap = $('tiles');
    wrap.textContent = '';
    var r = rangeObj();
    TILE_GROUPS.forEach(function (g, gi) {
      var keys = g.keys.filter(function (k) { return series[k] && series[k].pts.length; });
      if (!keys.length) return;
      var set = el('div', 'tile-set');
      var h = el('h3', 'tile-set-title', g.title);
      h.id = 'tile-set-' + gi;
      set.appendChild(h);
      var grid = el('div', 'tile-grid cols-' + g.keys.length);
      grid.setAttribute('role', 'group');
      grid.setAttribute('aria-labelledby', h.id);
      keys.forEach(function (k) { grid.appendChild(buildTile(k, r)); });
      set.appendChild(grid);
      wrap.appendChild(set);
    });
  }

  // ── 차트 ────────────────────────────────────────────────────────
  function niceTicks(min, max, count) {
    if (!isFinite(min) || !isFinite(max)) { min = 0; max = 1; }
    if (min === max) { min -= 1; max += 1; }
    var raw = (max - min) / count;
    var mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
    var n = raw / mag;
    var step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
    var lo = Math.floor(min / step) * step;
    var hi = Math.ceil(max / step) * step;
    var ticks = [];
    for (var v = lo; v <= hi + step / 2; v += step) ticks.push(+v.toFixed(10));
    return { lo: lo, hi: hi, step: step, ticks: ticks };
  }

  function timeTicks(t0, t1, width) {
    var maxTicks = Math.max(2, Math.floor(width / 72));
    var days = (t1 - t0) / DAY;
    var cands = [{ d: 7 }, { d: 14 }, { m: 1 }, { m: 2 }, { m: 3 }, { m: 6 }, { m: 12 }];
    var c = cands[cands.length - 1];
    for (var i = 0; i < cands.length; i++) {
      var n = cands[i].d ? days / cands[i].d : days / (30.44 * cands[i].m);
      if (n <= maxTicks) { c = cands[i]; break; }
    }
    var out = [];
    var t, dt;
    if (c.d) {
      dt = new Date(t0);
      var add = (8 - dt.getUTCDay()) % 7;           // 다음 월요일부터
      t = t0 + add * DAY;
      for (; t <= t1; t += c.d * DAY) {
        var s = ymd(t);
        out.push({ t: t, label: (+s.slice(5, 7)) + '.' + (+s.slice(8, 10)) });
      }
      return out;
    }
    dt = new Date(t0);
    var y = dt.getUTCFullYear(), m = dt.getUTCMonth();
    if (dt.getUTCDate() !== 1) m += 1;
    while (m % c.m !== 0) m += 1;
    var firstTick = true;
    for (;;) {
      t = Date.UTC(y, m, 1);
      if (t > t1) break;
      var yy = new Date(t).getUTCFullYear(), mm = new Date(t).getUTCMonth();
      var label = c.m === 12 ? String(yy) : (mm === 0 || firstTick ? yy + '.' + (mm + 1) : (mm + 1) + '월');
      out.push({ t: t, label: label });
      firstTick = false;
      m += c.m;
    }
    return out;
  }

  function spreadLabels(items, gap, top, bottom) {
    items.sort(function (a, b) { return a.y - b.y; });
    var i;
    for (i = 1; i < items.length; i++) if (items[i].y - items[i - 1].y < gap) items[i].y = items[i - 1].y + gap;
    if (items.length && items[items.length - 1].y > bottom) {
      items[items.length - 1].y = bottom;
      for (i = items.length - 2; i >= 0; i--) if (items[i + 1].y - items[i].y < gap) items[i].y = items[i + 1].y - gap;
    }
    if (items.length && items[0].y < top) {
      items[0].y = top;
      for (i = 1; i < items.length; i++) if (items[i].y - items[i - 1].y < gap) items[i].y = items[i - 1].y + gap;
    }
  }

  var charts = [];

  function buildChartCard(cfg) {
    var card = el('section', 'card' + (cfg.wide ? ' wide' : ''));
    card.setAttribute('aria-labelledby', 'h-' + cfg.id);
    var head = el('div', 'card-head');
    var h = el('h2', null, cfg.title);
    h.id = 'h-' + cfg.id;
    head.appendChild(h);
    head.appendChild(el('span', 'card-unit', '단위: ' + cfg.unit));
    card.appendChild(head);

    var st = { cfg: cfg, hidden: {}, idx: -1, card: card };
    if (cfg.keys.length > 1) {
      var legend = el('ul', 'legend');
      legend.setAttribute('aria-label', cfg.title + ' 범례 (눌러서 계열 숨기기·보이기)');
      cfg.keys.forEach(function (k) {
        if (!series[k]) return;
        var li = el('li');
        var b = el('button');
        b.type = 'button';
        b.setAttribute('aria-pressed', 'true');
        b.appendChild(el('span', 'key b-s' + slotOf(cfg, k)));
        b.appendChild(document.createTextNode(series[k].name));
        b.addEventListener('click', function () {
          st.hidden[k] = !st.hidden[k];
          b.setAttribute('aria-pressed', st.hidden[k] ? 'false' : 'true');
          drawChart(st);
          if (st.tableOpen) drawTable(st);
        });
        li.appendChild(b);
        legend.appendChild(li);
      });
      card.appendChild(legend);
    }

    st.box = el('div', 'chart');
    st.tip = el('div', 'tip');
    st.tip.hidden = true;
    st.box.appendChild(st.tip);
    card.appendChild(st.box);

    var foot = el('div', 'card-foot');
    foot.appendChild(el('p', 'card-note', cfg.note));
    var tb = el('button', 'btn btn-small', '표로 보기');
    tb.type = 'button';
    tb.setAttribute('aria-expanded', 'false');
    st.tableBtn = tb;
    tb.addEventListener('click', function () {
      st.tableOpen = !st.tableOpen;
      tb.textContent = st.tableOpen ? '표 닫기' : '표로 보기';
      tb.setAttribute('aria-expanded', st.tableOpen ? 'true' : 'false');
      st.tableWrap.hidden = !st.tableOpen;
      if (st.tableOpen) drawTable(st);
    });
    foot.appendChild(tb);
    card.appendChild(foot);

    st.tableWrap = el('div', 'table-wrap scroll');
    st.tableWrap.hidden = true;
    card.appendChild(st.tableWrap);
    return st;
  }

  function visibleKeys(st) {
    return st.cfg.keys.filter(function (k) { return series[k] && !st.hidden[k]; });
  }

  function drawChart(st) {
    var cfg = st.cfg;
    var box = st.box;
    if (st.svg) box.removeChild(st.svg);
    st.tip.hidden = true;

    var W = Math.max(280, box.clientWidth || 600);
    var narrow = W < 480;
    var H = narrow ? 230 : 280;
    var multi = cfg.keys.length > 1;
    var M = { top: 12, right: multi ? (narrow ? 52 : 64) : 16, bottom: 26, left: narrow ? 46 : 54 };
    var pw = W - M.left - M.right, ph = H - M.top - M.bottom;
    var t0 = startT(), t1 = endT;

    var svg = sv('svg', { viewBox: '0 0 ' + W + ' ' + H, height: H, tabindex: '0', role: 'img' });
    st.svg = svg;
    box.insertBefore(svg, st.tip);

    var keys = visibleKeys(st);
    var data = keys.map(function (k) { return { key: k, slot: slotOf(cfg, k), pts: slice(k) }; });
    var lo = Infinity, hi = -Infinity;
    data.forEach(function (s) { s.pts.forEach(function (p) { if (p.v < lo) lo = p.v; if (p.v > hi) hi = p.v; }); });

    var desc = cfg.title + ', ' + fmtDate(ymd(t0)) + '부터 ' + fmtDate(ymd(t1)) + '까지. ' +
      data.map(function (s) {
        var l = s.pts[s.pts.length - 1];
        return series[s.key].name + ' 마지막 ' + (l ? fmt(l.v, DEC[s.key]) : '없음');
      }).join(', ') + '. 좌우 화살표로 날짜별 값을 볼 수 있습니다.';
    svg.setAttribute('aria-label', desc);

    if (!data.length || lo === Infinity) {
      var m = sv('text', { x: W / 2, y: H / 2, 'text-anchor': 'middle', 'class': 'empty-msg' });
      m.textContent = data.length ? '이 기간에는 자료가 없습니다' : '표시할 계열을 범례에서 켜 주세요';
      svg.appendChild(m);
      return;
    }

    var pad = (hi - lo) * 0.06 || 1;
    var yt = niceTicks(lo - pad, hi + pad, narrow ? 4 : 5);
    var X = function (t) { return M.left + (t - t0) / (t1 - t0 || 1) * pw; };
    var Y = function (v) { return M.top + (1 - (v - yt.lo) / (yt.hi - yt.lo)) * ph; };
    var ydec = yt.step < 0.1 ? 2 : yt.step < 1 ? 1 : 0;

    // 눈금선·축
    var g = sv('g');
    yt.ticks.forEach(function (v) {
      var y = Math.round(Y(v)) + 0.5;
      g.appendChild(sv('line', { x1: M.left, x2: M.left + pw, y1: y, y2: y, 'class': v === yt.lo ? 'axis-line' : 'grid-line' }));
      var tx = sv('text', { x: M.left - 8, y: y + 4, 'text-anchor': 'end', 'class': 'tick' });
      tx.textContent = fmt(v, ydec);
      g.appendChild(tx);
    });
    timeTicks(t0, t1, pw).forEach(function (tk) {
      var x = X(tk.t);
      if (x < M.left - 1 || x > M.left + pw + 1) return;
      var tx = sv('text', { x: x, y: M.top + ph + 18, 'text-anchor': 'middle', 'class': 'tick' });
      tx.textContent = tk.label;
      g.appendChild(tx);
      g.appendChild(sv('line', { x1: Math.round(x) + 0.5, x2: Math.round(x) + 0.5, y1: M.top + ph, y2: M.top + ph + 4, 'class': 'axis-line' }));
    });
    svg.appendChild(g);

    // 선
    var lines = sv('g');
    data.forEach(function (s) {
      if (!s.pts.length) return;
      var d = s.pts.map(function (p, i) { return (i ? 'L' : 'M') + X(p.t).toFixed(1) + ',' + Y(p.v).toFixed(1); }).join('');
      lines.appendChild(sv('path', { d: d, 'class': 'line k-s' + s.slot }));
    });
    svg.appendChild(lines);

    // 끝점 표시 + 이름표 (여러 계열일 때만)
    var ends = sv('g');
    var labels = [];
    data.forEach(function (s) {
      var l = s.pts[s.pts.length - 1];
      if (!l) return;
      ends.appendChild(sv('circle', { cx: X(l.t), cy: Y(l.v), r: 3.5, 'class': 'dot f-s' + s.slot }));
      if (multi) labels.push({ y: Y(l.v), key: s.key, x: X(l.t) });
    });
    if (multi) {
      spreadLabels(labels, 14, M.top + 4, M.top + ph);
      labels.forEach(function (lb) {
        var tx = sv('text', { x: M.left + pw + 8, y: lb.y + 4, 'class': 'end-label' });
        tx.textContent = SHORT[lb.key];
        ends.appendChild(tx);
      });
    }
    svg.appendChild(ends);

    // 마우스·키보드로 날짜별 값 보기 (세로선이 가장 가까운 날짜에 붙음)
    var byT = {};
    data.forEach(function (s) { s.pts.forEach(function (p) { (byT[p.t] = byT[p.t] || {})[s.key] = p.v; }); });
    var times = Object.keys(byT).map(Number).sort(function (a, b) { return a - b; });
    var hover = sv('g', { visibility: 'hidden' });
    var cross = sv('line', { y1: M.top, y2: M.top + ph, 'class': 'crosshair' });
    hover.appendChild(cross);
    var marks = {};
    data.forEach(function (s) {
      var c = sv('circle', { r: 4, 'class': 'dot f-s' + s.slot });
      marks[s.key] = c;
      hover.appendChild(c);
    });
    svg.appendChild(hover);
    var hit = sv('rect', { x: M.left, y: M.top, width: pw, height: ph, 'class': 'hit' });
    svg.appendChild(hit);

    function nearest(t) {
      var a = 0, b = times.length - 1;
      while (b - a > 1) { var mid = (a + b) >> 1; if (times[mid] <= t) a = mid; else b = mid; }
      return Math.abs(times[a] - t) <= Math.abs(times[b] - t) ? a : b;
    }
    function show(i) {
      if (i < 0 || i >= times.length) return;
      st.idx = i;
      var t = times[i], vals = byT[t], x = X(t);
      cross.setAttribute('x1', x);
      cross.setAttribute('x2', x);
      data.forEach(function (s) {
        var c = marks[s.key];
        if (vals[s.key] == null) { c.setAttribute('visibility', 'hidden'); return; }
        c.setAttribute('visibility', 'visible');
        c.setAttribute('cx', x);
        c.setAttribute('cy', Y(vals[s.key]));
      });
      hover.setAttribute('visibility', 'visible');

      var tip = st.tip;
      tip.textContent = '';
      tip.appendChild(el('div', 'tip-date', fmtDateW(ymd(t))));
      data.slice().sort(function (a, b) { return (vals[b.key] == null ? -Infinity : vals[b.key]) - (vals[a.key] == null ? -Infinity : vals[a.key]); })
        .forEach(function (s) {
          var row = el('div', 'tip-row');
          row.appendChild(el('span', 'key b-s' + s.slot));
          row.appendChild(el('b', null, fmt(vals[s.key], DEC[s.key])));
          row.appendChild(el('span', null, series[s.key].name));
          tip.appendChild(row);
        });
      tip.hidden = false;
      var scale = box.clientWidth / W;
      var tw = tip.offsetWidth;
      var left = x * scale + 14;
      if (left + tw > box.clientWidth) left = x * scale - tw - 14;
      tip.style.left = Math.max(0, left) + 'px';
      tip.style.top = (M.top * scale) + 'px';
    }
    function hide() { hover.setAttribute('visibility', 'hidden'); st.tip.hidden = true; }

    function onMove(ev) {
      var r = svg.getBoundingClientRect();
      var x = (ev.clientX - r.left) * (W / r.width);
      var t = t0 + (x - M.left) / pw * (t1 - t0);
      show(nearest(t));
    }
    hit.addEventListener('pointermove', onMove);
    hit.addEventListener('pointerdown', onMove);
    hit.addEventListener('pointerleave', hide);
    svg.addEventListener('keydown', function (ev) {
      var i = st.idx < 0 ? times.length - 1 : st.idx;
      if (ev.key === 'ArrowLeft') i = Math.max(0, i - 1);
      else if (ev.key === 'ArrowRight') i = Math.min(times.length - 1, i + 1);
      else if (ev.key === 'Home') i = 0;
      else if (ev.key === 'End') i = times.length - 1;
      else if (ev.key === 'Escape') { hide(); return; }
      else return;
      ev.preventDefault();
      show(i);
    });
    svg.addEventListener('focus', function () { show(st.idx < 0 || st.idx >= times.length ? times.length - 1 : st.idx); });
    svg.addEventListener('blur', hide);
    st.idx = -1;
  }

  function drawTable(st) {
    var keys = visibleKeys(st);
    var wrap = st.tableWrap;
    wrap.textContent = '';
    var table = el('table', 'table');
    var cap = el('caption', null, st.cfg.title + ' — 날짜별 값 (' + st.cfg.unit + ', 최근 날짜가 위)');
    cap.style.cssText = 'position:absolute;left:-9999px';
    table.appendChild(cap);
    var thead = el('thead'), tr = el('tr');
    tr.appendChild(el('th', null, '날짜'));
    keys.forEach(function (k) { tr.appendChild(el('th', null, series[k].name)); });
    thead.appendChild(tr);
    table.appendChild(thead);
    var byD = {};
    keys.forEach(function (k) { slice(k).forEach(function (p) { (byD[p.d] = byD[p.d] || {})[k] = p.v; }); });
    var tbody = el('tbody');
    Object.keys(byD).sort().reverse().forEach(function (d) {
      var row = el('tr');
      row.appendChild(el('td', null, fmtDateW(d)));
      keys.forEach(function (k) { row.appendChild(el('td', null, fmt(byD[d][k], DEC[k]))); });
      tbody.appendChild(row);
    });
    table.appendChild(tbody);
    wrap.appendChild(table);
  }

  // ── 기간 요약 표 ────────────────────────────────────────────────
  function renderSummary() {
    var r = rangeObj();
    $('summary-range').textContent = r.label + ' (' + fmtDate(ymd(startT())) + ' ~ ' + fmtDate(ymd(endT)) + ')';
    var table = $('summary');
    table.textContent = '';
    var thead = el('thead'), tr = el('tr');
    ['구분', '최신값', '기간 첫날', '등락', '등락률', '기간 평균', '최고', '최저'].forEach(function (h) { tr.appendChild(el('th', null, h)); });
    thead.appendChild(tr);
    table.appendChild(thead);
    var tbody = el('tbody');
    SUMMARY.forEach(function (grp) {
      var gr = el('tr', 'group-row');
      var gc = el('td', null, grp.title);
      gc.colSpan = 8;
      gr.appendChild(gc);
      tbody.appendChild(gr);
      grp.keys.forEach(function (k) {
        var s = series[k];
        if (!s) return;
        var p = slice(k);
        var row = el('tr');
        row.appendChild(el('td', null, s.name));
        if (!p.length) {
          var e = el('td', 'muted', '이 기간 자료 없음');
          e.colSpan = 7;
          row.appendChild(e);
          tbody.appendChild(row);
          return;
        }
        var dec = DEC[k], f = p[0], l = p[p.length - 1];
        var sum = 0, mx = p[0], mn = p[0];
        p.forEach(function (q) { sum += q.v; if (q.v > mx.v) mx = q; if (q.v < mn.v) mn = q; });
        var diff = l.v - f.v, pct = f.v ? diff / f.v * 100 : 0;
        var sign = diff > 0 ? '+' : diff < 0 ? '−' : '';
        row.appendChild(el('td', null, fmt(l.v, dec)));
        row.appendChild(el('td', null, fmt(f.v, dec)));
        var dcls = Math.abs(diff) < Math.pow(10, -dec) / 2 ? 'flat' : diff > 0 ? 'up' : 'down';
        row.appendChild(el('td', 'delta ' + dcls, sign + fmt(Math.abs(diff), dec)));
        row.appendChild(el('td', 'delta ' + dcls, sign + fmt(Math.abs(pct), 1) + '%'));
        row.appendChild(el('td', null, fmt(sum / p.length, dec)));
        var tdMax = el('td', null, fmt(mx.v, dec) + ' ');
        tdMax.appendChild(el('span', 'muted', '(' + fmtDate(mx.d).slice(2) + ')'));
        row.appendChild(tdMax);
        var tdMin = el('td', null, fmt(mn.v, dec) + ' ');
        tdMin.appendChild(el('span', 'muted', '(' + fmtDate(mn.d).slice(2) + ')'));
        row.appendChild(tdMin);
        tbody.appendChild(row);
      });
    });
    table.appendChild(tbody);
  }

  // ── CSV 내려받기 (선택한 기간, 엑셀에서 한글이 깨지지 않게 BOM 포함) ──
  function downloadCsv() {
    var keys = Object.keys(series);
    var byD = {};
    keys.forEach(function (k) { slice(k).forEach(function (p) { (byD[p.d] = byD[p.d] || {})[k] = p.v; }); });
    var head = ['날짜'].concat(keys.map(function (k) { return series[k].name + ' (' + series[k].unit + ')'; }));
    var lines = [head.join(',')];
    Object.keys(byD).sort().forEach(function (d) {
      lines.push([d].concat(keys.map(function (k) { return byD[d][k] == null ? '' : byD[d][k]; })).join(','));
    });
    var blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '유가_' + ymd(startT()) + '_' + ymd(endT) + '.csv';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  // ── 화면 모드 ───────────────────────────────────────────────────
  function initTheme() {
    var btn = $('theme-btn');
    var order = ['auto', 'light', 'dark'];
    var names = { auto: '화면: 자동', light: '화면: 밝게', dark: '화면: 어둡게' };
    var cur = document.documentElement.getAttribute('data-theme') || 'auto';
    btn.textContent = names[cur];
    btn.addEventListener('click', function () {
      cur = order[(order.indexOf(cur) + 1) % order.length];
      if (cur === 'auto') document.documentElement.removeAttribute('data-theme');
      else document.documentElement.setAttribute('data-theme', cur);
      store('oil-theme', cur);
      btn.textContent = names[cur];
    });
  }

  // ── 시작 ────────────────────────────────────────────────────────
  function renderAll() {
    renderTiles();
    charts.forEach(function (st) { drawChart(st); if (st.tableOpen) drawTable(st); });
    renderSummary();
  }

  renderMeta();
  renderRange();
  initTheme();
  var wrap = $('charts');
  CHARTS.forEach(function (cfg) {
    var st = buildChartCard(cfg);
    charts.push(st);
    wrap.appendChild(st.card);
  });
  $('csv-btn').addEventListener('click', downloadCsv);
  renderAll();

  var lastW = wrap.clientWidth, raf = 0;
  window.addEventListener('resize', function () {
    if (raf) cancelAnimationFrame(raf);
    raf = requestAnimationFrame(function () {
      if (wrap.clientWidth === lastW) return;
      lastW = wrap.clientWidth;
      charts.forEach(drawChart);
    });
  });
})();
