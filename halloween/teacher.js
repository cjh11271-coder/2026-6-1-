/** 교사용 화면(게임 진행)과 전광판. 게임 상태는 모두 선생님 브라우저 안에만 있다. */
(function () {
  'use strict';
  const { $, esc, icon, mount, toast, ghost, P, tag, PHASES } = UI;
  const { WEAPONS, ITEMS, MONSTERS, TRADABLE, cardName } = Engine;
  const KEY = 'hwm-host';
  // 비밀번호는 소스에 그대로 적지 않으려고 해시로 비교한다. (강력한 보안 장치는 아니고 장난 방지용)
  const PW = '269b052dbf5cbcc5aa0ef674201fc2c3693b5382995feaca3ed2e3770666d66c';
  const A = {};
  const T = { S: null, net: null, code: '', keys: null, devices: {}, hist: [], show: false, tab: 'secret', auto: false, relays: 0, ready: false, rang: 0, big: false };
  const bc = 'BroadcastChannel' in window ? new BroadcastChannel('hwm-board') : null;
  const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } } };
  const logged = () => { try { return sessionStorage.getItem('hwm-t') === PW; } catch (e) { return T.pass; } };
  const joinUrl = code => { const u = new URL(location.href); u.hash = ''; const r = u.searchParams.get('relay'); u.search = ''; u.searchParams.set('room', code || T.code); if (r) u.searchParams.set('relay', r); return u.href; };

  /* ---------- 상태 저장·전달 ---------- */
  const dump = () => JSON.stringify({ app: 'halloween-monster', S: T.S, code: T.code, keys: T.keys, devices: T.devices });
  function pub() {
    const v = Engine.publicView(T.S, Date.now());
    v.players.forEach(p => { p.on = T.net ? T.net.online(p.id) : 0; });
    if (v.phase === 'end') v.replay = T.S.secret.filter(s => s.turn).slice(-150); // 메시지 하나는 64KB까지
    return v;
  }
  let saveWarned = false;
  function changed() {
    if (!T.S) return;
    if (!store.set(KEY, dump()) && !saveWarned) { saveWarned = true; toast('이 브라우저에는 자동 저장이 안 돼요. 백업 파일을 받아 두세요.', true); }
    UI.setClock({ total: T.S.timer.total, left: Engine.timeLeft(T.S, Date.now()), running: T.S.timer.running });
    if (T.net) T.net.push();
    board(); draw();
  }
  const board = () => { if (bc && T.S) bc.postMessage({ v: pub(), code: T.code, url: joinUrl(), next: nextLabel(), miss: missing().length }); };
  /** 되돌릴 수 있게 저장하고 상태를 바꾼다 */
  function mutate(fn) {
    const before = JSON.stringify(T.S);
    try { fn(T.S); } catch (e) { T.S = JSON.parse(before); throw e; }
    T.hist.push(before); if (T.hist.length > 30) T.hist.shift();
    changed();
  }

  /* ---------- 학생 요청 처리 ---------- */
  const api = {
    changed,
    pub() { const v = pub(); v.players.forEach(p => { delete p.on; }); return v; },
    me: pid => pid ? Engine.privateView(T.S, pid) : null,
    act(dev, a, pid, L) {
      const S = T.S;
      if (!a || typeof a !== 'object') throw new Error('알 수 없는 요청이에요.');
      if (a.t === 'new') {
        if (pid) throw new Error('이미 팀이 있어요.');
        return { pid: Engine.addPlayer(S, a.name, a.pin).id };
      }
      if (a.t === 'in') {
        const wait = Math.ceil((L.until - Date.now()) / 1000);
        if (wait > 0) throw new Error(`비밀번호를 여러 번 틀렸어요. ${wait}초 뒤에 다시 해 보세요.`);
        const p = Engine.get(S, a.pid);
        if (p.pin !== String(a.pin)) { if (++L.fails >= 5) { L.fails = 0; L.until = Date.now() + 30000; } throw new Error('팀 비밀번호가 달라요.'); }
        L.fails = 0; return { pid: p.id };
      }
      if (!pid) throw new Error('먼저 팀을 정해 주세요.');
      switch (a.t) {
        case 'leave': return { pid: null };
        case 'propose': Engine.propose(S, pid, a.others); return;
        case 'ans': Engine.answerProposal(S, pid, a.id, !!a.yes); return;
        case 'give': Engine.transfer(S, pid, a.to, a.n); return;
        case 'scout': Engine.scout(S, pid); return;
        case 'buy': Engine.buy(S, pid, a.item); return;
        case 'trade': Engine.trade(S, pid, a.to, a.give, a.want); return;
        case 'tans': return { msg: Engine.answerTrade(S, pid, a.id, !!a.yes) || (a.yes ? '교환했어요!' : '') };
        case 'pick': Engine.submitPick(S, pid, a.k); return;
        default: throw new Error('알 수 없는 요청이에요.');
      }
    },
  };

  /* ---------- 방 열기 ---------- */
  let locked = false;
  function lock() { // 교사용 화면이 두 개 열려 서로 덮어쓰는 일을 막는다
    if (locked || !navigator.locks) return Promise.resolve(true);
    return new Promise(res => { navigator.locks.request('hwm-host', { ifAvailable: true }, l => { if (!l) { res(false); return; } locked = true; res(true); return new Promise(() => {}); }); });
  }
  // 화면이 저절로 꺼지지 않게 (다른 창에 다녀오면 풀리므로 다시 건다)
  const awake = () => { if (navigator.wakeLock && document.visibilityState === 'visible' && (T.S || location.hash === '#board')) navigator.wakeLock.request('screen').catch(() => {}); };
  document.addEventListener('visibilitychange', awake);
  async function open(d) {
    if (!(await lock())) throw new Error('교사용 화면이 이미 다른 탭에서 열려 있어요. 그 탭을 쓰거나 닫아 주세요.');
    if (T.net) T.net.close();
    Object.assign(T, { S: d.S, code: d.code, keys: d.keys, devices: d.devices || {}, hist: [], relays: 0, auto: false, rang: 0 });
    const net = T.net = new Net.Host(T, api, n => { if (T.net !== net) return; T.relays = n; const r = $('#relays'); if (r) r.innerHTML = relayList(); draw(); board(); });
    changed();
    await T.net.start();
    if (!T.loop) T.loop = Net.every(1000, loop);
    awake();
  }
  const relayList = () => T.net.list().map(r => `<li>${icon(r.up ? 'o' : 'x')} <b>${esc(r.name)}</b> ${r.up ? '연결됨' : '연결 안 됨'}</li>`).join('');
  function loop() {
    if (!T.S) return;
    if (T.auto && T.S.phase === 'attack' && T.S.turn < T.S.order.length && Date.now() - T.autoAt >= 5000) { T.autoAt = Date.now(); mutate(S => Engine.next(S)); }
  }
  const parse = txt => { let d; try { d = JSON.parse(txt); } catch (e) { d = null; } return d && d.app === 'halloween-monster' && d.S && d.S.v === 1 && /^\d{6}$/.test(d.code) && d.keys ? d : null; };

  /* ---------- 진행 ---------- */
  const missing = () => T.S.phase === 'pick' ? T.S.players.filter(p => !T.S.picks[p.id]) : [];
  function nextLabel() {
    const S = T.S;
    switch (S.phase) {
      case 'lobby': return '동맹 시간 시작';
      case 'alliance': return '게임 시작 (1라운드)';
      case 'transfer': return '공격 순서 정하기';
      case 'order': return '몰래 고르기 시작';
      case 'pick': return '공격 시작!';
      case 'attack': return S.turn < S.order.length ? `다음 공격 (${S.turn + 1}/${S.order.length})` : `${S.round + 1}라운드 시작`;
      default: return '';
    }
  }
  const GUIDE = {
    lobby: '학생들에게 주소와 방 코드를 알려 주세요. 전광판을 열면 QR 코드가 크게 나와요. 팀은 최대 10개예요.',
    alliance: '학생들이 앱에서 직접 제안하고 받아들여요. 시간이 끝날 때까지 동맹이 없으면 솔로로 시작합니다. 솔로가 유리할 때도 있다고 말해 주세요.',
    transfer: '같은 동맹끼리 승점을 넘겨줄 수 있어요. 스카우터도 이때만 쓸 수 있어요.',
    order: '공격 순서를 함께 확인한 다음 고르기를 시작하세요.',
    pick: '모두 제출하면 공격을 시작하세요. 안 낸 팀은 몬스터가 있는 전장 하나를 골라 단검으로 자동 공격해요.',
    attack: '한 팀씩 공격이 진행돼요. 쓰러뜨렸을 때만 결과가 공개돼요.',
    end: '수고하셨어요! 학생 화면에 모든 공격 기록이 공개돼서 함께 복기할 수 있어요. 한 판 더 할 때는 학생들이 다시 들어올 필요가 없어요.',
  };
  async function next(fromBoard) {
    if (Date.now() - (T.nextAt || 0) < 400) return; // 실수로 두 번 눌러도 한 단계만
    const m = missing();
    if (m.length && !fromBoard && !(await UI.confirm(`아직 ${m.length}팀이 안 냈어요`, `${m.map(p => esc(p.name)).join(', ')} 팀은 무작위 전장을 단검으로 자동 공격해요.`, '공격 시작'))) return;
    T.nextAt = Date.now();
    mutate(S => Engine.next(S)); T.autoAt = Date.now();
  }

  /* ---------- 화면 ---------- */
  function draw() {
    if (location.hash !== '#teacher') return;
    mount(App.app, !logged() ? login() : T.S ? panel() : setup());
    UI.tick();
  }
  const top = t => `<header class="top"><a class="btn ghost sm" href="#">◀ 처음으로</a><h2>${t}</h2></header>`;
  const login = () => `<main class="narrow">${top('교사용')}<form class="card center" data-submit="t-login"><h3>${icon('lock')} 비밀번호</h3><input id="pw" class="code" type="password" inputmode="numeric" autocomplete="off" aria-label="교사용 비밀번호"><button class="btn big">들어가기</button></form></main>`;
  function setup() {
    const d = parse(store.get(KEY));
    return `<main class="narrow">${top('게임 준비')}
      ${d ? `<section class="card"><h3>하던 게임이 있어요</h3><p>방 코드 <b>${d.code}</b> · ${d.S.round ? d.S.round + '라운드 ' : ''}${PHASES[d.S.phase][0]} · ${d.S.players.length}팀</p><button class="btn big" data-act="t-resume">이어서 하기</button></section>` : ''}
      <form class="card" data-submit="t-create"><h3>새 게임 만들기</h3><div class="grid3">
        <label>동맹 맺기 (분)<input id="c-al" type="number" min="0" max="60" step="0.5" value="5"></label><label>승점 나누기 (분)<input id="c-tr" type="number" min="0" max="60" step="0.5" value="2"></label><label>몰래 고르기 (분)<input id="c-pk" type="number" min="0" max="60" step="0.5" value="5"></label></div>
        <p class="mut">제한 시간은 PPT에 적힌 대로예요. 0으로 하면 시계가 나오지 않아요. 시간이 끝나도 선생님이 버튼을 눌러야 넘어가요.</p><p class="note">한 판은 10팀이면 6라운드, 5팀이면 10라운드쯤 걸려요. 한 시간 수업 안에 끝내려면 승점 나누기 1분, 몰래 고르기 2분 정도로 줄여 보세요. 다 못 끝내면 다음 시간에 이어서 할 수 있어요.</p><button class="btn big">새 방 만들기</button></form>
      <section class="card"><h3>백업 파일로 이어 하기</h3><p class="mut">학교 컴퓨터가 초기화되거나 다른 컴퓨터에서 할 때 써요.</p><input type="file" id="bk" accept=".json,application/json" aria-label="백업 파일"><button class="btn ghost" data-act="t-import">불러오기</button></section></main>`;
  }
  function panel() {
    const S = T.S, v = pub(), ph = PHASES[S.phase], nl = nextLabel();
    return `<header class="tbar"><div><small>방 코드</small><b class="rc">${T.code}</b></div>
        <button class="net ${T.relays ? 'ok' : ''}" data-act="t-net" title="눌러서 연결 상태 보기">${T.relays ? `연결됨 ${T.relays}/${Net.relayCount}` : '연결 중…'}</button>
        <button class="btn sm" data-act="t-board">전광판 열기</button><button class="btn ghost sm" data-act="t-link">학생 주소 복사</button><button class="btn ghost sm" data-act="t-qr">QR 크게</button>
        <button class="btn sm ${T.show ? 'red' : 'ghost'}" data-act="t-show">${T.show ? '비밀 숨기기' : '비밀 보기'}</button></header>
      ${T.show ? '<p class="lost">지금 남은 체력과 고른 무기가 보여요. 이 화면을 TV나 빔으로 띄우지 마세요!</p>' : ''}
      <main class="tmain"><section class="card ctrl"><div class="ph"><small>${S.round ? S.round + '라운드' : '준비'}</small><h2>${ph[0]}</h2></div>
        <div class="tm"><span class="timer" data-timer hidden></span>${S.timer.total ? `<button class="btn ghost sm" data-act="t-pause">${S.timer.running ? '멈춤' : '계속'}</button><button class="btn ghost sm" data-act="t-more">+1분</button>` : ''}</div>
        <p>${GUIDE[S.phase]}</p>
        <div class="row">${nl ? `<button class="btn big" data-act="t-next">${nl} ▶</button>` : '<button class="btn big" data-act="t-again">같은 팀으로 한 판 더 ▶</button>'}<button class="btn ghost" data-act="t-undo" ${T.hist.length ? '' : 'disabled'}>되돌리기</button>
        ${S.phase === 'attack' ? `<label class="ck"><input type="checkbox" data-act="t-auto" ${T.auto ? 'checked' : ''}> 5초마다 자동으로 진행</label>` : ''}</div>
        ${S.phase === 'pick' ? `<p>제출 <b>${S.players.length - missing().length} / ${S.players.length}</b>${missing().length ? ` · 기다리는 팀: ${missing().map(p => esc(p.name)).join(', ')}` : ' · 모두 냈어요!'}</p>` : ''}
        ${S.phase === 'attack' ? `<div class="last">${UI.lastText(v)}</div>` : ''}</section>
      ${S.phase === 'end' ? UI.card('최종 결과', UI.result(v)) : ''}
      ${S.phase === 'alliance' ? allyAdmin(v) : ''}
      ${teams(v)}
      ${S.round && S.phase !== 'end' ? `<section class="card"><h3>전장</h3>${UI.fields(v, secretField)}${UI.queue(v)}</section>` : ''}
      ${S.order.length && S.phase !== 'end' ? UI.card('공격 순서', UI.order(v)) : ''}
      <section class="card"><div class="seg"><button data-act="t-tab" data-t="secret" class="${T.tab === 'secret' ? 'on' : ''}">딜러 기록 (비밀)</button><button data-act="t-tab" data-t="log" class="${T.tab === 'log' ? 'on' : ''}">공개 기록</button></div>
        ${T.tab === 'log' ? UI.logs(v) : T.show || S.phase === 'end' ? UI.replay(S.secret.slice().reverse()) : `<p class="mut">${icon('lock')} '비밀 보기'를 누르면 누가 무엇으로 공격했는지, 체력이 어떻게 바뀌었는지 볼 수 있어요.</p>`}</section>
      <section class="card"><h3>관리</h3><div class="row"><button class="btn ghost" data-act="t-backup">백업 파일 받기</button>${S.round && S.phase !== 'end' ? '<button class="btn ghost" data-act="t-finish">지금 점수로 끝내기</button><button class="btn ghost" data-act="t-again">처음부터 다시 (팀은 그대로)</button>' : ''}<button class="btn ghost" data-act="t-new">새 방 만들기</button></div><p class="mut">게임은 이 브라우저에 저장돼요. 새로고침하거나 껐다 켜도 이어서 할 수 있어요. 게임하는 동안 이 탭은 닫지 마세요.</p></section></main>`;
  }
  function secretField(f) {
    const m = T.S.fields[f], b = T.S.bombs.filter(x => x.f === f);
    if (!T.show || !m) return '';
    return `<div class="sec"><b>${m.hp} / ${MONSTERS[m.mid].hp}</b><div class="bar"><i style="width:${m.hp / MONSTERS[m.mid].hp * 100}%"></i></div>${m.poison.map(d => `<span title="${esc(P(T.S, d.by).name)}">${icon('poison')}</span>`).join('')}${m.ice.map(id => `<span title="${esc(P(T.S, id).name)}">${icon('ice')}</span>`).join('')}${b.map(x => `<span title="${esc(P(T.S, x.by).name)}">${icon('bomb')}</span>`).join('')}</div>`;
  }
  function teams(v) {
    const S = T.S, pre = S.phase === 'lobby' || S.phase === 'alliance';
    return `<section class="card wide2"><h3>팀 ${S.players.length} / ${Engine.MAX_TEAMS}</h3>${S.players.length ? `<div class="tw"><table><thead><tr><th>팀</th><th>접속</th><th>승점</th><th>비밀번호</th>${T.show ? '<th>가진 카드</th>' : ''}${T.show && (S.phase === 'pick' || S.phase === 'attack') ? '<th>고른 것</th>' : ''}<th></th></tr></thead><tbody>${S.players.map(p => {
      const g = S.alliances.findIndex(a => a.includes(p.id)), on = v.players.find(x => x.id === p.id).on, k = S.picks[p.id];
      return `<tr><td>${tag(v, p.id)}${g >= 0 ? `<span class="ally g${g}">동맹 ${g + 1}</span>` : ''}</td><td>${p.bot ? '컴퓨터' : on ? `<span class="on">${on}대</span>` : '<span class="off">없음</span>'}</td><td><b>${p.score}</b></td><td>${p.bot ? '-' : p.pin}</td>${T.show ? `<td>${icon('dagger')}${TRADABLE.filter(c => p.cards[c]).map(c => icon(c) + (p.cards[c] > 1 ? p.cards[c] : '')).join('')}${p.piece ? icon('piece') + p.piece : ''}</td>` : ''}${T.show && (S.phase === 'pick' || S.phase === 'attack') ? `<td>${k ? icon(k.weapon) + ' 전장 ' + k.fields.map(f => f + 1).join('·') + (k.swapTo ? ` ${icon('swap')}${k.swapTo}` : '') : '-'}</td>` : ''}
        <td class="ops">${S.phase === 'pick' ? `<button class="btn sm ${k ? 'ghost' : ''}" data-act="t-pick" data-id="${p.id}">${k ? '바꾸기' : '대신 내기'}</button>` : ''}<button class="btn ghost sm" data-act="t-edit" data-id="${p.id}">고치기</button>${pre ? `<button class="btn ghost sm" data-act="t-kick" data-id="${p.id}">빼기</button>` : ''}</td></tr>`;
    }).join('')}</tbody></table></div>` : '<p class="mut">아직 들어온 팀이 없어요.</p>'}
      ${pre && S.players.length < Engine.MAX_TEAMS ? '<div class="row"><button class="btn ghost sm" data-act="t-add">기기 없는 팀 추가</button><button class="btn ghost sm" data-act="t-bot">컴퓨터 팀 추가 (연습용)</button></div>' : ''}</section>`;
  }
  function allyAdmin(v) {
    const S = T.S, free = S.players.filter(p => !Engine.allyOf(S, p.id));
    return `<section class="card"><h3>동맹</h3>${S.alliances.map((a, i) => `<div class="allyrow">${a.map(m => tag(v, m)).join(icon('chain'))}<button class="btn ghost sm" data-act="t-unally" data-i="${i}">풀기</button></div>`).join('') || '<p class="mut">아직 맺어진 동맹이 없어요.</p>'}
      <h4>선생님이 직접 맺어 주기</h4><div class="chips">${free.map(p => `<label class="chip"><input type="checkbox" id="al-${p.id}" value="${p.id}" class="alck">${ghost(p.av)}${esc(p.name)}</label>`).join('')}</div><button class="btn ghost sm" data-act="t-ally">고른 팀 동맹 맺기</button></section>`;
  }
  function download() {
    const a = document.createElement('a'), d = new Date();
    a.href = URL.createObjectURL(new Blob([dump()], { type: 'application/json' }));
    a.download = `핼러윈몬스터_백업_${d.getMonth() + 1}월${d.getDate()}일_${T.code}.json`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  function qr(url) { const c = qrcode(0, 'M'); c.addData(url); c.make(); return c.createSvgTag({ cellSize: 6, margin: 12, scalable: true }); }

  Object.assign(A, {
    't-login': async () => {
      if (await Net.sha('hwmon:' + $('#pw').value) !== PW) { $('#pw').value = ''; throw new Error('비밀번호가 달라요.'); }
      T.pass = true; try { sessionStorage.setItem('hwm-t', PW); } catch (e) { /* 무시 */ }
      draw();
    },
    't-resume': () => open(parse(store.get(KEY))),
    't-create': async () => {
      const sec = id => Math.round(Math.min(60, Math.max(0, Number($(id).value) || 0)) * 60);
      if (store.get(KEY) && !(await UI.confirm('새 게임을 만들까요?', '이 브라우저에 저장된 지난 게임은 사라져요.', '새로 만들기'))) return;
      const code = String(100000 + crypto.getRandomValues(new Uint32Array(1))[0] % 900000);
      await open({ S: Engine.create({ alliance: sec('#c-al'), transfer: sec('#c-tr'), pick: sec('#c-pk') }), code, keys: await Net.newKeys(), devices: {} });
    },
    't-import': async () => {
      const f = $('#bk').files[0]; if (!f) throw new Error('백업 파일을 먼저 골라 주세요.');
      const d = parse(await f.text()); if (!d) throw new Error('핼러윈 몬스터 백업 파일이 아니에요.');
      await open(d);
    },
    't-next': () => next(),
    't-again': async () => {
      const end = T.S.phase === 'end';
      if (!(await UI.confirm(end ? '같은 팀으로 한 판 더 할까요?' : '처음부터 다시 할까요?', '팀과 연결된 기기는 그대로 두고 승점, 카드, 동맹, 몬스터를 모두 처음으로 돌려요.', end ? '한 판 더' : '처음부터'))) return;
      T.auto = false; mutate(S => Engine.rematch(S)); window.scrollTo(0, 0);
    },
    't-net': () => UI.dialog(`<h3>연결 상태</h3><p>선생님과 학생 기기가 <b>한 곳이라도 함께</b> 연결되면 게임을 할 수 있어요.</p><ul class="log" id="relays">${relayList()}</ul><p class="mut">모두 안 되면 학교 방화벽이 막은 것일 수 있어요. 다른 와이파이나 휴대폰 핫스팟으로 바꿔 보세요.</p>`, [['', '닫기']]),
    't-undo': async () => {
      if (!T.hist.length) return;
      if (!(await UI.confirm('한 단계 되돌릴까요?', '마지막으로 진행하기 전으로 돌아가요. 그 뒤에 학생들이 한 행동도 함께 취소돼요.', '되돌리기'))) return;
      T.S = JSON.parse(T.hist.pop()); T.auto = false;
      const ids = T.S.players.map(p => p.id);
      for (const d in T.devices) if (!ids.includes(T.devices[d].pid)) T.devices[d].pid = null;
      if (T.S.timer.running) { T.S.timer.endAt = Date.now() + Math.max(30000, T.S.timer.endAt - Date.now()); }
      changed();
    },
    't-auto': b => { T.auto = !T.auto; T.autoAt = Date.now() - 4000; b.checked = T.auto; setTimeout(draw); },
    't-pause': () => { const t = T.S.timer, n = Date.now(); if (t.running) { t.left = Engine.timeLeft(T.S, n); t.running = false; } else { t.endAt = n + t.left; t.running = true; } changed(); },
    't-more': () => { const t = T.S.timer, n = Date.now(); t.left = Engine.timeLeft(T.S, n) + 60000; t.endAt = n + t.left; t.total = Math.max(t.total, t.left); changed(); },
    't-show': async () => { if (!T.show && !(await UI.confirm('비밀을 볼까요?', '남은 체력, 고른 무기가 이 화면에 나와요. 학생들에게 보이는 화면이면 열지 마세요.', '보기'))) return; T.show = !T.show; draw(); },
    't-tab': b => { T.tab = b.dataset.t; draw(); },
    't-board': () => { const w = window.open(location.pathname + location.search + '#board', 'hwm-board'); if (!w) throw new Error('팝업이 막혔어요. 주소창에서 팝업을 허용해 주세요.'); },
    't-link': async () => { try { await navigator.clipboard.writeText(joinUrl()); toast('학생용 주소를 복사했어요!'); } catch (e) { await UI.dialog(`<h3>학생용 주소</h3><p class="url">${esc(joinUrl())}</p>`, [['', '닫기']]); } },
    't-qr': () => UI.dialog(`<div class="center"><div class="qr">${qr(joinUrl())}</div><p>방 코드</p><p class="rcbig">${T.code}</p></div>`, [['', '닫기']]),
    't-add': async () => {
      const r = await UI.dialog('<h3>기기 없는 팀 추가</h3><p>선생님이 대신 내 줄 팀이에요. 나중에 비밀번호로 학생 기기를 연결할 수도 있어요.</p><label>팀 이름<input id="nt" type="text" maxlength="10"></label>');
      if (r) mutate(S => Engine.addPlayer(S, $('#nt').value, String(1000 + Math.floor(Math.random() * 9000))));
    },
    't-bot': () => mutate(S => { let i = 1; while (S.players.some(p => p.name === '컴퓨터' + i)) i++; Engine.addPlayer(S, '컴퓨터' + i, '0000', true); }),
    't-kick': async b => { const p = Engine.get(T.S, b.dataset.id); if (await UI.confirm(`${esc(p.name)} 팀을 뺄까요?`, '', '빼기')) { mutate(S => Engine.removePlayer(S, p.id)); T.net.kick(p.id); changed(); } },
    't-ally': () => { const m = Array.from(document.querySelectorAll('.alck:checked')).map(x => x.value); mutate(S => Engine.formAlliance(S, m)); },
    't-unally': async b => { if (await UI.confirm('이 동맹을 풀까요?', '잘못 맺었을 때만 써 주세요.', '풀기')) mutate(S => Engine.breakAlliance(S, +b.dataset.i)); },
    't-pick': async b => {
      const S = T.S, p = Engine.get(S, b.dataset.id), ws = ['dagger'].concat(Object.keys(WEAPONS).filter(w => p.cards[w] > 0));
      const r = await UI.dialog(`<h3>${esc(p.name)} 팀 대신 내기</h3><label>무기<select id="kw">${ws.map(w => `<option value="${w}">${WEAPONS[w].name}</option>`).join('')}</select></label><p>전장</p><div class="chips">${[0, 1, 2].map(f => S.fields[f] ? `<label class="chip"><input type="checkbox" class="kf" value="${f}"> ${f + 1}번 ${MONSTERS[S.fields[f].mid].name}</label>` : '').join('')}</div>${p.cards.swap ? `<label>순서 바꾸기<select id="ks"><option value="0">안 쓰기</option>${S.order.map((_, i) => `<option value="${i + 1}">${i + 1}번째로</option>`).join('')}</select></label>` : ''}`);
      if (!r) return;
      const k = { weapon: $('#kw').value, fields: Array.from(document.querySelectorAll('.kf:checked')).map(x => +x.value), swapTo: $('#ks') ? +$('#ks').value : 0 };
      mutate(s => Engine.submitPick(s, p.id, k)); toast(p.name + ' 팀 것을 냈어요.');
    },
    't-edit': async b => {
      const p = Engine.get(T.S, b.dataset.id), was = Object.assign({ score: p.score, piece: p.piece }, p.cards);
      const num = (id, name) => `<label>${name}<input type="number" min="0" id="e-${id}" value="${was[id]}"></label>`;
      const r = await UI.dialog(`<h3>${esc(p.name)} 팀 고치기</h3><p class="mut">실수를 바로잡을 때만 써 주세요.</p><div class="grid2"><label>팀 이름<input id="e-name" type="text" maxlength="10" value="${esc(p.name)}"></label><label>비밀번호<input id="e-pin" inputmode="numeric" maxlength="4" value="${p.pin}"></label></div>${T.S.round ? `<div class="grid3">${num('score', '승점')}${num('piece', '피스')}${TRADABLE.map(c => num(c, cardName(c))).join('')}</div>` : ''}`, [['', '취소', 'ghost'], ['ok', '저장']]);
      if (!r) return;
      // 창을 열어 둔 사이 바뀐 것을 덮어쓰지 않게, 선생님이 실제로 고친 칸만 반영한다
      const val = id => { const e = $('#e-' + id), n = e ? parseInt(e.value, 10) : NaN; return n === was[id] ? undefined : n; }, cards = {};
      TRADABLE.forEach(c => { cards[c] = val(c); });
      const d = { name: $('#e-name').value, pin: $('#e-pin').value.trim(), score: val('score'), piece: val('piece'), cards };
      mutate(S => Engine.adjust(S, p.id, d));
    },
    't-backup': download,
    't-finish': async () => { if (await UI.confirm('지금 끝낼까요?', '몬스터가 남아 있어도 지금 승점으로 결과를 내요. 모든 공격 기록도 학생들에게 공개돼요.', '끝내기')) mutate(S => Engine.finish(S, true)); },
    't-new': async () => { if (await UI.confirm('새 게임을 준비할까요?', '지금 게임은 새 방을 만들기 전까지 남아 있어요. 필요하면 먼저 백업 파일을 받아 두세요.', '준비하기')) { T.net.close(); T.net = null; T.S = null; draw(); window.scrollTo(0, 0); } },
  });
  if (bc) bc.addEventListener('message', async e => {
    if (location.hash !== '#teacher' && !T.S) return;
    if (e.data.cmd === 'hello') board();
    if (e.data.cmd === 'next' && T.S) try { await next(true); } catch (err) { bc.postMessage({ err: err.message }); }
  });
  window.addEventListener('beforeunload', e => { if (T.S && T.S.phase !== 'end' && T.S.phase !== 'lobby') e.preventDefault(); });
  window.Teacher = { enter() { Object.assign(App.acts, A); App.root(); draw(); }, leave() {} };

  /* ================= 전광판 ================= */
  const B = { d: null, seen: null, sound: false, url: '', qr: '', rang: false, late: false, net: null, code: '' };
  let ac;
  function beep(notes) {
    if (!B.sound) return;
    ac = ac || new AudioContext();
    notes.forEach(([f, at, len, type]) => {
      const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + at;
      o.type = type || 'triangle'; o.frequency.setValueAtTime(f, t); g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
      o.connect(g).connect(ac.destination); o.start(t); o.stop(t + len);
    });
  }
  const SND = {
    kill: [[110, 0, .35, 'sawtooth'], [523, .25, .2], [659, .4, .2], [784, .55, .2], [1047, .7, .6]],
    miss: [[160, 0, .25, 'sawtooth'], [120, .12, .3, 'sawtooth']],
    phase: [[659, 0, .2], [880, .15, .4]], time: [[880, 0, .2], [880, .3, .2], [880, .6, .5]],
  };
  /* 다른 컴퓨터(TV에 연결된 것 등)에서 열 때: 방 코드로 들어와 공개 정보만 받는다 */
  function unwatch() { if (B.net) { B.net.close(); B.net = null; } B.code = ''; try { sessionStorage.removeItem('hwm-board'); } catch (e) { /* 무시 */ } }
  async function watch(code) {
    unwatch(); B.code = code; B.d = null; drawBoard();
    try { sessionStorage.setItem('hwm-board', code); } catch (e) { /* 무시 */ }
    const net = B.net = new Net.Client(code, await Net.newKeys(), {
      status() {}, heard() {},
      bye: () => { unwatch(); B.d = null; drawBoard(); toast('선생님이 방을 닫았어요.', true); },
      view: v => { if (B.net === net) onBoard({ v: v.pub, code, url: joinUrl(code) }); },
    });
    await net.start();
    if (B.net !== net) net.close();
  }
  const cheat = () => `<div class="cheat">${Object.keys(WEAPONS).map(w => `<span>${icon(w)}${WEAPONS[w].name}<b>${WEAPONS[w].atk}</b></span>`).join('')}<span class="seq">계산 순서 ${['ice', 'dagger', 'bomb', 'poison'].map(x => icon(x)).join('▸')}</span></div>`;
  function drawBoard() {
    if (location.hash !== '#board') return;
    const d = B.d;
    if (!d) {
      mount(App.app, `<main class="narrow">${top('전광판')}${B.code ? `<section class="card center"><h3>방 ${esc(B.code)} 찾는 중…</h3><p>교사용 화면이 켜져 있는지 확인해 주세요.</p><button class="btn ghost" data-act="b-exit">다른 코드 넣기</button></section>`
        : `<section class="card center"><h3>교사용 화면을 기다리는 중…</h3><p>교사용 화면의 <b>전광판 열기</b> 버튼을 누르면 바로 나와요.</p></section>${B.late ? '<form class="card center" data-submit="b-code"><h3>TV가 다른 컴퓨터에 연결되어 있나요?</h3><p>방 코드를 넣으면 이 컴퓨터를 전광판으로 쓸 수 있어요. 공개된 정보만 나와요.</p><input id="bcode" class="code" inputmode="numeric" autocomplete="off" maxlength="6" placeholder="000000" aria-label="방 코드"><button class="btn big">전광판 열기</button></form>' : ''}`}</main>`);
      return;
    }
    const v = d.v, ph = PHASES[v.phase];
    let main, side;
    if (v.phase === 'lobby') {
      if (B.url !== d.url) { B.url = d.url; B.qr = qr(d.url); }
      main = `<div class="join"><div class="qr">${B.qr}</div><div><p>QR 코드를 찍거나<br>학생용 메뉴에서 방 코드를 넣어요</p><div class="rcbig">${d.code}</div><p class="url">${esc(d.url.replace(/^https?:\/\//, '').replace(/\?.*/, '')).replace(/[^/]+\/?/g, '<span>$&</span><wbr>')}</p></div></div>`;
      side = UI.card(`들어온 팀 ${v.players.length}`, UI.scores(v));
    } else if (v.phase === 'end') { main = `<div class="card grow">${UI.result(v)}</div>`; side = UI.card('쓰러진 몬스터', UI.kills(v)); } else if (v.phase === 'alliance') {
      main = `<div class="card grow"><h3>동맹을 맺을 시간!</h3>${UI.ALLY}<div class="allies">${v.alliances.map((a, i) => `<div class="allyrow g${i}">${a.map(m => tag(v, m)).join(icon('chain'))}</div>`).join('') || '<p class="mut">아직 맺어진 동맹이 없어요</p>'}</div></div>`;
      side = UI.card('모든 팀', UI.scores(v));
    } else {
      main = `${UI.fields(v)}${UI.queue(v)}${v.phase === 'attack' && v.last ? `<div class="card lastb" data-k="e${v.last.n}">${UI.lastText(v)}</div>` : `<div class="card lastb">${v.phase === 'order' && v.tie ? `<p>${v.round === 1 ? '승점이 같은 팀은 공을 뽑아서 정했어요!' : '승점이 같은 팀은 지난 라운드에 먼저 공격한 팀이 뒤로 갔어요.'}</p>` : v.phase === 'pick' ? `<p>제출한 팀 <b class="hot">${v.players.filter(p => p.done).length} / ${v.players.length}</b> · 무엇을 냈는지는 비밀!</p>` : v.phase === 'attack' ? `<p>${v.swapped ? '순서 바꾸기 때문에 공격 순서가 바뀌었어요! ' : ''}이제 공격이 시작돼요!</p>` : v.phase === 'order' ? '<p>승점이 높은 팀부터 공격해요.</p>' : '<p>같은 동맹에게만 줄 수 있고, 적어도 1점은 남겨야 해요.</p>'}${cheat()}</div>`}`;
      side = v.order.length ? UI.card('공격 순서', UI.order(v)) : UI.card('승점', UI.scores(v));
    }
    mount(App.app, `<div class="board" data-k="board"><header><span class="pill">${v.round ? v.round + '라운드' : '핼러윈 몬스터'}</span><h1>${ph[0]}</h1><p>${ph[1]}</p><span class="timer" data-timer hidden></span></header><div class="bmain">${main}</div><aside>${side}</aside><footer><button class="btn ghost sm" data-act="b-snd">${B.sound ? '소리 끄기' : '소리 켜기'}</button><button class="btn ghost sm" data-act="b-full">전체 화면</button><span class="ticker">${v.log.length ? esc(v.log[v.log.length - 1].text) : ''}</span>${d.next ? `<button class="btn" data-act="b-next">${d.next} ▶</button>` : ''}</footer></div>`);
    UI.tick();
  }
  function onBoard(d) {
    if (d.err) { toast(d.err, true); return; }
    if (!d.v) return;
    const n = d.v.last ? d.v.last.n : 0, key = d.v.phase + d.v.round;
    if (B.d) { if (n && n !== B.seen) beep(d.v.last.kills.length ? SND.kill : SND.miss); else if (key !== B.key) beep(SND.phase); }
    B.seen = n; B.key = key; B.d = d; B.at = Date.now();
    UI.setClock(d.v.timer); if (UI.leftNow() > 0) B.rang = false;
    drawBoard();
  }
  const BA = {
    'b-code': () => { const c = $('#bcode').value.trim(); if (!/^\d{6}$/.test(c)) throw new Error('방 코드는 숫자 6자리예요.'); return watch(c); },
    'b-exit': () => { unwatch(); drawBoard(); },
    'b-snd': () => { B.sound = !B.sound; beep(SND.phase); drawBoard(); },
    'b-full': () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen(); },
    'b-next': async () => { if (B.d.miss && !(await UI.confirm(`아직 ${B.d.miss}팀이 안 냈어요`, '안 낸 팀은 무작위 전장을 단검으로 자동 공격해요.', '공격 시작'))) return; bc.postMessage({ cmd: 'next' }); },
  };
  window.Board = {
    enter() {
      Object.assign(App.acts, BA); App.root(); B.late = !bc; drawBoard(); awake();
      let saved = ''; try { saved = sessionStorage.getItem('hwm-board') || ''; } catch (e) { /* 무시 */ }
      if (/^\d{6}$/.test(saved) && !B.net) watch(saved);
      setTimeout(() => { B.late = true; drawBoard(); }, 1200);
      if (!B.on) {
        B.on = e => { if (location.hash === '#board' && !B.net) onBoard(e.data); }; if (bc) bc.addEventListener('message', B.on);
        // 발표용 리모컨이나 화살표 키로 공격을 한 팀씩 넘긴다
        document.addEventListener('keydown', e => { if (location.hash === '#board' && (e.key === 'PageDown' || e.key === 'ArrowRight') && !e.repeat && B.d && B.d.next && B.d.v.phase === 'attack') { e.preventDefault(); BA['b-next'](); } });
        setInterval(() => { if (location.hash === '#board' && B.d && B.d.v.timer.running && !B.rang && UI.leftNow() <= 0) { B.rang = true; beep(SND.time); } }, 500);
      }
      if (bc) bc.postMessage({ cmd: 'hello' });
    },
    leave() { if (B.net) { B.net.close(); B.net = null; B.d = null; B.code = ''; } },
  };
})();
