/** 학생용 화면 */
(function () {
  'use strict';
  const { $, esc, icon, mount, toast, ghost, P, tag, PHASES } = UI;
  const { WEAPONS, ITEMS, MONSTERS, TRADABLE, cardName } = Engine;
  const A = {};

  const st = { code: '', net: null, v: null, relays: 0, heard: 0, since: 0, tab: 'now', busy: false, edit: false, peek: false, bye: false, key: '' };
  const fresh = () => { st.pick = { weapon: 'dagger', fields: [], swapTo: 0 }; st.edit = false; st.peek = false; st.busy = false; };
  fresh(); st.ally = []; st.tr = { to: '', give: {}, want: {} }; st.join = '';

  async function identity() {
    try { const k = JSON.parse(localStorage.getItem('hwm-dev')); if (k && k.pub && k.priv) return k; } catch (e) { /* 새로 만든다 */ }
    const k = await Net.newKeys();
    try { localStorage.setItem('hwm-dev', JSON.stringify(k)); } catch (e) { /* 저장이 막힌 브라우저 */ }
    return k;
  }
  async function connect(code) {
    disconnect();
    st.code = code; st.since = Date.now(); st.heard = 0;
    try { sessionStorage.setItem('hwm-code', code); } catch (e) { /* 무시 */ }
    draw();
    const net = st.net = new Net.Client(code, await identity(), {
      status: n => { st.relays = n; draw(); },
      heard: t => { st.heard = t; draw(); },
      bye: () => { st.bye = true; draw(); },
      view: v => { if (st.net === net) onView(v); },
    });
    await net.start();
    if (st.net !== net) net.close();
  }
  function disconnect() { if (st.net) { st.net.close(); st.net = null; } st.code = ''; st.v = null; st.bye = false; fresh(); }
  const wake = () => { if (st.net && document.visibilityState === 'visible') st.net.wake(); }; // 화면을 다시 켰을 때
  document.addEventListener('visibilitychange', wake); window.addEventListener('pageshow', wake); window.addEventListener('online', wake);
  function onView(v) {
    const key = [v.pub.game, v.pub.phase, v.pub.round, v.me ? v.me.id : ''].join();
    if (key !== st.key) {
      st.key = key; fresh(); st.tab = 'now';
      if (v.pub.phase === 'lobby') { st.ally = []; st.tr = { to: '', give: {}, want: {} }; }
      if (v.me && (v.pub.phase === 'pick' || v.pub.phase === 'transfer') && navigator.vibrate) try { navigator.vibrate(120); } catch (e) { /* 무시 */ }
    }
    st.v = v; st.bye = false; st.heard = Date.now(); UI.setClock(v.pub.timer); draw();
  }
  async function send(a, ok) {
    if (st.busy) return false;
    st.busy = true; draw();
    const r = await st.net.act(a);
    st.busy = false;
    if (r && r[0] === '!') toast(r.slice(1), true); else if (r || ok) toast(r || ok);
    draw();
    return !(r && r[0] === '!');
  }

  /* ---------- 화면 ---------- */
  function draw() {
    if (location.hash !== '#student') return;
    const v = st.v;
    let h;
    if (!st.code) h = codeForm();
    else if (st.bye) h = closed();
    else if (!v) h = waiting();
    else if (!v.me) h = teamForm(v.pub);
    else h = game(v.pub, v.me);
    mount(App.app, h);
    UI.tick();
  }
  const top = t => `<header class="top"><a class="btn ghost sm" href="#">◀ 처음으로</a><h2>${t}</h2></header>`;
  const codeBox = title => `<form class="card center" data-submit="s-code"><h3>${title}</h3><input id="code" class="code" inputmode="numeric" autocomplete="off" maxlength="6" placeholder="000000" aria-label="방 코드"><button class="btn big">들어가기</button></form>`;
  const codeForm = () => `<main class="narrow">${top('방 들어가기')}${codeBox('선생님이 알려 준 방 코드 6자리')}${UI.quiz(QuizAnswers())}</main>`;
  const closed = () => `<main class="narrow">${top('방이 닫혔어요')}<section class="card center"><div class="float">${ghost(0)}</div><h3>선생님이 이 방을 닫았어요</h3><p>새 방 코드를 받았으면 아래에 넣어 주세요. 같은 방이 다시 열리면 저절로 돌아가요.</p></section>${codeBox('새 방 코드 6자리')}</main>`;
  function waiting() {
    const late = Date.now() - st.since > 12000;
    return `<main class="narrow">${top('방 ' + esc(st.code))}<section class="card center"><div class="float">${ghost(0)}</div><h3>방을 찾고 있어요…</h3>
      ${late ? `<p>${st.relays ? '방 코드가 맞는지, 선생님 화면이 켜져 있는지 확인해 주세요. 그래도 안 되면 이 화면을 새로고침해 보세요.' : '인터넷 연결이나 학교 방화벽 때문에 연결하지 못하고 있어요. 다른 와이파이나 데이터로 바꿔 보거나 선생님께 말씀드리세요.'}</p>` : '<p class="mut">조금만 기다려 주세요.</p>'}
      <button class="btn ghost" data-act="s-exit">다른 코드 넣기</button></section></main>`;
  }
  function teamForm(pub) {
    const canNew = (pub.phase === 'lobby' || pub.phase === 'alliance') && pub.players.length < Engine.MAX_TEAMS;
    const p = st.join && pub.players.find(x => x.id === st.join);
    const list = pub.players.filter(x => !x.bot);
    return `<main class="narrow">${top('팀 정하기')}
      ${canNew ? `<form class="card" data-submit="s-new"><h3>새 팀 만들기</h3><label>팀 이름 <small>진짜 이름 말고 별명으로 지어요 (10자까지)</small><input id="tname" type="text" maxlength="10" autocomplete="off"></label><label>팀 비밀번호 <small>숫자 4자리. 다시 들어올 때 필요해요!</small><input id="tpin" inputmode="numeric" maxlength="4" autocomplete="off"></label><button class="btn" ${st.busy ? 'disabled' : ''}>팀 만들기</button></form>` : ''}
      <section class="card"><h3>이미 있는 팀으로 들어가기</h3><p class="mut">같은 팀 친구가 먼저 만들었거나, 다시 들어올 때 골라요.</p>
      <div class="chips">${list.map(x => `<button class="chip ${st.join === x.id ? 'on' : ''}" data-act="s-sel" data-id="${x.id}">${ghost(x.av)}${esc(x.name)}</button>`).join('') || '<p class="mut">아직 만들어진 팀이 없어요.</p>'}</div>
      ${p ? `<form class="row" data-submit="s-in"><input id="jpin" inputmode="numeric" maxlength="4" placeholder="${esc(p.name)} 비밀번호 4자리" autocomplete="off" aria-label="팀 비밀번호"><button class="btn" ${st.busy ? 'disabled' : ''}>들어가기</button></form>` : ''}</section>
      <div class="row"><button class="btn ghost sm" data-act="s-exit">다른 방 코드 넣기</button></div></main>`;
  }
  function game(pub, me) {
    const ph = PHASES[pub.phase], lost = !st.relays || Date.now() - st.heard > 20000;
    const dot = n => n ? ` <b class="dot">${n}</b>` : '';
    const ask = pub.phase === 'alliance' ? me.proposals.filter(q => !q.ok.includes(me.id)).length : 0, inc = me.trades.filter(t => t.to === me.id).length;
    const p = P(pub, me.id);
    const tabs = [['now', '지금 할 일' + dot(ask)], ['bag', '가방' + dot(inc)], ['board', '현황'], ['rules', '규칙']];
    return `<header class="sbar"><div class="me">${ghost(p.av)}<div><b>${esc(p.name)}</b><span>${icon('heart')}${me.score}점</span></div></div>
      <div class="ph"><small>${pub.round ? pub.round + '라운드' : '준비'}</small><b>${ph[0]}</b></div><span class="timer" data-timer hidden></span></header>
      ${lost ? '<p class="lost">선생님 화면과 연결이 끊겼어요. 다시 연결하는 중… <button class="link" data-act="s-out">방 나가기</button></p>' : ''}
      <main class="narrow game">${st.tab === 'now' ? now(pub, me) : st.tab === 'bag' ? bag(pub, me) : st.tab === 'board' ? UI.card('승점', UI.scores(pub, me.id)) + (pub.order.length ? UI.card('공격 순서', UI.order(pub, me.id)) : '') + UI.card('쓰러진 몬스터', UI.kills(pub)) + UI.card('기록', UI.logs(pub)) + OUT : UI.rules() + UI.quiz(QuizAnswers())}</main>
      <nav class="tabs">${tabs.map(t => `<button data-act="s-tab" data-t="${t[0]}" class="${st.tab === t[0] ? 'on' : ''}">${t[1]}</button>`).join('')}</nav>`;
  }
  const dis = () => st.busy ? 'disabled' : '';
  /** 태블릿·노트북처럼 넓은 화면에서는 두 줄로, 휴대폰에서는 위아래로 놓인다 */
  const cols = (main, side) => `<div class="col">${main}</div><aside class="col">${side}</aside>`;
  const arena = pub => `${UI.fields(pub)}${UI.queue(pub)}`;
  const OUT = '<div class="row"><button class="btn ghost sm" data-act="s-out">이 방에서 나가기</button></div>';

  /* 추리 메모: 몬스터마다 짐작한 남은 체력을 적어 둔다. 이 기기에만 저장된다. */
  let M = { key: '', hp: {} };
  const guess = m => m in M.hp ? M.hp[m] : MONSTERS[m].hp;
  function memo(pub) {
    const key = st.code + '-' + pub.game;
    if (M.key !== key) { try { M = JSON.parse(localStorage.getItem('hwm-memo')) || {}; } catch (e) { M = {}; } if (M.key !== key) M = { key, hp: {} }; }
    const btn = (m, d) => `<button class="mini" data-act="s-memo" data-m="${m}" data-d="${d}" ${d < 0 ? guess(m) <= 0 ? 'disabled' : '' : guess(m) >= MONSTERS[m].hp ? 'disabled' : ''} aria-label="${MONSTERS[m].name} ${d}">${d > 0 ? '+' + d : '−' + -d}</button>`;
    return UI.card('추리 메모', `<p class="mut">남은 체력은 비밀! 얼마나 남았을지 짐작해서 적어 두세요. 이 기기에서만 보여요.</p>${pub.fields.map((m, f) => m ? `<div class="step memo"><span><small>전장 ${f + 1}</small>${MONSTERS[m].name}</span>${btn(m, -3)}${btn(m, -1)}<b>${guess(m)}</b>${btn(m, 1)}</div>` : '').join('')}`);
  }

  function now(pub, me) {
    const ally = pub.alliances.find(a => a.includes(me.id));
    switch (pub.phase) {
      case 'lobby':
        return UI.card('팀이 모이고 있어요', `<p>선생님이 시작할 때까지 기다려 주세요. 같은 팀 친구는 <b>이미 있는 팀으로 들어가기</b>에서 우리 팀을 고르고 비밀번호(<b>${me.pin}</b>)를 넣으면 돼요.</p>${UI.scores(pub, me.id)}<button class="btn ghost sm" data-act="s-leave">다른 팀으로 바꾸기</button>`) + UI.quiz(QuizAnswers());
      case 'alliance': return alliance(pub, me, ally);
      case 'transfer': {
        const others = ally ? ally.filter(x => x !== me.id) : [];
        const sc = me.cards.scouter, last = me.scouts.filter(s => s.r === pub.round);
        return cols((ally ? UI.card('동맹에게 승점 주기', me.score > 1 ? `<form data-submit="s-give"><div class="chips">${others.map((o, i) => `<label class="chip"><input type="radio" id="to-${o}" name="to" value="${o}" ${i ? '' : 'checked'}>${ghost(P(pub, o).av)}${esc(P(pub, o).name)} ${P(pub, o).score}점</label>`).join('')}</div><div class="row"><input id="giveN" type="number" min="1" max="${me.score - 1}" value="1" aria-label="줄 승점"> 점 <button class="btn" ${dis()}>주기</button></div><p class="mut">지금 ${me.score}점이라 ${me.score - 1}점까지 줄 수 있어요. 안 줘도 괜찮아요.</p></form>` : '<p>1점은 남겨야 해서 지금은 줄 수 없어요.</p>') : UI.card('솔로는 쉬어 가는 시간', '<p>승점은 같은 동맹끼리만 넘겨줄 수 있어요. 이번 라운드 작전을 세워 보세요!</p>'))
          + (sc ? UI.card('스카우터', `<p>${icon('scouter')} ${sc}개 있어요. 지금 쓰면 전장 몬스터들의 남은 체력을 볼 수 있어요.</p><button class="btn" data-act="s-scout" ${dis()}>지금 쓰기</button>`) : '')
          + last.map(scoutCard).join('') + arena(pub), memo(pub));
      }
      case 'order':
        return cols(UI.card('이번 라운드 공격 순서', `${pub.tie ? `<p class="note">${pub.round === 1 ? '승점이 같은 팀은 공을 뽑아서 정했어요!' : '승점이 같은 팀은 지난 라운드에 먼저 공격한 팀이 뒤로 갔어요.'}</p>` : ''}${UI.order(pub, me.id)}`) + arena(pub), memo(pub));
      case 'pick': return pick(pub, me);
      case 'attack': {
        const i = pub.order.indexOf(me.id), over = pub.turn >= pub.order.length;
        return cols(UI.card(over ? '이번 라운드 공격 끝!' : i === pub.turn ? '다음은 우리 팀 차례!' : i < pub.turn ? '우리 팀 공격이 끝났어요' : `우리 팀은 ${i + 1}번째로 공격해요`, UI.lastText(pub) || '<p>곧 공격이 시작돼요. 두근두근!</p>') + arena(pub), memo(pub) + UI.card(pub.swapped ? '공격 순서 (바뀌었어요!)' : '공격 순서', UI.order(pub, me.id)));
      }
      default: return UI.card('최종 결과', UI.result(pub) + '<p class="mut">선생님이 같은 팀으로 다시 시작하면 이 화면이 저절로 바뀌어요.</p>' + OUT) + (pub.replay ? UI.card('이제 공개! 모든 공격 기록', UI.replay(pub.replay)) : '') + UI.card('쓰러진 몬스터', UI.kills(pub));
    }
  }
  function alliance(pub, me, ally) {
    if (ally) return UI.card('동맹이 맺어졌어요!', `<div class="allyrow">${ally.map(a => tag(pub, a)).join(icon('chain'))}</div><p>끝까지 함께해요. 게임이 끝나면 승점을 더해서 똑같이 나눠요.</p>`) + UI.card('모든 팀', UI.scores(pub, me.id));
    const free = pub.players.filter(p => p.id !== me.id && !p.bot && !pub.alliances.some(a => a.includes(p.id)));
    st.ally = st.ally.filter(x => free.some(f => f.id === x));
    const inc = me.proposals.filter(q => !q.ok.includes(me.id)), mine = me.proposals.filter(q => q.ok.includes(me.id));
    return inc.map(q => UI.card('동맹 제안이 왔어요', `<div class="allyrow">${q.members.map(m => tag(pub, m)).join(icon('chain'))}</div><p class="mut">받아들이면 바꾸거나 취소할 수 없어요.</p><div class="row"><button class="btn" data-act="s-ans" data-id="${q.id}" data-v="1" ${dis()}>받아들이기</button><button class="btn ghost" data-act="s-ans" data-id="${q.id}" data-v="" ${dis()}>거절</button></div>`)).join('')
      + mine.map(q => UI.card('대답을 기다리는 제안', `<div class="allyrow">${q.members.map(m => tag(pub, m, q.ok.includes(m) ? '' : 'wait')).join(icon('chain'))}</div><button class="btn ghost sm" data-act="s-ans" data-id="${q.id}" data-v="" ${dis()}>제안 취소</button>`)).join('')
      + UI.card('동맹 제안하기', `<p>함께할 팀을 1~2팀 고르세요. 모두 받아들이면 동맹이 돼요. 시간이 끝날 때까지 동맹이 없으면 솔로로 시작해요.</p><div class="chips">${free.map(p => `<button class="chip ${st.ally.includes(p.id) ? 'on' : ''}" data-act="s-ally" data-id="${p.id}">${ghost(p.av)}${esc(p.name)}</button>`).join('') || '<p class="mut">제안할 수 있는 팀이 없어요.</p>'}</div><button class="btn" data-act="s-propose" ${st.ally.length && !st.busy ? '' : 'disabled'}>제안 보내기</button>`)
      + UI.card('모든 팀', UI.scores(pub, me.id));
  }
  const pickText = (pub, k) => `${icon(k.weapon)} <b>${WEAPONS[k.weapon].name}</b> → 전장 ${k.fields.map(f => f + 1).join('번, ')}번${k.swapTo ? ` · ${icon('swap')} ${k.swapTo}번째로` : ''}`;
  function pick(pub, me) {
    const side = memo(pub) + UI.card('공격 순서', UI.order(pub, me.id));
    if (me.pick && !st.edit) return cols(UI.card('제출했어요!', `<p>${st.peek ? pickText(pub, me.pick) : `${icon('lock')} 옆 친구가 못 보게 가려 뒀어요.`}</p><div class="row"><button class="btn ghost" data-act="s-peek">${st.peek ? '가리기' : '내가 낸 것 보기'}</button><button class="btn" data-act="s-edit">다시 고르기</button></div>`) + arena(pub), side);
    const k = st.pick, two = k.weapon === 'dual';
    k.fields = k.fields.filter(f => pub.fields[f]);
    if (k.weapon !== 'dagger' && !me.cards[k.weapon]) k.weapon = 'dagger';
    const ready = k.fields.length >= 1;
    return cols(`<section class="card"><h3>① 어떤 무기를 쓸까?</h3><div class="wpick">${Object.keys(WEAPONS).map(w => { const n = w === 'dagger' ? 1 : me.cards[w]; return n ? `<button class="wp ${k.weapon === w ? 'on' : ''}" data-act="s-w" data-w="${w}">${icon(w)}<b>${WEAPONS[w].name}</b><i>${WEAPONS[w].atk}</i>${w === 'dagger' ? '' : `<em>${n}장</em>`}</button>` : ''; }).join('')}</div><p class="note">${WEAPONS[k.weapon].desc}</p></section>
      <h3 class="onbg">② 어느 전장을 공격할까?${two ? ' <small>1곳(4) 또는 2곳(2씩)</small>' : ''}</h3>
      <div class="fields">${pub.fields.map((m, f) => UI.fieldCard(f, m, k.fields.includes(f) ? `<span class="picked">${icon(k.weapon)}</span>` : '', k.fields.includes(f) ? 'on' : '', m ? `data-act="s-f" data-f="${f}"` : '')).join('')}</div>
      ${me.cards.swap ? UI.card(`${icon('swap')} 순서 바꾸기 쓰기`, `<div class="chips"><button class="chip ${k.swapTo ? '' : 'on'}" data-act="s-swap" data-n="0">안 쓰기</button>${pub.order.map((_, i) => `<button class="chip ${k.swapTo === i + 1 ? 'on' : ''}" data-act="s-swap" data-n="${i + 1}">${i + 1}번째</button>`).join('')}</div>`) : ''}
      <button class="btn big wide" data-act="s-pick" ${ready && !st.busy ? '' : 'disabled'}>${st.busy ? '보내는 중…' : ready ? '몰래 제출하기' : '전장을 골라 주세요'}</button>
      ${UI.queue(pub)}`, side);
  }
  const scoutCard = s => UI.card(`${icon('scouter')} ${s.r}라운드 스카우터 결과`, `<div class="scout">${s.hp.map((m, f) => `<div><small>전장 ${f + 1}</small>${m ? `<b>${MONSTERS[m.mid].name}</b><span>${m.hp} / ${MONSTERS[m.mid].hp}</span>` : '빈칸'}</div>`).join('')}</div>`);

  function bag(pub, me) {
    const own = Object.keys(WEAPONS).filter(w => w !== 'dagger' && me.cards[w] > 0);
    const active = ['transfer', 'order', 'pick', 'attack'].includes(pub.phase), T = st.tr;
    const others = pub.players.filter(p => p.id !== me.id && !p.bot);
    if (!others.some(o => o.id === T.to)) T.to = '';
    const av = c => me.cards[c] - (me.pick && me.pick.weapon === c ? 1 : 0) - (c === 'swap' && me.pick && me.pick.swapTo ? 1 : 0);
    const step = (side, c, max) => { const n = Math.min(T[side][c] || 0, max); T[side][c] = n; return max ? `<div class="step">${icon(c)}<span>${cardName(c)}</span><button class="mini" data-act="s-step" data-s="${side}" data-c="${c}" data-d="-1" aria-label="${cardName(c)} 빼기">−</button><b>${n}</b><button class="mini" data-act="s-step" data-s="${side}" data-c="${c}" data-d="1" ${n >= max ? 'disabled' : ''} aria-label="${cardName(c)} 더하기">＋</button></div>` : ''; };
    const bagT = b => Object.keys(b).map(c => `${icon(c)}${cardName(c)} ${b[c]}`).join(' ');
    const giving = TRADABLE.map(c => step('give', c, Math.max(0, av(c)))).join('');
    const wanting = Object.values(T.want).some(Boolean);
    const deals = mine => me.trades.filter(t => (t.to === me.id) !== mine).map(t => mine ? UI.card('보낸 교환 제안', `<p>${tag(pub, t.to)} 줄 것: ${bagT(t.give)} / 받을 것: ${bagT(t.want)}</p><button class="btn ghost sm" data-act="s-tans" data-id="${t.id}" data-v="" ${dis()}>취소</button>`)
      : UI.card('교환 제안이 왔어요', `<p>${tag(pub, t.from)}</p><p>받을 것: ${bagT(t.give)}</p><p>줄 것: ${bagT(t.want)}</p><div class="row"><button class="btn" data-act="s-tans" data-id="${t.id}" data-v="1" ${dis()}>교환하기</button><button class="btn ghost" data-act="s-tans" data-id="${t.id}" data-v="" ${dis()}>거절</button></div>`)).join('');
    return deals(false) + UI.card('내 카드', `<div class="cards"><div class="cd">${icon('dagger')}<b>단검</b><small>계속 사용</small></div>${own.map(w => `<div class="cd">${icon(w)}<b>${WEAPONS[w].name}</b><small>${me.cards[w]}장</small></div>`).join('')}${Object.keys(ITEMS).filter(i => me.cards[i]).map(i => `<div class="cd item">${icon(i)}<b>${ITEMS[i].name}</b><small>${me.cards[i]}개</small></div>`).join('')}</div>`)
      + UI.card(`${icon('piece')} 피스 ${me.piece}개`, `<p class="mut">마녀, 도깨비, 메두사, 사신을 쓰러뜨리면 얻어요. 1개로 아이템 1개를 살 수 있어요.</p>${Object.keys(ITEMS).map(i => `<div class="shop">${icon(i)}<div><b>${ITEMS[i].name}</b><small>${ITEMS[i].desc}</small></div><button class="btn sm" data-act="s-buy" data-i="${i}" ${me.piece && active && !st.busy ? '' : 'disabled'}>사기</button></div>`).join('')}`)
      + deals(true)
      + (active ? UI.card('카드 주고받기', `<p class="mut">동맹이 아닌 팀과도 할 수 있어요. 이번 공격에 낸 카드는 줄 수 없어요.</p><div class="chips">${others.map(p => `<button class="chip ${T.to === p.id ? 'on' : ''}" data-act="s-to" data-id="${p.id}">${ghost(p.av)}${esc(p.name)}</button>`).join('') || '<p class="mut">주고받을 팀이 없어요.</p>'}</div>
        ${T.to ? (giving ? `<h4>줄 카드</h4>${giving}<h4>받고 싶은 카드 <small>없으면 선물이 돼요</small></h4>${TRADABLE.map(c => step('want', c, 3)).join('')}<button class="btn" data-act="s-trade" ${Object.values(T.give).some(Boolean) && !st.busy ? '' : 'disabled'}>${wanting ? '교환 제안하기' : '선물하기'}</button>` : '<p>지금은 줄 수 있는 카드가 없어요.</p>') : ''}`) : '')
      + me.scouts.slice().reverse().map(scoutCard).join('')
      + UI.card('우리 팀만 보는 기록', `<ul class="log">${me.history.slice().reverse().map(h => `<li><i>${h.r}R</i>${icon(h.weapon)}${WEAPONS[h.weapon].name} → 전장 ${h.fields.map(f => f + 1).join('·')}${h.auto ? ' (시간 초과로 자동 선택)' : ''}</li>`).join('') || '<li class="mut">아직 공격하지 않았어요</li>'}</ul>${me.notes.length ? `<h4>받은 것과 준 것</h4><ul class="log">${me.notes.slice().reverse().map(n => `<li>${n.r ? `<i>${n.r}R</i>` : ''}${esc(n.text)}</li>`).join('')}</ul>` : ''}`);
  }

  /* ---------- 버튼 ---------- */
  Object.assign(A, {
    's-code': () => { const c = $('#code').value.trim(); if (!/^\d{6}$/.test(c)) throw new Error('방 코드는 숫자 6자리예요.'); return connect(c); },
    's-exit': () => { disconnect(); try { sessionStorage.removeItem('hwm-code'); } catch (e) { /* 무시 */ } history.replaceState(null, '', location.pathname + '#student'); draw(); },
    's-out': async () => { if (await UI.confirm('이 방에서 나갈까요?', '팀은 그대로 남아 있어요. 방 코드를 다시 넣으면 돌아올 수 있어요.', '나가기')) A['s-exit'](); },
    's-memo': b => { const m = b.dataset.m; M.hp[m] = Math.min(MONSTERS[m].hp, Math.max(0, guess(m) + Number(b.dataset.d))); try { localStorage.setItem('hwm-memo', JSON.stringify(M)); } catch (e) { /* 저장이 막힌 브라우저 */ } draw(); },
    's-sel': b => { st.join = b.dataset.id; draw(); const i = $('#jpin'); if (i) i.focus(); },
    's-new': async () => {
      const name = $('#tname').value.trim(), pin = $('#tpin').value.trim();
      if (!name) throw new Error('팀 이름을 써 주세요.');
      if (!/^\d{4}$/.test(pin)) throw new Error('팀 비밀번호는 숫자 4자리예요.');
      await send({ t: 'new', name, pin });
    },
    's-in': async () => { await send({ t: 'in', pid: st.join, pin: $('#jpin').value.trim() }); },
    's-leave': async () => { if (await UI.confirm('다른 팀으로 바꿀까요?', '지금 팀은 그대로 남아 있어요.')) await send({ t: 'leave' }); },
    's-tab': b => { st.tab = b.dataset.t; draw(); window.scrollTo(0, 0); },
    's-ally': b => { const id = b.dataset.id; st.ally = st.ally.includes(id) ? st.ally.filter(x => x !== id) : st.ally.concat(id).slice(-2); draw(); },
    's-propose': async () => { if (await send({ t: 'propose', others: st.ally }, '제안을 보냈어요!')) { st.ally = []; draw(); } },
    's-ans': async b => {
      const yes = !!b.dataset.v, id = b.dataset.id;
      if (yes && !(await UI.confirm('이 동맹에 들어갈까요?', '한 번 맺으면 게임이 끝날 때까지 바꿀 수 없어요.', '받아들이기'))) return;
      await send({ t: 'ans', id, yes });
    },
    's-give': async f => {
      const to = f.querySelector('[name=to]:checked').value, n = Number($('#giveN').value), name = P(st.v.pub, to).name;
      if (await UI.confirm(`${esc(name)} 팀에게 ${n}점을 줄까요?`, '준 승점은 돌려받을 수 없을지도 몰라요.', '주기')) await send({ t: 'give', to, n }, '승점을 줬어요.');
    },
    's-scout': async () => { await send({ t: 'scout' }, '남은 체력이 보여요!'); },
    's-w': b => { st.pick.weapon = b.dataset.w; if (b.dataset.w !== 'dual') st.pick.fields = st.pick.fields.slice(0, 1); draw(); },
    's-f': b => { const f = +b.dataset.f, k = st.pick; if (k.weapon === 'dual') k.fields = k.fields.includes(f) ? k.fields.filter(x => x !== f) : k.fields.concat(f).slice(-2); else k.fields = [f]; draw(); },
    's-swap': b => { st.pick.swapTo = +b.dataset.n; draw(); },
    's-pick': async () => { if (await send({ t: 'pick', k: st.pick }, '몰래 제출했어요!')) { st.edit = false; draw(); window.scrollTo(0, 0); } },
    's-edit': () => { st.pick = Object.assign({}, st.v.me.pick); st.edit = true; draw(); },
    's-peek': () => { st.peek = !st.peek; draw(); },
    's-buy': async b => { const i = b.dataset.i; if (await UI.confirm(`피스 1개로 ${ITEMS[i].name}를 살까요?`, ITEMS[i].desc, '사기')) await send({ t: 'buy', item: i }, '아이템을 샀어요!'); },
    's-to': b => { st.tr.to = b.dataset.id; draw(); },
    's-step': b => { const s = st.tr[b.dataset.s], c = b.dataset.c; s[c] = Math.max(0, (s[c] || 0) + Number(b.dataset.d)); draw(); },
    's-trade': async () => {
      const T = st.tr, gift = !Object.values(T.want).some(Boolean), name = esc(P(st.v.pub, T.to).name);
      if (gift && !(await UI.confirm(`${name} 팀에게 그냥 줄까요?`, '받을 카드를 고르지 않아서 선물이 돼요. 바로 건너가고 취소할 수 없어요.', '선물하기'))) return;
      if (await send({ t: 'trade', to: T.to, give: T.give, want: T.want }, gift ? '선물했어요!' : '교환을 제안했어요!')) { st.tr = { to: '', give: {}, want: {} }; draw(); }
    },
    's-tans': async b => { await send({ t: 'tans', id: b.dataset.id, yes: !!b.dataset.v }); },
  });

  window.Student = {
    draw,
    enter() {
      Object.assign(App.acts, A); App.root();
      const room = new URLSearchParams(location.search).get('room');
      let saved = ''; try { saved = sessionStorage.getItem('hwm-code') || ''; } catch (e) { /* 무시 */ }
      const code = /^\d{6}$/.test(room || '') ? room : saved;
      if (st.net) draw(); else if (code) connect(code); else draw();
    },
    leave() { /* 규칙을 보러 나가도 연결은 유지한다 */ },
  };
})();
