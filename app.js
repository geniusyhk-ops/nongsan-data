/* 농수산물 시세·출하량 — 저장소에 쌓인 JSON만 읽는 정적 화면 (API·키 없음) */
(async function () {
  const $ = s => document.querySelector(s);
  const W = n => Math.round(n).toLocaleString('ko-KR');
  const DOW = ['일', '월', '화', '수', '목', '금', '토'];
  const md = d => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
  const mdw = d => `${md(d)}(${DOW[new Date(d + 'T00:00:00Z').getUTCDay()]})`;
  const get = async p => { const r = await fetch(p, { cache: 'no-cache' }); if (!r.ok) throw new Error(p + ' ' + r.status); return r.json(); };
  const shift = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };

  let CAT, MKS, ST, DATES, LAST, PREV, WEEK, DL = {}, DP = {}, DW = {};
  const itemCache = {};
  const S = { bundle: 'fruit', item: null, mk: 'ALL', pd: 'all', yoy: false, sk: 'a', sd: -1, cmp: 'mk', size: 30, pgT: 1, pgD: 1, pgC: 1 };

  try {
    [CAT, MKS, ST, DATES] = await Promise.all([get('data/catalog.json'), get('data/markets.json'), get('data/status.json'), get('data/dates.json')]);
    LAST = DATES[DATES.length - 1]; PREV = DATES[DATES.length - 2];
    const wk = shift(LAST, -7); WEEK = DATES.filter(d => d <= wk).pop();
    [DL, DP, DW] = await Promise.all([get(`data/daily/${LAST}.json`), PREV ? get(`data/daily/${PREV}.json`) : {}, WEEK ? get(`data/daily/${WEEK}.json`) : {}]);
  } catch (e) {
    $('#upd').textContent = '자료를 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.';
    return;
  }
  $('#upd').textContent = `데이터 갱신일 ${ST.date} · 자료 ${DATES.length}일치(${DATES[0]}~${LAST})`;

  /* 묶음 → 품목 목록 (최근 거래 금액 큰 순) */
  function bundleItems(bid) {
    const b = CAT.bundles.find(x => x.id === bid), out = [];
    b.groups.forEach(g => g.items.forEach(i => out.push({ id: i.id, name: i.name, g: g.name })));
    const cnt = {}; out.forEach(o => cnt[o.name] = (cnt[o.name] || 0) + 1);
    out.forEach(o => o.label = cnt[o.name] > 1 ? `${o.name} (${o.g})` : o.name);
    return out.filter(o => DL[o.id] || DP[o.id]).sort((a, b) => ((DL[b.id] || {}).a || 0) - ((DL[a.id] || {}).a || 0));
  }

  const qtext = (q, u) => u === 'kg' ? (q >= 1000 ? `${(q / 1000).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}톤` : `${W(q)}kg`) : `${W(q)}${u}`;
  const amtext = a => a >= 1e8 ? `${(a / 1e8).toFixed(1)}억` : `${W(a / 1e4)}만`;
  const chg = (n, o) => (o > 0 && n > 0) ? (n / o - 1) * 100 : null;
  const chgHtml = c => c == null ? '<span class="flat">–</span>' : `<span class="${c > 0.05 ? 'up' : c < -0.05 ? 'down' : 'flat'}">${c > 0.05 ? '▲ +' : c < -0.05 ? '▼ −' : ''}${Math.abs(c).toFixed(1)}%</span>`;
  function niceTicks(lo, hi, n) {
    const span = hi - lo || Math.max(1, hi * .1), s0 = span / n, mag = 10 ** Math.floor(Math.log10(s0)), nm = s0 / mag;
    const st = (nm < 1.5 ? 1 : nm < 3 ? 2 : nm < 7 ? 5 : 10) * mag, out = [];
    for (let v = Math.floor(lo / st) * st; v <= hi + st * .5; v += st) out.push(v);
    return out;
  }
  /* 쪽 이동: 처음·이전·숫자(최대 11개, 좁은 화면 7개)·다음·마지막, 전체 쪽 수 표시 */
  function pager(sel, key, total, size) {
    const el = $(sel), pages = size ? Math.max(1, Math.ceil(total / size)) : 1;
    if (S[key] > pages) S[key] = pages;
    if (pages <= 1) { el.innerHTML = ''; return; }
    const cur = S[key], maxN = innerWidth < 640 ? 7 : 11, half = Math.floor(maxN / 2);
    let a = Math.max(1, cur - half), b = Math.min(pages, a + maxN - 1); a = Math.max(1, b - maxN + 1);
    let h = `<button type="button" data-p="1" ${cur === 1 ? 'disabled' : ''} aria-label="첫 쪽">«</button><button type="button" data-p="${cur - 1}" ${cur === 1 ? 'disabled' : ''} aria-label="이전 쪽">‹</button>`;
    for (let p = a; p <= b; p++) h += `<button type="button" data-p="${p}" ${p === cur ? 'aria-current="page"' : ''}>${p}</button>`;
    h += `<button type="button" data-p="${cur + 1}" ${cur === pages ? 'disabled' : ''} aria-label="다음 쪽">›</button><button type="button" data-p="${pages}" ${cur === pages ? 'disabled' : ''} aria-label="마지막 쪽">»</button><span class="pn">${cur} / ${pages}쪽</span>`;
    el.innerHTML = h; el.dataset.key = key;
  }
  const slice = (rows, key, size) => size ? rows.slice((S[key] - 1) * size, S[key] * size) : rows;
  const mkName = c => (MKS.find(m => m.code === c) || { name: c }).name;

  /* 분류 탭 (품목 수 표시) */
  function drawChips() {
    $('#chips').innerHTML = CAT.bundles.map(b => `<button type="button" class="chip" data-b="${b.id}" aria-pressed="${b.id === S.bundle}">${b.name}<small>${bundleItems(b.id).length}</small></button>`).join('');
  }
  function drawSelects() {
    const items = bundleItems(S.bundle);
    $('#selItem').innerHTML = items.map(o => `<option value="${o.id}">${o.label}</option>`).join('');
    if (!items.find(o => o.id === S.item)) S.item = items[0] ? items[0].id : null;
    if (S.item) $('#selItem').value = S.item;
    $('#selMk').innerHTML = '<option value="ALL">전국</option>' + MKS.map(m => `<option value="${m.code}">${m.name}</option>`).join('');
    $('#selMk').value = S.mk; $('#selPd').value = S.pd;
  }

  async function series(id) {
    if (!itemCache[id]) itemCache[id] = (await get(`data/items/${id}.json`)).days;
    return itemCache[id];
  }

  /* 시장 조건을 적용한 하루치 값 */
  function dayVal(r) {
    if (S.mk === 'ALL') return { q: r.q, a: r.a, hi: r.hi, lo: r.lo, u: r.u };
    const m = r.m[S.mk]; return m ? { q: m[0], a: m[1], hi: null, lo: null, u: r.u } : null;
  }
  function pdates(days) {
    let ds = Object.keys(days).sort();
    if (S.pd !== 'all' && ds.length) { const cut = shift(ds[ds.length - 1], -S.pd); ds = ds.filter(d => d > cut); }
    return ds;
  }
  function points(days, ds) {
    const pts = [];
    ds.forEach(d => { const v = dayVal(days[d]); if (v && v.q > 0) pts.push({ d, q: v.q, a: v.a, p: v.a / v.q, u: v.u, hi: v.hi, lo: v.lo }); });
    return pts;
  }
  /* 작년 같은 날(±3일) 가격을 오늘 날짜 위치로 겹친다 */
  function yoyPoints(days, pts) {
    const out = [];
    pts.forEach(pt => {
      const t = new Date(pt.d + 'T00:00:00Z'); t.setUTCFullYear(t.getUTCFullYear() - 1);
      for (let k = 0; k <= 3; k++) for (const s of (k ? [-k, k] : [0])) {
        const x = new Date(t); x.setUTCDate(x.getUTCDate() + s);
        const r = days[x.toISOString().slice(0, 10)];
        if (r) { const v = dayVal(r); if (v && v.q > 0) { out.push({ d: pt.d, p: v.a / v.q }); return; } }
      }
    });
    return out;
  }

  /* 차트: 위 가격 꺾은선, 아래 출하량 막대 */
  let cur = null;
  function drawChart(pts, yp, unit) {
    const box = $('#chart'), w = Math.max(280, box.clientWidth || 340), big = w > 700;
    const PL = 60, PR = 12, PT = 12, H1 = big ? 250 : 180, GAP = 24, H2 = big ? 90 : 70, XL = 24, H = PT + H1 + GAP + H2 + XL;
    const pw = w - PL - PR;
    const t = d => Date.parse(d + 'T00:00:00Z');
    const t0 = t(pts[0].d), t1 = t(pts[pts.length - 1].d), span = Math.max(1, t1 - t0);
    const X = d => pts.length === 1 ? PL + pw / 2 : PL + (t(d) - t0) / span * pw;
    const allp = pts.map(p => p.p).concat(yp.map(p => p.p));
    let lo = Math.min(...allp), hi = Math.max(...allp); const pad = (hi - lo || hi * .1) * .12; lo = Math.max(0, lo - pad); hi += pad;
    const ticks = niceTicks(lo, hi, 5), yl = ticks[0], yh = ticks[ticks.length - 1];
    const Y = v => PT + H1 - (v - yl) / ((yh - yl) || 1) * H1;
    const qmax = Math.max(...pts.map(p => p.q)) || 1, bot = PT + H1 + GAP + H2;
    const spanDays = span / 864e5 + 1, bw = Math.max(1.5, Math.min(18, pw / spanDays * .7));
    let s = `<svg viewBox="0 0 ${w} ${H}" role="img" aria-label="가격과 출하량 추이 차트. 같은 값은 아래 일별 값 표에 있습니다.">`;
    ticks.forEach(v => { s += `<line x1="${PL}" x2="${w - PR}" y1="${Y(v)}" y2="${Y(v)}" class="gl"/><text x="${PL - 8}" y="${Y(v) + 4}" text-anchor="end">${W(v)}</text>`; });
    if (yp.length) s += `<polyline fill="none" class="prv" stroke-width="2" stroke-dasharray="6 4" points="${yp.map(p => X(p.d) + ',' + Y(p.p)).join(' ')}"/>`;
    s += `<polyline fill="none" class="ln" stroke-width="2.5" stroke-linejoin="round" points="${pts.map(p => X(p.d) + ',' + Y(p.p)).join(' ')}"/>`;
    if (pts.length === 1) s += `<circle cx="${X(pts[0].d)}" cy="${Y(pts[0].p)}" r="4" class="dot"/>`;
    pts.forEach(p => { const h = Math.max(1, p.q / qmax * H2); s += `<rect x="${X(p.d) - bw / 2}" y="${bot - h}" width="${bw}" height="${h}" class="bar" rx="1"/>`; });
    s += `<text x="${PL - 8}" y="${PT + H1 + GAP + 10}" text-anchor="end">출하량</text><line x1="${PL}" x2="${w - PR}" y1="${bot}" y2="${bot}" class="gl"/>`;
    const nx = Math.min(big ? 8 : 4, pts.length);
    for (let i = 0; i < nx; i++) { const p = pts[nx === 1 ? 0 : Math.round(i * (pts.length - 1) / (nx - 1))]; s += `<text x="${X(p.d)}" y="${H - 5}" text-anchor="${i === 0 && nx > 1 ? 'start' : i === nx - 1 && nx > 1 ? 'end' : 'middle'}">${md(p.d)}</text>`; }
    s += `<line id="cx" y1="${PT}" y2="${bot}" class="ln" stroke-width="1" stroke-dasharray="3 3" visibility="hidden"/><circle id="cd" r="5" class="ring" stroke-width="2.5" visibility="hidden"/>`;
    s += `<rect id="hit" x="${PL}" y="${PT}" width="${pw}" height="${H - PT - XL}" fill="transparent"/></svg>`;
    box.innerHTML = s + `<div class="legend"><span><i></i>평균가(원/${unit})</span>${yp.length ? '<span><i class="ly"></i>작년 같은 날</span>' : ''}<span><i class="lb"></i>출하량</span><span>그래프에 손·마우스를 대면 그날 값이 위 카드에 나옵니다.</span></div>`;
    const svg = box.querySelector('svg'), hit = $('#hit');
    function at(ev) {
      const r = svg.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width * w;
      let bi = 0, bd = 1e18; pts.forEach((p, i) => { const dd = Math.abs(X(p.d) - x); if (dd < bd) { bd = dd; bi = i; } });
      const p = pts[bi], cx = $('#cx'), cd = $('#cd');
      cx.setAttribute('x1', X(p.d)); cx.setAttribute('x2', X(p.d)); cd.setAttribute('cx', X(p.d)); cd.setAttribute('cy', Y(p.p));
      cx.setAttribute('visibility', 'visible'); cd.setAttribute('visibility', 'visible');
      drawSum(bi);
    }
    hit.addEventListener('pointermove', at); hit.addEventListener('pointerdown', at);
    hit.addEventListener('pointerleave', () => { $('#cx').setAttribute('visibility', 'hidden'); $('#cd').setAttribute('visibility', 'hidden'); drawSum(pts.length - 1); });
  }

  /* 상세 요약 카드 4개: 평균가 / 최고·최저 / 출하량·금액 / 기간별 변동 */
  function drawSum(i) {
    const { pts, all, label, unit } = cur, p = pts[i], pr = pts[i - 1];
    const back = n => {
      const tg = shift(p.d, -n), lo = shift(tg, -3); const q = all.filter(x => x.d <= tg && x.d >= lo).pop();
      return q ? chgHtml(chg(p.p, q.p)) : '<span class="flat">자료 없음</span>';
    };
    $('#sum').innerHTML = `
      <div class="kpi"><p class="k">${label} · ${S.mk === 'ALL' ? '전국' : mkName(S.mk)} · ${mdw(p.d)}</p><p class="v">${W(p.p)}<small>원/${unit}</small></p><p class="s">${pr ? '직전 거래일 대비 ' + chgHtml(chg(p.p, pr.p)) : '비교할 직전 거래일 없음'}</p></div>
      <div class="kpi"><p class="k">최고가 · 최저가 (원/${unit})</p><p class="v">${p.hi != null ? W(p.hi) + '<small>최고</small>' : '–'}</p><p class="s">${p.lo != null ? '최저 ' + W(p.lo) : '시장을 고르면 최고·최저는 표시하지 않습니다'}</p></div>
      <div class="kpi"><p class="k">출하량 · 정산금액</p><p class="v">${qtext(p.q, p.u)}</p><p class="s">금액 ${amtext(p.a)}원</p></div>
      <div class="kpi"><p class="k">평균가 변동</p><p class="s">1주 전 대비 ${back(7)}</p><p class="s">1개월 전 대비 ${back(30)}</p><p class="s">1년 전 대비 ${back(365)}</p></div>`;
  }

  function drawDaily(pts) {
    const rev = pts.map((p, i) => ({ p, pr: pts[i - 1] })).reverse(), DS = 15;
    pager('#pgD', 'pgD', rev.length, DS);
    $('#dtbl tbody').innerHTML = slice(rev, 'pgD', DS).map(({ p, pr }) => {
      return `<tr><td>${mdw(p.d)}</td><td class="num">${W(p.p)}</td><td class="num${p.hi == null ? ' dash' : ''}">${p.hi == null ? '–' : W(p.hi)}</td><td class="num${p.lo == null ? ' dash' : ''}">${p.lo == null ? '–' : W(p.lo)}</td><td class="num">${qtext(p.q, p.u)}</td><td class="num">${amtext(p.a)}</td><td class="num">${pr ? chgHtml(chg(p.p, pr.p)) : '<span class="flat">–</span>'}</td></tr>`;
    }).join('');
  }

  /* 비교: 선택 기간 합계를 시장별·등급별로 나눈다 (시장 칸과 상관없이 전국 기준) */
  function drawCompare(days, ds, unit) {
    const key = S.cmp, fld = key === 'mk' ? 'm' : 'g', agg = {};
    ds.forEach(d => { const r = days[d], src = r[fld]; if (!src) return; for (const k in src) { const v = src[k]; (agg[k] = agg[k] || [0, 0]); agg[k][0] += v[0]; agg[k][1] += v[1]; } });
    const tot = Object.values(agg).reduce((s, v) => s + v[1], 0) || 1;
    const rows = Object.entries(agg).filter(e => e[1][0] > 0).sort((x, y) => y[1][1] - x[1][1]);
    $('#cmpTh').textContent = key === 'mk' ? '시장' : '등급';
    $('#cmpNote').textContent = `선택 기간 합계 · 전국 기준 · ${rows.length}곳(건) · 금액 큰 순`;
    pager('#pgC', 'pgC', rows.length, 15);
    $('#ctbl tbody').innerHTML = slice(rows, 'pgC', 15).map(([k, v]) => `<tr class="${key === 'mk' && k === S.mk ? 'me' : ''}"><td>${key === 'mk' ? mkName(k) : (k === '.' ? '등급 표시 없음' : k)}</td><td class="num">${W(v[1] / v[0])}<span class="u">원/${unit}</span></td><td class="num">${qtext(v[0], unit)}</td><td class="num">${amtext(v[1])}</td><td class="num">${(v[1] / tot * 100).toFixed(1)}%</td></tr>`).join('')
      || '<tr><td colspan="5" class="dash">이 기간에는 비교할 자료가 없습니다.</td></tr>';
    document.querySelectorAll('#cmpTabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.c === key));
  }

  async function renderDetail(items) {
    const days = await series(S.item), ds = pdates(days), pts = points(days, ds);
    const label = (items.find(o => o.id === S.item) || {}).label || '';
    const mk = S.mk === 'ALL' ? '전국' : mkName(S.mk), pdl = { 30: '최근 1개월', 90: '최근 3개월', 365: '최근 1년', all: '전체' }[S.pd];
    $('#applied').textContent = `적용 조건: ${label} · ${mk} · ${pdl} · 일별 ${pts.length}일`;
    if (!pts.length) {
      cur = null; $('#chart').innerHTML = ''; $('#sum').innerHTML = `<div class="kpi"><p class="k">${label}</p><p class="s">이 조건(시장·기간)에는 거래 자료가 없습니다. 시장이나 기간을 바꿔 보세요.</p></div>`;
      $('#btnCsv').disabled = true; $('#dtbl tbody').innerHTML = ''; $('#ctbl tbody').innerHTML = ''; $('#basis').textContent = ''; $('#csvNote').textContent = ''; $('#cmpNote').textContent = '';
      return;
    }
    $('#btnCsv').disabled = false;
    const unit = pts[pts.length - 1].u, yAll = yoyPoints(days, pts), all = points(days, Object.keys(days).sort());
    $('#chkYoy').disabled = !yAll.length;
    $('#yoyNote').textContent = yAll.length ? '' : '작년 자료는 채우는 중입니다';
    if (!yAll.length) S.yoy = false; $('#chkYoy').checked = S.yoy;
    cur = { pts, all, label, unit };
    drawChart(pts, S.yoy ? yAll : [], unit);
    drawSum(pts.length - 1);
    drawDaily(pts);
    drawCompare(days, ds, unit);
    $('#basis').textContent = `평균가 = 정산 총금액 ÷ 총 수량(가중평균). 단위는 원/${unit}.`;
    $('#csvNote').textContent = `내려받는 파일에는 위 표의 ${pts.length}일치(${pts[0].d}~${pts[pts.length - 1].d})가 들어갑니다.`;
  }

  async function render() {
    const items = bundleItems(S.bundle), emp = $('#empty');
    if (!items.length) {
      emp.hidden = false; $('#board').hidden = true;
      emp.textContent = S.bundle === 'livestock' ? '축산 시세는 준비 중입니다. 축산물품질평가원 자료를 연결하는 대로 이곳에 보여 드립니다.' : '이 분류에는 아직 보여 드릴 거래 자료가 없습니다.';
      return;
    }
    emp.hidden = true; $('#board').hidden = false;
    drawTable(items);
    await renderDetail(items);
  }

  function drawTable(items) {
    const bname = CAT.bundles.find(b => b.id === S.bundle).name;
    $('#tblTitle').textContent = `${bname} 오늘의 시세`;
    const small = S.sk === 'c' || S.sk === 'w';
    $('#tblSub').textContent = `${mdw(LAST)} 기준 전국 · 전일비는 ${PREV ? mdw(PREV) : '전일'}, 1주 전 대비는 ${WEEK ? mdw(WEEK) : '자료 없음'} 대비${small ? ' (금액 1천만 원 미만 제외)' : ''} · 품목 이름을 누르면 아래 품목 상세가 바뀝니다`;
    const all = items.map(o => {
      const n = DL[o.id], p0 = DP[o.id], w0 = DW[o.id];
      return { id: o.id, label: o.label, n, p: n ? n.a / n.q : 0, c: n && p0 ? chg(n.a / n.q, p0.a / p0.q) : null, w: n && w0 ? chg(n.a / n.q, w0.a / w0.q) : null, q: n ? n.q : 0, a: n ? n.a : 0 };
    }).filter(r => r.n);
    const rows = all.filter(r => !small || r.a >= 1e7);
    rows.sort((x, y) => ((x[S.sk] ?? -1e18) - (y[S.sk] ?? -1e18)) * S.sd);
    $('#tblCount').textContent = `${rows.length}개 품목${rows.length < all.length ? ` (전체 ${all.length}개 중)` : ''}`;
    pager('#pgT', 'pgT', rows.length, S.size);
    $('#tbl tbody').innerHTML = slice(rows, 'pgT', S.size).map(r => `<tr data-id="${r.id}"><td><button type="button" class="lnk">${r.label}</button></td>
      <td class="num">${W(r.p)}<span class="u">원/${r.n.u}</span></td><td class="num">${chgHtml(r.c)}</td><td class="num">${chgHtml(r.w)}</td><td class="num">${qtext(r.q, r.n.u)}</td><td class="num">${amtext(r.a)}</td></tr>`).join('') || '<tr><td colspan="6" class="dash">조건에 맞는 품목이 없습니다. –</td></tr>';
    document.querySelectorAll('#tbl th.sortable').forEach(th => {
      const on = th.dataset.k === S.sk, b = th.querySelector('button');
      th.classList.toggle('sorted', on); th.setAttribute('aria-sort', on ? (S.sd < 0 ? 'descending' : 'ascending') : 'none'); b.dataset.arrow = on ? (S.sd < 0 ? '▼' : '▲') : '';
    });
    drawKpis(all);
  }

  /* 묶음 요약 카드: 가장 많이 오른·내린 품목, 거래액 1위, 거래 규모 */
  function drawKpis(all) {
    const big = all.filter(r => r.a >= 1e7 && r.c != null);
    const up = big.filter(r => r.c > 0).sort((x, y) => y.c - x.c)[0], dn = big.filter(r => r.c < 0).sort((x, y) => x.c - y.c)[0], top = [...all].sort((x, y) => y.a - x.a)[0];
    const tot = all.reduce((s, r) => s + r.a, 0);
    const card = (k, r, f) => r ? `<button type="button" class="kpi" data-id="${r.id}"><p class="k">${k}</p><p class="v">${r.label}</p><p class="s">${f(r)}</p></button>` : `<div class="kpi"><p class="k">${k}</p><p class="v">–</p><p class="s">비교할 품목이 없습니다</p></div>`;
    $('#kpis').innerHTML = card('가장 많이 오른 품목(전일비)', up, r => `${chgHtml(r.c)} · ${W(r.p)}원/${r.n.u}`)
      + card('가장 많이 내린 품목(전일비)', dn, r => `${chgHtml(r.c)} · ${W(r.p)}원/${r.n.u}`)
      + card('거래 금액 1위', top, r => `${amtext(r.a)}원 · ${qtext(r.q, r.n.u)}`)
      + `<div class="kpi"><p class="k">이 분류의 하루 거래 규모</p><p class="v">${amtext(tot)}<small>원</small></p><p class="s">거래된 품목 ${all.length}개</p></div>`;
  }

  /* 이벤트 */
  const pick = id => { S.item = id; S.pgD = S.pgC = 1; $('#selItem').value = id; render(); $('#detail').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  $('#chips').addEventListener('click', e => {
    const b = e.target.closest('.chip'); if (!b) return;
    S.bundle = b.dataset.b; S.item = null; S.pgT = 1; drawChips(); drawSelects(); render();
  });
  $('#selItem').addEventListener('change', e => { S.item = e.target.value; S.pgD = S.pgC = 1; render(); });
  $('#selMk').addEventListener('change', e => { S.mk = e.target.value; S.pgD = S.pgC = 1; render(); });
  $('#selPd').addEventListener('change', e => { S.pd = e.target.value; S.pgD = S.pgC = 1; render(); });
  $('#chkYoy').addEventListener('change', e => { S.yoy = e.target.checked; render(); });
  $('#btnReset').addEventListener('click', () => { Object.assign(S, { item: null, mk: 'ALL', pd: 'all', yoy: false, sk: 'a', sd: -1, cmp: 'mk', pgT: 1, pgD: 1, pgC: 1 }); drawSelects(); render(); });
  $('#tbl thead').addEventListener('click', e => {
    const th = e.target.closest('.sortable'); if (!th) return;
    S.sd = S.sk === th.dataset.k ? -S.sd : -1; S.sk = th.dataset.k; S.pgT = 1; render();
  });
  $('#tbl tbody').addEventListener('click', e => { const tr = e.target.closest('tr'); if (tr) pick(tr.dataset.id); });
  $('#kpis').addEventListener('click', e => { const k = e.target.closest('button.kpi'); if (k) pick(k.dataset.id); });
  $('#cmpTabs').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S.cmp = b.dataset.c; S.pgC = 1; render(); });
  $('#btnCsv').addEventListener('click', () => {
    if (!cur) return;
    const mk = S.mk === 'ALL' ? '전국' : mkName(S.mk), u = cur.unit;
    const csv = `﻿날짜,평균가(원/${u}),최고가(원/${u}),최저가(원/${u}),수량(${u}),정산금액(원)\n` + cur.pts.map(p => `${p.d},${p.p.toFixed(1)},${p.hi ?? ''},${p.lo ?? ''},${p.q},${p.a}`).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `${cur.label}_${mk}.csv`; a.click(); URL.revokeObjectURL(a.href);
  });
  document.addEventListener('click', e => {
    const b = e.target.closest('.pager button'); if (!b || b.disabled) return;
    const pg = b.closest('.pager'); S[pg.dataset.key] = +b.dataset.p; render();
    pg.closest('.card').querySelector('table').scrollIntoView({ block: 'nearest' });
    const nb = document.querySelector(`#${pg.id} [aria-current]`) || document.querySelector(`#${pg.id} button`); nb && nb.focus();
  });
  $('#selSize').addEventListener('change', e => { S.size = +e.target.value; S.pgT = 1; render(); });
  $('#btnVivid').addEventListener('click', e => { const on = document.documentElement.toggleAttribute('data-vivid'); e.currentTarget.setAttribute('aria-pressed', on); });
  /* 통합 검색: 모든 묶음의 품목 이름 */
  const ALL = []; CAT.bundles.forEach(b => bundleItems(b.id).forEach(o => ALL.push({ b: b.id, id: o.id, label: o.label })));
  $('#qlist').innerHTML = ALL.map(o => `<option value="${o.label}">`).join('');
  $('#srch').addEventListener('submit', () => {
    const v = $('#q').value.trim(), hit = ALL.find(o => o.label === v) || ALL.find(o => o.label.includes(v));
    $('#qmsg').textContent = !v ? '검색할 품목 이름을 입력해 주세요.' : hit ? `${hit.label} 상세로 이동했습니다.` : `'${v}'에 해당하는 품목이 없습니다. 이름의 일부만 입력해 보세요.`;
    if (!hit) return;
    if (hit.b !== S.bundle) { S.bundle = hit.b; S.pgT = 1; drawChips(); drawSelects(); }
    pick(hit.id);
  });
  const fsz = d => { const v = Math.min(21, Math.max(17, (parseFloat(getComputedStyle(document.documentElement).fontSize) || 17) + d)); document.documentElement.style.fontSize = v + 'px'; cur && render(); };
  $('#fsUp').addEventListener('click', () => fsz(2)); $('#fsDown').addEventListener('click', () => fsz(-2));
  let rz; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => cur && render(), 150); });

  drawChips(); drawSelects(); render();
})();
