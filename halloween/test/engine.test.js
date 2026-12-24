// 실행: node --test halloween/test/engine.test.js
const test = require('node:test'), A = require('node:assert/strict');
const E = require('../engine.js');

function game(n) {
  const S = E.create();
  for (let i = 0; i < n; i++) E.addPlayer(S, 'ABCDEFGHIJ'[i], '1234');
  return S;
}
const id = (S, name) => S.players.find(p => p.name === name).id;
/** 공격 단계 바로 앞까지: picks = {A:['dagger',[0]], ...} (순서대로 공격) */
function attack(S, picks) {
  if (S.phase === 'lobby') { E.next(S); E.next(S); }
  if (S.phase === 'attack') E.next(S);
  E.next(S); E.next(S);
  S.order = Object.keys(picks).map(n => id(S, n));
  for (const n in picks) E.submitPick(S, id(S, n), { weapon: picks[n][0], fields: picks[n][1], swapTo: picks[n][2] || 0 });
  E.next(S);
}
const run = S => { while (S.phase === 'attack' && S.turn < S.order.length) E.next(S); };
const give = (S, n, c, k = 1) => { E.get(S, id(S, n)).cards[c] += k; };

test('PPT 11쪽 예시: B, D, C가 전장 1에 단검', () => {
  const S = game(4);
  attack(S, { B: ['dagger', [0]], D: ['dagger', [0]], C: ['dagger', [0]], A: ['dagger', [1]] });
  E.next(S); A.equal(S.fields[0].hp, 2);
  E.next(S); A.equal(S.fields[0].mid, 4); A.equal(S.fields[0].hp, 10);
  A.equal(E.get(S, id(S, 'D')).score, 10); A.equal(E.get(S, id(S, 'D')).cards.poison, 1);
  A.equal(E.get(S, id(S, 'B')).score, 5);
  E.next(S); A.equal(S.fields[0].hp, 7);
});

test('독: 쓴 뒤 세 명이 더 공격하면 1+3', () => {
  const S = game(4); E.next(S); E.next(S); give(S, 'A', 'poison');
  attack(S, { A: ['poison', [2]], B: ['dagger', [1]], C: ['dagger', [1]], D: ['dagger', [0]] });
  E.next(S); A.equal(S.fields[2].hp, 14);
  run(S); A.equal(S.fields[2].hp, 11);
  A.equal(E.get(S, id(S, 'A')).cards.poison, 0);
});

test('독으로 쓰러지면 독을 쓴 사람이 얻고, 새 몬스터에게는 독이 없다', () => {
  const S = game(3); E.next(S); E.next(S); give(S, 'A', 'poison');
  S.fields[0].hp = 2;
  attack(S, { A: ['poison', [0]], B: ['dagger', [2]], C: ['dagger', [2]] });
  run(S);
  A.equal(E.get(S, id(S, 'A')).score, 10); A.equal(S.fields[0].mid, 4); A.equal(S.fields[0].hp, 10);
});

test('얼음: 내 다음 차례까지 모든 피해를 막는다', () => {
  const S = game(3); E.next(S); E.next(S); give(S, 'A', 'ice'); give(S, 'B', 'grenade');
  attack(S, { A: ['ice', [2]], B: ['grenade', [2]], C: ['dagger', [2]] });
  run(S); A.equal(S.fields[2].hp, 12);
  attack(S, { B: ['dagger', [2]], A: ['dagger', [2]], C: ['dagger', [2]] });
  E.next(S); A.equal(S.fields[2].hp, 12);
  E.next(S); A.equal(S.fields[2].hp, 9);
  E.next(S); A.equal(S.fields[2].hp, 6);
});

test('얼음으로 쓰러지면 새 몬스터는 얼지 않는다', () => {
  const S = game(2); E.next(S); E.next(S); give(S, 'A', 'ice'); S.fields[0].hp = 3;
  attack(S, { A: ['ice', [0]], B: ['dagger', [0]] });
  run(S); A.equal(S.fields[0].mid, 4); A.equal(S.fields[0].hp, 7);
});

test('시한폭탄: 다음 라운드 내 차례, 그때 그 전장의 몬스터에게', () => {
  const S = game(2); E.next(S); E.next(S); give(S, 'A', 'bomb'); S.fields[0].hp = 3;
  attack(S, { A: ['bomb', [0]], B: ['dagger', [0]] });
  E.next(S); A.equal(S.fields[0].hp, 3);
  E.next(S); A.equal(S.fields[0].mid, 4);
  attack(S, { B: ['dagger', [1]], A: ['dagger', [1]] });
  E.next(S); A.equal(S.fields[0].hp, 10);
  E.next(S); A.equal(S.fields[0].mid, 5); // 드라큘라 10 → 폭탄 10
  A.equal(E.get(S, id(S, 'A')).score, 15); A.equal(E.get(S, id(S, 'A')).cards.ice, 1);
});

test('계산 순서 얼 → 무 → 폭 → 독', () => {
  const S = game(2); E.next(S); E.next(S);
  S.fields[2] = { mid: 3, hp: 15, ice: [id(S, 'A')], poison: [{ by: id(S, 'B') }] };
  S.bombs = [{ by: id(S, 'A'), f: 2, r: 0 }];
  attack(S, { A: ['dagger', [2]], B: ['dagger', [1]] });
  E.next(S); A.equal(S.fields[2].hp, 1); // 15-3-10-1
  E.next(S); A.equal(E.get(S, id(S, 'B')).score, 20);
});

test('쌍검 나눠 공격 / 빈칸은 채워지지 않음 / 끝', () => {
  const S = game(2); E.next(S); E.next(S); give(S, 'A', 'dual'); S.queue = [];
  S.fields[0].hp = 2; S.fields[1].hp = 2; S.fields[2] = null;
  attack(S, { A: ['dual', [0, 1]], B: ['dagger', [0]] });
  E.next(S);
  A.equal(S.phase, 'end'); A.equal(E.get(S, id(S, 'A')).score, 19); A.deepEqual(S.result.winners, [id(S, 'A')]);
});

test('공격 순서: 승점순, 동점은 지난 라운드 먼저 공격한 사람이 뒤로', () => {
  const S = game(4); const [a, b, c, d] = S.players.map(p => p.id);
  S.prevOrder = [a, b, c, d]; E.get(S, c).score = 9;
  A.deepEqual(E.computeOrder(S), [c, d, b, a]);
});

test('순서 바꾸기: 원하는 자리로, 겹치면 다음 빈자리', () => {
  const S = game(4); E.next(S); E.next(S); give(S, 'C', 'swap'); give(S, 'D', 'swap');
  attack(S, { A: ['dagger', [2]], B: ['dagger', [2]], C: ['dagger', [2], 1], D: ['dagger', [2], 1] });
  A.deepEqual(S.order, ['C', 'D', 'A', 'B'].map(n => id(S, n)));
  A.equal(E.get(S, id(S, 'C')).cards.swap, 0);
});

test('동맹·승점 넘기기 제한', () => {
  const S = game(4); const [a, b, c, d] = S.players.map(p => p.id); E.next(S);
  E.propose(S, a, [b, c]); const q = S.proposals[0].id;
  E.answerProposal(S, b, q, true); A.equal(S.alliances.length, 0);
  E.answerProposal(S, c, q, true); A.equal(S.alliances.length, 1);
  A.throws(() => E.propose(S, d, [a]));
  E.next(S);
  E.transfer(S, a, b, 3); A.equal(E.get(S, a).score, 2); A.equal(E.get(S, b).score, 8);
  A.throws(() => E.transfer(S, a, b, 2)); A.throws(() => E.transfer(S, a, d, 1)); A.throws(() => E.transfer(S, a, b, -1));
  E.next(S); A.throws(() => E.transfer(S, b, a, 1));
});

test('PPT 19쪽 점수 계산', () => {
  const S = game(4); const ids = S.players.map(p => p.id); S.alliances = [ids.slice(0, 3)];
  [26, 19, 13, 20].forEach((v, i) => { S.players[i].score = v; });
  E.finish(S); A.equal(S.result.rows[1].final, 19.3); A.deepEqual(S.result.winners, [ids[3]]); A.equal(S.result.prize, 6);
});

test('거래: 낸 카드는 못 넘김, 선물·교환, 피스 구입, 스카우터', () => {
  const S = game(2); const [a, b] = S.players.map(p => p.id); E.next(S); E.next(S);
  give(S, 'A', 'grenade'); give(S, 'B', 'ice'); E.get(S, a).piece = 1;
  E.buy(S, a, 'scouter'); A.throws(() => E.buy(S, a, 'swap'));
  E.scout(S, a); A.equal(E.get(S, a).scouts[0].hp[2].hp, 15);
  E.trade(S, a, b, { grenade: 1 }, { ice: 1 });
  A.throws(() => E.answerTrade(S, a, S.trades[0].id, true));
  E.next(S); E.next(S);
  E.submitPick(S, a, { weapon: 'grenade', fields: [2] });
  A.throws(() => E.trade(S, a, b, { grenade: 1 }, {}));
  A.match(E.answerTrade(S, b, S.trades[0].id, true), /취소/);
  E.trade(S, b, a, { ice: 1 }, {}); A.equal(E.get(S, a).cards.ice, 1);
  for (const bad of ['constructor', '__proto__', null, 5]) A.throws(() => E.submitPick(S, a, { weapon: bad, fields: [0] }));
});

test('공개 정보에 비밀이 섞이지 않는다', () => {
  const S = game(3); E.next(S); E.next(S); give(S, 'A', 'bomb'); give(S, 'B', 'ice');
  attack(S, { A: ['bomb', [2]], B: ['ice', [2]], C: ['dagger', [2]] }); run(S);
  const pub = JSON.stringify(E.publicView(S, 0));
  for (const bad of ['"hp"', 'bomb', '"ice"', 'dagger', 'secret', 'picks', '"pin"', 'cards', '시한폭탄', '단검']) A.ok(!pub.includes(bad), bad);
  A.equal(E.privateView(S, id(S, 'C')).pick, null);
});

test('한 판 더: 팀과 시간 설정은 그대로, 나머지는 모두 처음으로', () => {
  const S = E.create({ pick: 60 }); ['A', 'B', 'C'].forEach(n => E.addPlayer(S, n, '1234'));
  const team = () => S.players.map(p => [p.id, p.name, p.pin, p.av]), before = team();
  E.next(S); E.formAlliance(S, [id(S, 'A'), id(S, 'B')]); E.next(S);
  give(S, 'A', 'bomb', 2); E.get(S, id(S, 'B')).score = 30; E.get(S, id(S, 'C')).piece = 1; S.fields[0].hp = 3;
  attack(S, { A: ['bomb', [2]], B: ['dagger', [0]], C: ['dagger', [1]] }); run(S); A.equal(S.kills.length, 1);
  E.rematch(S);
  A.deepEqual([S.phase, S.round, S.game, S.cfg.pick], ['lobby', 0, 2, 60]); A.deepEqual(team(), before);
  S.players.forEach(p => { A.equal(p.score, 5); A.equal(p.piece, 0); A.ok(Object.values(p.cards).every(v => v === 0)); A.deepEqual([p.scouts, p.history, p.notes], [[], [], []]); });
  for (const k of ['alliances', 'proposals', 'trades', 'bombs', 'kills', 'order', 'prevOrder', 'log', 'secret']) A.deepEqual(S[k], [], k);
  E.next(S); E.next(S); A.deepEqual(S.fields.map(m => m.hp), [5, 9, 15]); A.equal(S.queue.length, 10);
});

test('선생님이 팀 이름과 비밀번호 고치기', () => {
  const S = game(2), a = id(S, 'A');
  E.adjust(S, a, { name: ' 새   이름 ', pin: '0007' }); A.deepEqual([E.get(S, a).name, E.get(S, a).pin], ['새 이름', '0007']);
  A.throws(() => E.adjust(S, a, { name: 'B', pin: '0007' }), /이미 있는/); A.throws(() => E.adjust(S, a, { name: 'C', pin: '12' }), /숫자 4자리/);
  A.equal(E.get(S, a).name, '새 이름');
  E.adjust(S, a, { name: '새 이름', pin: '1111', score: 9 }); A.deepEqual([E.get(S, a).pin, E.get(S, a).score], ['1111', 9]);
});

test('무작위 500판이 모두 끝까지 진행된다', () => {
  const rounds = {};
  for (let g = 0; g < 500; g++) {
    const n = 2 + g % 9, S = E.create();
    for (let i = 0; i < n; i++) E.addPlayer(S, 'T' + i, '0000', true);
    let guard = 0;
    while (S.phase !== 'end') { E.next(S); A.ok(++guard < 2000); }
    A.equal(S.kills.length, 13);
    A.equal(S.players.reduce((s, p) => s + p.score, 0), n * 5 + 147);
    S.players.forEach(p => Object.values(p.cards).forEach(v => A.ok(v >= 0)));
    (rounds[n] = rounds[n] || []).push(S.round);
  }
  console.log('평균 라운드', Object.entries(rounds).map(([n, r]) => n + '팀:' + (r.reduce((a, b) => a + b) / r.length).toFixed(1)).join(' '));
});
