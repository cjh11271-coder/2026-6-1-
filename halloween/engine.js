/**
 * 핼러윈 몬스터 규칙 엔진 (화면·통신과 분리된 순수 로직)
 * 모든 함수는 게임 상태 S(그냥 JSON 객체)를 받아서 바꾼다.
 * 규칙에 어긋나는 행동은 학생에게 그대로 보여 줄 수 있는 문장으로 Error를 던진다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Engine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MONSTERS = [null,
    { name: '잭오랜턴', hp: 5, loot: ['poison'] },
    { name: '나무 괴물', hp: 9, loot: ['grenade', 'dual'] },
    { name: '마녀', hp: 15, loot: ['bomb', 'piece'] },
    { name: '드라큘라', hp: 10, loot: ['ice', 'dual'] },
    { name: '늑대인간', hp: 5, loot: ['grenade'] },
    { name: '미라유령', hp: 7, loot: ['grenade', 'poison'] },
    { name: '프랑켄슈타인', hp: 9, loot: ['bomb', 'dual'] },
    { name: '좀비', hp: 13, loot: ['ice', 'grenade'] },
    { name: '가고일', hp: 9, loot: ['bomb'] },
    { name: '삐에로', hp: 12, loot: ['grenade', 'grenade'] },
    { name: '도깨비', hp: 18, loot: ['grenade', 'piece'] },
    { name: '메두사', hp: 15, loot: ['piece'] },
    { name: '사신', hp: 20, loot: ['piece', 'piece'] },
  ];
  const WEAPONS = {
    dagger: { name: '단검', atk: 3, desc: '기본 무기! 계속 쓸 수 있어요' },
    dual: { name: '쌍검', atk: 4, desc: '두 전장을 2씩 공격해도 돼요' },
    grenade: { name: '수류탄', atk: 6, desc: '한 방에 큰 피해를 줘요' },
    poison: { name: '독', atk: 1, desc: '모든 차례마다 1씩 더 깎아요' },
    ice: { name: '얼음', atk: 3, desc: '내 다음 차례까지 피해를 막아요' },
    bomb: { name: '시한폭탄', atk: 10, desc: '다음 라운드 내 차례에 터져요' },
  };
  const ITEMS = {
    scouter: { name: '스카우터', desc: '1단계(승점 나누기)에 전장 몬스터들의 남은 체력을 봐요' },
    swap: { name: '순서 바꾸기', desc: '3단계(몰래 고르기)에 내 공격 순서를 원하는 자리로 옮겨요' },
  };
  const TRADABLE = ['dual', 'grenade', 'poison', 'ice', 'bomb', 'scouter', 'swap'];
  const cardName = c => c === 'piece' ? '피스' : (WEAPONS[c] || ITEMS[c]).name;
  const MAX_TEAMS = 10;
  const START_SCORE = 5;
  const PLAYING = ['transfer', 'order', 'pick', 'attack'];

  const fail = msg => { throw new Error(msg); };
  const rnd = n => Math.floor(Math.random() * n);
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  function shuffle(a) {
    a = a.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  // 받침에 따라 조사 고르기: josa('마녀','을/를') → '마녀를'
  function josa(word, pair) {
    const [a, b] = pair.split('/');
    const code = word.charCodeAt(word.length - 1) - 0xAC00;
    if (code < 0 || code > 11171) return word + a + '(' + b + ')';
    return word + (code % 28 ? a : b);
  }

  /* ---------- 상태 만들기 ---------- */
  function create(cfg) {
    return {
      v: 1, game: 1, phase: 'lobby', round: 0, seq: 0,
      cfg: Object.assign({ alliance: 300, transfer: 120, pick: 300 }, cfg || {}),
      players: [], alliances: [], proposals: [], trades: [],
      fields: [null, null, null], bombs: [], queue: [], kills: [],
      order: [], prevOrder: [], tie: false, picks: {}, turn: 0,
      log: [], secret: [], last: null, result: null,
      timer: { total: 0, left: 0, endAt: 0, running: false },
    };
  }
  const get = (S, pid) => S.players.find(p => p.id === pid) || fail('팀을 찾을 수 없어요.');
  const allyOf = (S, pid) => S.alliances.find(a => a.includes(pid)) || null;
  const log = (S, text, type) => { S.log.push({ r: S.round, text, type: type || '' }); if (S.log.length > 200) S.log.shift(); };
  const nextId = S => 'x' + (++S.seq);

  /** 팀 이름과 비밀번호 확인. 다듬은 이름을 돌려준다. */
  function checkTeam(S, name, pin, self) {
    name = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 10).trim();
    if (!name) fail('팀 이름을 써 주세요.');
    if (!/^\d{4}$/.test(pin)) fail('팀 비밀번호는 숫자 4자리예요.');
    if (S.players.some(p => p.id !== self && p.name === name)) fail('이미 있는 팀 이름이에요.');
    return name;
  }
  function newTeam(id, name, pin, av, bot) {
    const p = { id, name, pin, av, bot, score: START_SCORE, piece: 0, cards: {}, scouts: [], history: [], notes: [] };
    TRADABLE.forEach(c => { p.cards[c] = 0; });
    return p;
  }
  function addPlayer(S, name, pin, bot) {
    if (S.phase !== 'lobby' && S.phase !== 'alliance') fail('게임이 이미 시작돼서 새 팀을 만들 수 없어요.');
    if (S.players.length >= MAX_TEAMS) fail('팀이 꽉 찼어요. (최대 ' + MAX_TEAMS + '팀)');
    pin = String(pin || ''); name = checkTeam(S, name, pin);
    const used = S.players.map(p => p.av);
    let av = 0; while (used.includes(av)) av++;
    const p = newTeam('p' + (++S.seq), name, pin, av, !!bot);
    S.players.push(p);
    return p;
  }
  /** 팀은 그대로 두고 처음부터 다시 (연습 게임 뒤 진짜 게임, 한 판 더) */
  function rematch(S) {
    const N = create(S.cfg);
    N.seq = S.seq; N.game = (S.game || 1) + 1;
    N.players = S.players.map(p => newTeam(p.id, p.name, p.pin, p.av, p.bot));
    Object.keys(S).forEach(k => { delete S[k]; });
    Object.assign(S, N);
  }
  function removePlayer(S, pid) {
    if (S.phase !== 'lobby' && S.phase !== 'alliance') fail('게임이 시작된 뒤에는 팀을 뺄 수 없어요.');
    if (allyOf(S, pid)) fail('동맹을 먼저 풀어 주세요.');
    S.players = S.players.filter(p => p.id !== pid);
    S.proposals = S.proposals.filter(q => !q.members.includes(pid));
  }

  /* ---------- 동맹 ---------- */
  function checkAlliance(S, members) {
    if (S.phase !== 'alliance') fail('동맹은 게임 시작 전 동맹 시간에만 맺을 수 있어요.');
    if (new Set(members).size !== members.length || members.length < 2 || members.length > 3) fail('동맹은 2~3팀이 함께 맺어요.');
    members.forEach(m => { get(S, m); if (allyOf(S, m)) fail(get(S, m).name + ' 팀은 이미 동맹이 있어요.'); });
  }
  function formAlliance(S, members) {
    checkAlliance(S, members);
    S.alliances.push(members.slice());
    S.proposals = S.proposals.filter(q => !q.members.some(m => members.includes(m)));
    log(S, members.map(m => get(S, m).name).join(' · ') + ' 동맹 결성!', 'ally');
  }
  function propose(S, pid, others) {
    if (!Array.isArray(others)) fail('함께할 팀을 골라 주세요.');
    const members = [pid].concat(others);
    checkAlliance(S, members);
    S.proposals = S.proposals.filter(q => q.by !== pid);
    S.proposals.push({ id: nextId(S), by: pid, members, ok: [pid] });
  }
  function answerProposal(S, pid, id, yes) {
    const q = S.proposals.find(x => x.id === id && x.members.includes(pid)) || fail('사라진 제안이에요.');
    if (!yes) { S.proposals = S.proposals.filter(x => x !== q); return; }
    checkAlliance(S, q.members);
    if (!q.ok.includes(pid)) q.ok.push(pid);
    if (q.ok.length === q.members.length) formAlliance(S, q.members);
  }
  function breakAlliance(S, idx) { // 선생님이 실수를 고칠 때만
    if (S.phase !== 'alliance') fail('동맹 시간에만 고칠 수 있어요.');
    S.alliances.splice(idx, 1);
  }

  /* ---------- 단계 진행 ---------- */
  function setTimer(S, sec, now) {
    S.timer = { total: sec * 1000, left: sec * 1000, endAt: now + sec * 1000, running: sec > 0 };
  }
  function openAlliance(S, now) {
    if (S.players.length < 2) fail('두 팀 이상 있어야 시작할 수 있어요.');
    S.phase = 'alliance'; setTimer(S, S.cfg.alliance, now);
  }
  function startGame(S, now) {
    S.proposals = [];
    S.queue = MONSTERS.map((_, i) => i).slice(1);
    for (let f = 0; f < 3; f++) refill(S, f);
    log(S, '게임 시작! 전장에 몬스터가 나타났어요.', 'info');
    startRound(S, now);
  }
  function startRound(S, now) {
    S.prevOrder = S.order; S.round++; S.phase = 'transfer'; S.picks = {}; S.turn = 0; S.order = []; S.last = null; S.tie = false;
    setTimer(S, S.cfg.transfer, now);
  }
  function computeOrder(S) {
    const ball = shuffle(S.players.map(p => p.id));
    // 동점: 1라운드는 공 뽑기, 2라운드부터는 지난 라운드에 먼저 공격한 사람이 뒤로
    const tieRank = id => S.prevOrder.length ? -S.prevOrder.indexOf(id) : ball.indexOf(id);
    const list = S.players.slice().sort((a, b) => b.score - a.score || tieRank(a.id) - tieRank(b.id));
    S.tie = list.some((p, i) => i && list[i - 1].score === p.score);
    return list.map(p => p.id);
  }
  function applySwaps(S) {
    const n = S.order.length, slots = new Array(n).fill(null);
    const users = S.order.filter(id => S.picks[id] && S.picks[id].swapTo);
    users.forEach(id => { // 같은 자리를 고르면 원래 순서가 빠른 팀 먼저, 나머지는 그다음 빈자리
      let i = S.picks[id].swapTo - 1;
      while (slots[i]) i = (i + 1) % n;
      slots[i] = id;
      get(S, id).cards.swap--; S.picks[id].swapDone = true;
    });
    const rest = S.order.filter(id => !users.includes(id));
    S.order = slots.map(x => x || rest.shift());
    return users.length;
  }
  /** 선생님의 '다음' 버튼 하나로 진행 */
  function next(S, now) {
    now = now || Date.now();
    switch (S.phase) {
      case 'lobby': return openAlliance(S, now);
      case 'alliance': return startGame(S, now);
      case 'transfer': S.order = computeOrder(S); S.phase = 'order'; setTimer(S, 0, now); return;
      case 'order': S.phase = 'pick'; setTimer(S, S.cfg.pick, now); S.players.forEach(p => { if (p.bot) botPick(S, p.id); }); return;
      case 'pick':
        S.players.forEach(p => { if (!S.picks[p.id]) S.picks[p.id] = autoPick(S); });
        S.swapped = applySwaps(S) > 0;
        S.phase = 'attack'; S.turn = 0; S.last = null; setTimer(S, 0, now);
        if (S.swapped) log(S, '순서 바꾸기 아이템 때문에 공격 순서가 바뀌었어요!', 'info');
        return;
      case 'attack': return S.turn < S.order.length ? step(S) : startRound(S, now);
      default: fail('게임이 끝났어요.');
    }
  }
  const openFields = S => [0, 1, 2].filter(f => S.fields[f]);
  function autoPick(S) { const o = openFields(S); return { weapon: 'dagger', fields: [o[rnd(o.length)]], swapTo: 0, auto: true }; }
  function botPick(S, pid) {
    const p = get(S, pid), o = openFields(S);
    const opts = ['dagger', 'dagger'].concat(Object.keys(WEAPONS).filter(w => p.cards[w] > 0));
    submitPick(S, pid, { weapon: opts[rnd(opts.length)], fields: [o[rnd(o.length)]] });
  }

  /* ---------- 1단계: 승점 나누기 ---------- */
  function transfer(S, from, to, n) {
    if (S.phase !== 'transfer') fail('승점은 1단계(승점 나누기)에만 넘겨줄 수 있어요.');
    const a = allyOf(S, from);
    if (from === to || !a || !a.includes(to)) fail('같은 동맹에게만 승점을 줄 수 있어요.');
    if (!Number.isInteger(n) || n < 1) fail('몇 점을 줄지 골라 주세요.');
    const p = get(S, from), q = get(S, to);
    if (p.score - n < 1) fail('적어도 1점은 남겨야 해요.');
    p.score -= n; q.score += n;
    note(S, p, q.name + '에게 ' + n + '점을 줬어요.'); note(S, q, p.name + '에게 ' + n + '점을 받았어요.');
    S.secret.push({ r: S.round, text: p.name + ' → ' + q.name + ' 승점 ' + n + '점' });
  }
  const note = (S, p, text) => { p.notes.push({ r: S.round, text }); if (p.notes.length > 40) p.notes.shift(); };

  /* ---------- 아이템·거래 ---------- */
  const reserved = (S, pid, c) => {
    const k = S.picks[pid]; if (!k) return 0;
    return (k.weapon === c ? 1 : 0) + (c === 'swap' && k.swapTo && !k.swapDone ? 1 : 0);
  };
  const avail = (S, pid, c) => (get(S, pid).cards[c] || 0) - reserved(S, pid, c);
  function needPlaying(S) { if (!PLAYING.includes(S.phase)) fail('지금은 할 수 없어요.'); }
  function buy(S, pid, item) {
    needPlaying(S);
    if (!own(ITEMS, item)) fail('없는 아이템이에요.');
    const p = get(S, pid);
    if (p.piece < 1) fail('피스가 없어요.');
    p.piece--; p.cards[item]++;
    note(S, p, '피스 1개로 ' + ITEMS[item].name + ' 구입');
    S.secret.push({ r: S.round, text: p.name + ': ' + ITEMS[item].name + ' 구입' });
  }
  function scout(S, pid) {
    if (S.phase !== 'transfer') fail('스카우터는 1단계(승점 나누기)에만 쓸 수 있어요.');
    const p = get(S, pid);
    if (avail(S, pid, 'scouter') < 1) fail('스카우터가 없어요.');
    p.cards.scouter--;
    p.scouts.push({ r: S.round, hp: S.fields.map(m => m && { mid: m.mid, hp: m.hp }) });
    note(S, p, '스카우터 사용');
    S.secret.push({ r: S.round, text: p.name + ': 스카우터 사용' });
  }
  function cleanBag(b) {
    const out = {}; let n = 0;
    TRADABLE.forEach(c => { const v = b && Number.isInteger(b[c]) && b[c] > 0 ? b[c] : 0; if (v) { out[c] = v; n += v; } });
    return { out, n };
  }
  const bagText = b => Object.keys(b).map(c => cardName(c) + ' ' + b[c] + '장').join(', ');
  const has = (S, pid, b) => Object.keys(b).every(c => avail(S, pid, c) >= b[c]);
  const move = (a, b, bag) => Object.keys(bag).forEach(c => { a.cards[c] -= bag[c]; b.cards[c] += bag[c]; });
  /** want가 비어 있으면 바로 선물, 있으면 상대가 받아들여야 교환 */
  function trade(S, from, to, giveBag, wantBag) {
    needPlaying(S);
    if (from === to) fail('다른 팀을 골라 주세요.');
    const p = get(S, from), q = get(S, to), g = cleanBag(giveBag), w = cleanBag(wantBag);
    if (!g.n && !w.n) fail('주고받을 카드를 골라 주세요.');
    if (!g.n) fail('내가 줄 카드도 골라 주세요.');
    if (!has(S, from, g.out)) fail('그 카드를 갖고 있지 않거나, 이번 공격에 내기로 했어요.');
    if (!w.n) {
      move(p, q, g.out);
      note(S, p, q.name + '에게 ' + bagText(g.out) + '을 줬어요.'); note(S, q, p.name + '에게 ' + bagText(g.out) + '을 받았어요.');
      S.secret.push({ r: S.round, text: p.name + ' → ' + q.name + ' 선물: ' + bagText(g.out) });
      return;
    }
    if (S.trades.filter(t => t.from === from).length >= 3) fail('보낸 교환 제안이 너무 많아요. 먼저 취소해 주세요.');
    S.trades.push({ id: nextId(S), from, to, give: g.out, want: w.out });
  }
  function answerTrade(S, pid, id, yes) {
    const t = S.trades.find(x => x.id === id && (x.to === pid || x.from === pid)) || fail('사라진 제안이에요.');
    if (!yes) { S.trades = S.trades.filter(x => x !== t); return; }
    if (t.to !== pid) fail('상대 팀이 답해야 해요.');
    needPlaying(S);
    if (!has(S, t.to, t.want)) fail('상대가 원하는 카드가 없거나, 이번 공격에 내기로 했어요.');
    if (!has(S, t.from, t.give)) { S.trades = S.trades.filter(x => x !== t); return '상대가 그 카드를 이미 써서 교환이 취소됐어요.'; }
    const p = get(S, t.from), q = get(S, t.to);
    move(p, q, t.give); move(q, p, t.want);
    S.trades = S.trades.filter(x => x !== t);
    note(S, p, q.name + '와(과) 교환: ' + bagText(t.give) + ' ↔ ' + bagText(t.want));
    note(S, q, p.name + '와(과) 교환: ' + bagText(t.want) + ' ↔ ' + bagText(t.give));
    S.secret.push({ r: S.round, text: p.name + ' ↔ ' + q.name + ' 교환: ' + bagText(t.give) + ' ↔ ' + bagText(t.want) });
  }

  /* ---------- 3단계: 몰래 고르기 ---------- */
  function submitPick(S, pid, k) {
    if (S.phase !== 'pick') fail('지금은 고르는 시간이 아니에요.');
    const p = get(S, pid);
    const weapon = k && k.weapon, swapTo = (k && k.swapTo) || 0;
    if (typeof weapon !== 'string' || !own(WEAPONS, weapon)) fail('무기를 골라 주세요.');
    if (weapon !== 'dagger' && !(p.cards[weapon] > 0)) fail(WEAPONS[weapon].name + ' 카드가 없어요.');
    if (!Array.isArray(k.fields)) fail('전장을 골라 주세요.');
    const fields = Array.from(new Set(k.fields)).sort();
    if (fields.length < 1 || fields.length > (weapon === 'dual' ? 2 : 1)) fail(weapon === 'dual' ? '전장을 1곳이나 2곳 골라 주세요.' : '전장을 1곳 골라 주세요.');
    fields.forEach(f => { if (![0, 1, 2].includes(f) || !S.fields[f]) fail('몬스터가 있는 전장을 골라 주세요.'); });
    if (swapTo) {
      if (!Number.isInteger(swapTo) || swapTo < 1 || swapTo > S.order.length) fail('옮길 순서를 골라 주세요.');
      if (!(p.cards.swap > 0)) fail('순서 바꾸기 아이템이 없어요.');
    }
    S.picks[pid] = { weapon, fields, swapTo };
  }

  /* ---------- 4단계: 공격 (얼 → 무 → 폭 → 독) ---------- */
  function refill(S, f) {
    const mid = S.queue.shift();
    S.fields[f] = mid ? { mid, hp: MONSTERS[mid].hp, poison: [], ice: [] } : null;
    return mid || 0;
  }
  function step(S) {
    const pid = S.order[S.turn], p = get(S, pid), k = S.picks[pid];
    const ev = { n: ++S.seq, turn: S.turn, pid, kills: [] }, sec = [];
    const label = f => '전장' + (f + 1) + ' ' + (S.fields[f] ? MONSTERS[S.fields[f].mid].name : '빈칸');

    const hit = (f, dmg, by, src) => {
      const m = S.fields[f];
      if (!m) { sec.push(src + ': 전장' + (f + 1) + ' 빈칸이라 헛방'); return false; }
      const M = MONSTERS[m.mid];
      if (m.ice.length) { sec.push(src + ': ' + label(f) + ' 얼어 있어서 피해 0'); return false; }
      const before = m.hp; m.hp = Math.max(0, m.hp - dmg);
      sec.push(src + ': ' + label(f) + ' ' + before + ' → ' + m.hp);
      if (m.hp > 0) return false;
      const killer = get(S, by);
      killer.score += M.hp;
      M.loot.forEach(c => { if (c === 'piece') killer.piece++; else killer.cards[c]++; });
      S.kills.push({ mid: m.mid, by, r: S.round });
      const mid = m.mid, enter = refill(S, f);
      ev.kills.push({ f, mid, by, enter });
      log(S, killer.name + ' 팀이 전장 ' + (f + 1) + '의 ' + josa(M.name, '을/를') + ' 쓰러뜨렸어요! 승점 +' + M.hp + ', ' + M.loot.map(cardName).join('·'), 'kill');
      note(S, killer, M.name + ' 처치! +' + M.hp + '점, ' + M.loot.map(cardName).join('·'));
      if (enter) { log(S, '전장 ' + (f + 1) + '에 ' + MONSTERS[enter].name + ' 등장!', 'enter'); sec.push('전장' + (f + 1) + '에 ' + MONSTERS[enter].name + ' 등장'); }
      return true;
    };

    // 1. 얼음 풀기
    S.fields.forEach((m, f) => { if (m && m.ice.includes(pid)) { m.ice = m.ice.filter(x => x !== pid); sec.push(label(f) + ' 얼음 풀림'); } });

    // 2. 무기 공격
    let fresh = null;
    const w = k.weapon, W = WEAPONS[w], f0 = k.fields[0];
    if (w !== 'dagger') p.cards[w]--;
    if (w === 'bomb') { S.bombs.push({ by: pid, f: f0, r: S.round }); sec.push('시한폭탄: 전장' + (f0 + 1) + '에 설치'); }
    else if (k.fields.length === 2) k.fields.forEach(f => hit(f, 2, pid, W.name));
    else {
      const target = S.fields[f0];
      const dead = hit(f0, W.atk, pid, W.name);
      if (target && !dead) {
        if (w === 'poison') { fresh = { by: pid }; target.poison.push(fresh); }
        if (w === 'ice') target.ice.push(pid);
      }
    }
    p.history.push({ r: S.round, weapon: w, fields: k.fields, auto: !!k.auto, swapTo: k.swapTo || 0 });
    delete S.picks[pid];

    // 3. 지난 라운드에 설치한 폭탄
    const boom = S.bombs.filter(b => b.by === pid && b.r < S.round);
    S.bombs = S.bombs.filter(b => !boom.includes(b));
    boom.forEach(b => hit(b.f, WEAPONS.bomb.atk, pid, '폭탄 폭발'));

    // 4. 독 피해 (이번 차례에 막 건 독은 다음 사람 차례부터)
    S.fields.slice().forEach((m, f) => {
      if (!m) return;
      for (const d of m.poison) if (d !== fresh && hit(f, 1, d.by, '독(' + get(S, d.by).name + ')')) break;
    });

    S.turn++;
    S.last = ev;
    S.secret.push({ r: S.round, turn: S.turn, pid, text: p.name + ': ' + W.name + (k.auto ? '(자동)' : '') + ' → 전장 ' + k.fields.map(f => f + 1).join('·'), sub: sec });
    if (!S.fields.some(Boolean) && !S.queue.length) finish(S);
    return ev;
  }

  /* ---------- 게임 끝 ---------- */
  function finish(S, early) {
    S.phase = 'end'; S.trades = [];
    S.timer = { total: 0, left: 0, endAt: 0, running: false };
    const groups = S.alliances.map(a => a.slice());
    S.players.forEach(p => { if (!allyOf(S, p.id)) groups.push([p.id]); });
    const rows = groups.map(g => {
      const scores = g.map(id => get(S, id).score), sum = scores.reduce((a, b) => a + b, 0);
      return { members: g, scores, sum, final: Math.round(sum / g.length * 10) / 10 };
    }).sort((a, b) => b.final - a.final);
    rows.forEach((r, i) => { r.rank = i && rows[i - 1].final === r.final ? rows[i - 1].rank : i + 1; });
    const winners = [].concat(...rows.filter(r => r.rank === 1).map(r => r.members));
    S.result = { rows, winners, prize: Math.round(6 / winners.length * 10) / 10, early: !!early };
    log(S, '게임 끝! 승리: ' + winners.map(id => get(S, id).name).join(', '), 'end');
  }

  /* ---------- 선생님 수정 ---------- */
  function adjust(S, pid, d) {
    const p = get(S, pid);
    if (d.name !== undefined) { p.name = checkTeam(S, d.name, String(d.pin), pid); p.pin = String(d.pin); }
    if (Number.isInteger(d.score)) p.score = Math.max(0, d.score);
    if (Number.isInteger(d.piece)) p.piece = Math.max(0, d.piece);
    TRADABLE.forEach(c => { if (d.cards && Number.isInteger(d.cards[c])) p.cards[c] = Math.max(0, d.cards[c]); });
    const k = S.picks[pid]; // 이미 낸 카드가 없어졌다면 다시 고르게
    if (k && ((k.weapon !== 'dagger' && p.cards[k.weapon] < 1) || (k.swapTo && !k.swapDone && p.cards.swap < 1))) {
      if (S.phase === 'pick') delete S.picks[pid]; else S.picks[pid] = Object.assign(k, { weapon: 'dagger', fields: [k.fields[0]] });
    }
    S.secret.push({ r: S.round, text: '선생님이 ' + p.name + ' 팀 상태를 고쳤어요.' });
  }

  /* ---------- 화면에 내보낼 정보 ---------- */
  const timeLeft = (S, now) => S.timer.running ? Math.max(0, S.timer.endAt - now) : S.timer.left;
  /** 모두에게 보여도 되는 것만. 남은 체력·고른 무기·전장·독/얼음/폭탄 상태는 절대 넣지 않는다. */
  function publicView(S, now) {
    return {
      game: S.game || 1, phase: S.phase, round: S.round,
      timer: { total: S.timer.total, left: timeLeft(S, now), running: S.timer.running },
      fields: S.fields.map(m => m ? m.mid : 0), queue: S.queue, kills: S.kills,
      players: S.players.map(p => ({ id: p.id, name: p.name, av: p.av, score: p.score, bot: p.bot, done: S.phase === 'pick' && !!S.picks[p.id] })),
      alliances: S.alliances, order: S.order, tie: S.tie, turn: S.turn, swapped: S.phase === 'attack' && !!S.swapped,
      last: S.last, log: S.log.slice(-40), result: S.result,
    };
  }
  /** 한 팀에게만 보내는 정보 */
  function privateView(S, pid) {
    const p = S.players.find(x => x.id === pid);
    if (!p) return null;
    return {
      id: p.id, pin: p.pin, score: p.score, piece: p.piece, cards: p.cards, scouts: p.scouts, history: p.history, notes: p.notes.slice(-15),
      pick: S.phase === 'pick' ? S.picks[pid] || null : null,
      proposals: S.proposals.filter(q => q.members.includes(pid)),
      trades: S.trades.filter(t => t.from === pid || t.to === pid),
    };
  }

  return {
    MONSTERS, WEAPONS, ITEMS, TRADABLE, MAX_TEAMS, cardName, josa,
    create, addPlayer, removePlayer, rematch, propose, answerProposal, formAlliance, breakAlliance,
    next, transfer, buy, scout, trade, answerTrade, submitPick, finish, adjust, avail, allyOf, get, timeLeft,
    publicView, privateView, computeOrder,
  };
});
