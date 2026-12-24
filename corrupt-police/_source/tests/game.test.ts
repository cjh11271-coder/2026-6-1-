import { describe, expect, it } from 'vitest';
import { areAdjacent, neighborsOf } from '../shared/board.ts';
import { cleanName, composition, maxMinutes, ORIGINAL_SETTINGS, turnOrderFor } from '../shared/rules.ts';
import {
  activeTeams,
  copsOf,
  freeThieves,
  GameError,
  heldPieces,
  hidePieces,
  join,
  membersOf,
  phaseKey,
  playerAct,
  teacherAct,
  thievesOf,
  tick,
  totalPieces,
  type Player,
  type Room,
} from '../game/game.ts';
import { playerView, publicView } from '../game/views.ts';
import { corrupt, drawn, giveTurn, makeCtx, next, police, roomWith, started, teach, thief } from './helpers.ts';

describe('인원 구성', () => {
  it.each([
    [19, 13, [4, 4, 4, 4]],
    [20, 14, [5, 4, 4, 4]],
    [21, 15, [5, 5, 4, 4]],
  ])('%i명이면 도둑 3, 부패 경찰 3, 일반 경찰 %i명', (total, policeCount, sizes) => {
    const c = composition(total, ORIGINAL_SETTINGS);
    expect(c).toMatchObject({ thieves: 3, corrupt: 3, police: policeCount, teamSizes: sizes, error: null, notice: null });
  });

  it('권장 인원을 벗어나면 알려 주되 막지는 않고, 팀을 만들 수 없으면 막는다', () => {
    expect(composition(18, ORIGINAL_SETTINGS)).toMatchObject({ error: null, notice: expect.stringContaining('19~21명') });
    expect(composition(10, ORIGINAL_SETTINGS).error).toContain('11명');
  });

  it('원작 시간 그대로면 최대 351분이라고 계산한다', () => {
    expect(maxMinutes(ORIGINAL_SETTINGS)).toBe(6 + 15 * 23);
  });
});

describe('입장', () => {
  it('같은 이름은 선생님이 재입장을 허용해야 이어받고, 예전 기기의 토큰은 끊긴다', () => {
    const ctx = makeCtx();
    const r = roomWith(3, ctx);
    const p = r.players[0];
    const old = p.token;
    expect(() => join(r, '학생1', ctx)).toThrow(/재입장 허용/);
    teach(r, { type: 'allowRejoin', id: p.id }, ctx);
    expect(join(r, ' 학생1 ', ctx)).toBe(p);
    expect(p.token).not.toBe(old);
    expect(() => join(r, '학생1', ctx)).toThrow(GameError);
    expect(r.players).toHaveLength(3);
  });

  it('게임이 시작되면 새 학생은 들어올 수 없다', () => {
    const ctx = makeCtx();
    const r = drawn(19, ctx);
    expect(() => join(r, '지각생', ctx)).toThrow(/이미 시작/);
  });

  it('이름에서 줄바꿈과 보이지 않는 글자를 없애고 8자로 자른다', () => {
    expect(cleanName('  김\n민\u200b준  ')).toBe('김 민 준');
    expect(cleanName('가나다라마바사아자차')).toBe('가나다라마바사아');
    expect(cleanName('   ')).toBe('');
    expect(cleanName(undefined)).toBe('');
  });
});

describe('신분 추첨', () => {
  it('도둑 3명, 서로 다른 세 팀에 부패 경찰 1명씩, 한 팀은 부패 경찰이 없다', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const r = drawn(19 + (seed % 3), makeCtx(seed));
      expect(thievesOf(r)).toHaveLength(3);
      expect(thievesOf(r).every((p) => p.team === null)).toBe(true);
      const perTeam = r.teams.map((t) => membersOf(r, t).filter((p) => p.role === 'corrupt').length);
      expect([...perTeam].sort()).toEqual([0, 1, 1, 1]);
      const sizes = r.teams.map((t) => membersOf(r, t).length);
      expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
    }
  });

  it('추첨 중에는 신분이 공개되지 않고, 끝나면 도둑만 공개된다', () => {
    const ctx = makeCtx(3);
    const r = drawn(20, ctx);
    expect(publicView(r).players.every((p) => p.team === null && !p.isThief)).toBe(true);
    next(r, ctx);
    const pub = publicView(r);
    expect(pub.players.filter((p) => p.isThief).map((p) => p.id).sort()).toEqual(thievesOf(r).map((p) => p.id).sort());
    expect(JSON.stringify(pub)).not.toContain(':"corrupt"');
  });

  it('신분을 맞바꾸거나 다시 뽑을 수 있다', () => {
    const ctx = makeCtx(4);
    const r = drawn(20, ctx);
    const [t, c] = [thief(r), police(r)];
    const team = c.team;
    teach(r, { type: 'swap', a: t.id, b: c.id }, ctx);
    expect([t.role, t.team, c.role, c.team]).toEqual(['police', team, 'thief', null]);
    teach(r, { type: 'redraw' }, ctx);
    expect(thievesOf(r)).toHaveLength(3);
    expect(r.phase).toBe('draw');
  });
});

describe('피스와 말 배치', () => {
  it('피스 28개를 서로 다른 역에, 이웃하지 않게 숨긴다', () => {
    const spots = hidePieces(28, makeCtx(5));
    expect(new Set(spots).size).toBe(28);
    for (const a of spots) for (const b of spots) if (a !== b) expect(areAdjacent(a, b)).toBe(false);
    expect(new Set(hidePieces(45, makeCtx(5))).size).toBe(45);
  });

  it('경찰이 모두 확정하면 위치가 공개되고 도둑 차례가 된다', () => {
    const ctx = makeCtx(6);
    const r = drawn(19, ctx);
    next(r, ctx);
    const cops = copsOf(r);
    const outsider = cops.find((p) => p.team !== cops[0].team)!;
    const mate = cops.find((p) => p.team === cops[0].team && p !== cops[0])!;
    playerAct(r, cops[0].id, { type: 'place', station: '시청' }, ctx);
    // 배치 중에는 같은 팀만 볼 수 있다
    expect(playerView(r, mate).team!.placing.find((x) => x.id === cops[0].id)!.pos).toBe('시청');
    expect(JSON.stringify(playerView(r, outsider))).not.toContain('시청');
    expect(JSON.stringify(playerView(r, thief(r)).players)).not.toContain('시청');
    for (const p of cops) {
      playerAct(r, p.id, { type: 'place', station: '시청' }, ctx); // 한 칸에 여러 명 가능
      playerAct(r, p.id, { type: 'confirmPlace' }, ctx);
    }
    expect(r.phase).toBe('placeThieves');
    expect(publicView(r).players.filter((p) => p.pos === '시청')).toHaveLength(16);
  });

  it('도둑은 피스가 있는 역에 놓을 수 없다', () => {
    const ctx = makeCtx(7);
    const r = drawn(20, ctx);
    next(r, ctx);
    next(r, ctx);
    const t = thief(r);
    expect(() => playerAct(r, t.id, { type: 'place', station: r.pieces[0].station }, ctx)).toThrow(/피스가 있는 역/);
    expect(() => playerAct(r, police(r).id, { type: 'place', station: '시청' }, ctx)).toThrow();
  });

  it('시간이 끝나면 놓지 않은 말은 자동으로 놓인다', () => {
    const ctx = makeCtx(8);
    const r = drawn(20, ctx);
    next(r, ctx);
    ctx.now += 182_000;
    expect(tick(r, ctx)).toBe(true);
    expect(copsOf(r).every((p) => p.pos)).toBe(true);
    ctx.now += 182_000;
    tick(r, ctx);
    expect(r.phase).toBe('thieves');
    const loot = new Set(r.pieces.map((x) => x.station));
    expect(thievesOf(r).every((p) => p.pos && !loot.has(p.pos))).toBe(true);
  });
});

describe('도둑 이동', () => {
  it('최대 2칸 움직이고, 지나가거나 멈춘 역의 피스를 얻는다', () => {
    const ctx = makeCtx(9);
    const r = started(ctx, { thievesAt: '천호', pieces: ['광나루', '아차산', '시청'] });
    const t = thief(r);
    expect(() => playerAct(r, t.id, { type: 'move', path: ['광나루', '아차산', '군자'] }, ctx)).toThrow(/최대 2칸/);
    expect(() => playerAct(r, t.id, { type: 'move', path: ['시청'] }, ctx)).toThrow();
    playerAct(r, t.id, { type: 'move', path: ['광나루', '아차산'] }, ctx);
    expect(heldPieces(r, t.id)).toBe(2);
    expect(t.pos).toBe('아차산');
    expect(() => playerAct(r, t.id, { type: 'move', path: [] }, ctx)).toThrow(/이미 마쳤/);
  });

  it('갔다가 돌아오는 것도, 제자리에 있는 것도 된다', () => {
    const ctx = makeCtx(10);
    const r = started(ctx, { pieces: ['광나루', '시청'] });
    playerAct(r, thief(r, 0).id, { type: 'move', path: ['광나루', '천호'] }, ctx);
    expect(thief(r, 0).pos).toBe('천호');
    expect(heldPieces(r, thief(r, 0).id)).toBe(1);
    playerAct(r, thief(r, 1).id, { type: 'move', path: [] }, ctx);
    expect(thief(r, 1).pos).toBe('천호');
  });

  it('모두 움직이면 부패 경찰에게만 위치가 무전으로 전달된다', () => {
    const ctx = makeCtx(11);
    const r = started(ctx, { pieces: ['시청'] });
    expect(playerView(r, corrupt(r)).radio).toBeNull();
    for (const t of thievesOf(r)) playerAct(r, t.id, { type: 'move', path: ['광나루'] }, ctx);
    expect(r.phase).toBe('cops');
    expect(playerView(r, corrupt(r)).radio!.spots.map((s) => s.station)).toEqual(['광나루', '광나루', '광나루']);
    expect(playerView(r, police(r)).radio).toBeNull();
  });

  it('무전은 도둑이 움직이는 동안 새 위치로 바뀌지 않는다', () => {
    const ctx = makeCtx(12);
    const r = started(ctx, { pieces: ['시청'], settings: { turnMode: 'simultaneous' } });
    next(r, ctx);
    next(r, ctx);
    next(r, ctx);
    expect(r.phase).toBe('thieves');
    playerAct(r, thief(r).id, { type: 'move', path: ['광나루'] }, ctx);
    expect(playerView(r, corrupt(r)).radio!.spots.every((s) => s.station === '천호')).toBe(true);
  });

  it('시간이 끝나면 골라 둔 길로 움직이고, 고르지 않았으면 제자리에 있는다', () => {
    const ctx = makeCtx(13);
    const r = started(ctx, { pieces: ['시청'] });
    playerAct(r, thief(r, 0).id, { type: 'draft', path: ['광나루', '아차산'] }, ctx);
    ctx.now += 182_000;
    tick(r, ctx);
    expect(thief(r, 0).pos).toBe('아차산');
    expect(thief(r, 1).pos).toBe('천호');
  });

  it('피스를 목표만큼 모으면 바로 게임이 끝난다', () => {
    const ctx = makeCtx(14);
    const r = started(ctx, { pieces: ['광나루', '강동구청', '아차산', '시청'], settings: { target: 3 } });
    playerAct(r, thief(r, 0).id, { type: 'move', path: ['광나루', '아차산'] }, ctx);
    expect(r.over).toBeNull();
    playerAct(r, thief(r, 1).id, { type: 'move', path: ['강동구청'] }, ctx);
    expect(r.over).toEqual({ reason: 'target', round: 1 });
    expect(r.phase).toBe('vote');
  });
});

describe('경찰 차례', () => {
  it('팀 순서는 라운드마다 한 칸씩 돌아간다', () => {
    const teams = ['red', 'blue', 'green', 'purple'] as const;
    expect(turnOrderFor(1, teams)).toEqual(['red', 'blue', 'green', 'purple']);
    expect(turnOrderFor(2, teams)).toEqual(['blue', 'green', 'purple', 'red']);
    expect(turnOrderFor(5, teams)).toEqual(['red', 'blue', 'green', 'purple']);
  });

  it('차례가 아닌 팀은 행동할 수 없고, 팀이 모두 마치면 다음 팀으로 넘어간다', () => {
    const ctx = makeCtx(15);
    const r = started(ctx, { copsAt: '시청', pieces: ['불광'] });
    next(r, ctx);
    const [first, second] = [membersOf(r, 'red'), membersOf(r, 'blue')];
    expect(activeTeams(r)).toEqual(['red']);
    expect(() => playerAct(r, second[0].id, { type: 'act', action: 'arrest', station: '시청' }, ctx)).toThrow(/우리 팀 차례/);
    for (const p of first) {
      playerAct(r, p.id, { type: 'act', action: 'arrest', station: '종각' }, ctx); // 1칸 이동 후 체포
      playerAct(r, p.id, { type: 'act', action: 'arrest', station: '종로3가' }, ctx); // 같은 행동 2번 연속
      expect(p.pos).toBe('종로3가');
    }
    expect(activeTeams(r)).toEqual(['blue']);
  });

  it('한 번에 1칸까지, 한 라운드에 2번까지만 행동한다', () => {
    const ctx = makeCtx(16);
    const r = started(ctx, { copsAt: '시청', pieces: ['불광'] });
    const p = police(r);
    giveTurn(r, p, ctx);
    expect(() => playerAct(r, p.id, { type: 'act', action: 'investigate', station: '종로3가' }, ctx)).toThrow(/바로 옆 역/);
    playerAct(r, p.id, { type: 'act', action: 'arrest', station: '시청' }, ctx);
    playerAct(r, p.id, { type: 'act', action: 'arrest', station: '시청' }, ctx);
    expect(() => playerAct(r, p.id, { type: 'act', action: 'arrest', station: '시청' }, ctx)).toThrow(/모두 마쳤/);
  });

  it('동시 진행으로 바꾸면 모든 팀이 함께 행동하고 한 번에 라운드가 끝난다', () => {
    const ctx = makeCtx(17);
    const r = started(ctx, { copsAt: '시청', pieces: ['불광'], settings: { turnMode: 'simultaneous' } });
    next(r, ctx);
    expect(activeTeams(r)).toHaveLength(4);
    for (const p of copsOf(r)) playerAct(r, p.id, { type: 'endTurn' }, ctx);
    expect(r.phase).toBe('roundEnd');
  });
});

describe('조사', () => {
  function look(seed: number, station: string) {
    const ctx = makeCtx(seed);
    const r = started(ctx, { copsAt: '군자', thievesAt: '천호', pieces: ['불광'] });
    for (const t of thievesOf(r)) playerAct(r, t.id, { type: 'move', path: ['광나루', '아차산'] }, ctx);
    const p = police(r);
    giveTurn(r, p, ctx);
    playerAct(r, p.id, { type: 'act', action: 'investigate', station }, ctx);
    return { r, p, ctx, inv: r.investigations[0] };
  }

  it('도둑이 지나갔거나 있는 역이면 단서 있음, 아니면 단서 없음', () => {
    expect(look(18, '아차산').inv.found).toBe(true);
    expect(look(18, '장한평').inv.found).toBe(false);
  });

  it('실제 결과는 조사한 사람에게만 보이고, 팀에는 말한 내용만 보인다', () => {
    const { r, p, ctx, inv } = look(19, '아차산');
    const mate = membersOf(r, p.team!).find((x) => x !== p)!;
    expect(playerView(r, p).me.investigations[0].found).toBe(true);
    expect(playerView(r, mate).team!.reports[0]).toEqual({
      id: inv.id, round: 1, by: p.id, station: '아차산', claim: null, shared: false, waiting: true,
    });
    playerAct(r, p.id, { type: 'report', id: inv.id, claim: false }, ctx); // 거짓말
    expect(playerView(r, mate).team!.reports[0].claim).toBe(false);
    expect(JSON.stringify(playerView(r, mate))).not.toContain('found');
    const other = copsOf(r).find((x) => x.team !== p.team)!;
    expect(playerView(r, other).team!.reports).toEqual([]);
  });

  it('보고하기 전에는 다음 행동을 할 수 없다', () => {
    const { r, p, ctx } = look(20, '아차산');
    expect(() => playerAct(r, p.id, { type: 'act', action: 'arrest', station: '아차산' }, ctx)).toThrow(/먼저 팀에 알려/);
  });

  it('공유하면 어느 역에서 단서가 나왔는지 모두에게 공지된다', () => {
    const { r, p, ctx, inv } = look(21, '아차산');
    playerAct(r, p.id, { type: 'report', id: inv.id, claim: true }, ctx);
    playerAct(r, p.id, { type: 'share', id: inv.id, share: true }, ctx);
    expect(publicView(r).feed.at(-1)).toMatchObject({ kind: 'shared', team: p.team, station: '아차산' });
  });

  it('없는 단서를 있다고 말해도 똑같이 공유를 묻지만, 실제로 공유할 수는 없다', () => {
    const { r, p, ctx, inv } = look(22, '장한평');
    playerAct(r, p.id, { type: 'report', id: inv.id, claim: true }, ctx);
    expect(p.done).toBe(false);
    expect(() => playerAct(r, p.id, { type: 'share', id: inv.id, share: true }, ctx)).toThrow(/실제로 단서가 없는/);
    playerAct(r, p.id, { type: 'share', id: inv.id, share: false }, ctx);
    expect(r.feed.some((f) => f.kind === 'shared')).toBe(false);
  });

  it('남의 조사를 대신 보고할 수 없다', () => {
    const { r, p, ctx, inv } = look(23, '아차산');
    const mate = membersOf(r, p.team!).find((x) => x !== p)!;
    expect(() => playerAct(r, mate.id, { type: 'report', id: inv.id, claim: true }, ctx)).toThrow();
  });
});

describe('체포', () => {
  function setup(seed: number, settings = {}) {
    const ctx = makeCtx(seed);
    const r = started(ctx, { copsAt: '아차산', thievesAt: '천호', pieces: ['광나루', '불광'], settings });
    playerAct(r, thief(r, 0).id, { type: 'move', path: ['광나루'] }, ctx); // 피스 1개
    playerAct(r, thief(r, 1).id, { type: 'move', path: [] }, ctx);
    playerAct(r, thief(r, 2).id, { type: 'move', path: ['강동구청'] }, ctx);
    return { r, ctx };
  }

  it('일반 경찰은 도둑이 있는 역에서 체포에 성공하고, 도둑은 피스를 잃는다', () => {
    const { r, ctx } = setup(24);
    const p = police(r);
    giveTurn(r, p, ctx);
    expect(totalPieces(r)).toBe(1);
    playerAct(r, p.id, { type: 'act', action: 'arrest', station: '광나루' }, ctx);
    expect(thief(r, 0).arrested).toMatchObject({ by: p.id, station: '광나루' });
    expect(totalPieces(r)).toBe(0);
    expect(r.feed.at(-1)).toMatchObject({ kind: 'arrest', by: p.name, caught: [thief(r, 0).name] });
    // 체포된 도둑은 다른 도둑의 정보를 더 볼 수 없다
    expect(playerView(r, thief(r, 0)).thief).toBeNull();
    // 사라진 피스는 판에 다시 나타나지 않는다
    expect(r.pieces.find((x) => x.station === '광나루')).toMatchObject({ lost: true });
  });

  it('부패 경찰은 도둑이 있어도 체포하지 못하고, 공개되는 결과는 평범한 실패와 같다', () => {
    const { r, ctx } = setup(25);
    const c = corrupt(r);
    giveTurn(r, c, ctx);
    playerAct(r, c.id, { type: 'act', action: 'arrest', station: '광나루' }, ctx);
    expect(thief(r, 0).arrested).toBeNull();
    const { id: _a, ...fake } = r.feed.at(-1)!;
    expect(fake).toEqual({ round: 1, kind: 'arrestFailed', by: c.name, team: c.team, station: '광나루' });
  });

  it('같은 역에 있는 도둑은 함께 체포된다', () => {
    const { r, ctx } = setup(26, { turnMode: 'simultaneous' });
    thief(r, 1).pos = '광나루';
    playerAct(r, police(r).id, { type: 'act', action: 'arrest', station: '광나루' }, ctx);
    expect(freeThieves(r)).toHaveLength(1);
  });

  it('도둑이 모두 체포되면 게임이 끝난다', () => {
    const { r, ctx } = setup(27, { turnMode: 'simultaneous' });
    for (const t of thievesOf(r)) t.pos = '광나루';
    playerAct(r, police(r).id, { type: 'act', action: 'arrest', station: '광나루' }, ctx);
    expect(r.over).toEqual({ reason: 'allArrested', round: 1 });
  });
});

describe('라운드 진행', () => {
  const fast = { turnMode: 'simultaneous' as const };
  function skipRounds(r: Room, ctx: ReturnType<typeof makeCtx>, until: number) {
    while (!r.over && r.round < until) next(r, ctx);
  }

  it('5·10라운드가 끝나면 도둑의 피스 수가 공개되고, 그 전에는 알 수 없다', () => {
    const ctx = makeCtx(28);
    const r = started(ctx, { settings: fast, pieces: ['광나루', '불광'] });
    playerAct(r, thief(r).id, { type: 'move', path: ['광나루'] }, ctx);
    skipRounds(r, ctx, 5);
    expect(publicView(r).lastReport).toBeNull();
    next(r, ctx);
    next(r, ctx);
    expect(publicView(r).lastReport).toEqual({ round: 5, total: 1 });
    skipRounds(r, ctx, 11);
    expect(r.feed.filter((f) => f.kind === 'report').map((f) => f.round)).toEqual([5, 10]);
  });

  it('14라운드부터 다른 팀과 대화할 수 없고, 15라운드가 끝나면 게임이 끝난다', () => {
    const ctx = makeCtx(29);
    const r = started(ctx, { settings: fast });
    skipRounds(r, ctx, 13);
    expect(publicView(r).silent).toBe(false);
    skipRounds(r, ctx, 14);
    expect(publicView(r).silent).toBe(true);
    while (!r.over) next(r, ctx);
    expect(r.over).toEqual({ reason: 'rounds', round: 15 });
  });

  it('경찰 시간이 끝나면 남은 행동은 사라지고 다음 팀으로 넘어간다', () => {
    const ctx = makeCtx(30);
    const r = started(ctx);
    next(r, ctx);
    ctx.now += 301_000;
    expect(tick(r, ctx)).toBe(false); // 마지막 순간에 누른 것이 도착할 틈을 준다
    ctx.now += 1_000;
    expect(tick(r, ctx)).toBe(true);
    expect(activeTeams(r)).toEqual(['blue']);
  });

  it('일시정지하면 시간이 멈추고 행동도 막힌다', () => {
    const ctx = makeCtx(31);
    const r = started(ctx);
    ctx.now += 60_000;
    teach(r, { type: 'pause' }, ctx);
    ctx.now += 999_000;
    expect(tick(r, ctx)).toBe(false);
    expect(() => playerAct(r, thief(r).id, { type: 'move', path: [] }, ctx)).toThrow(/잠시 멈춤/);
    teach(r, { type: 'addTime', seconds: 30 }, ctx);
    teach(r, { type: 'resume' }, ctx);
    expect(r.endsAt! - ctx.now).toBe(150_000);
  });

  it('일시정지 중에 단계를 넘겨도 새 단계의 시간은 멈춘 채로 시작한다', () => {
    const ctx = makeCtx(32);
    const r = started(ctx);
    teach(r, { type: 'pause' }, ctx);
    next(r, ctx);
    expect(r).toMatchObject({ phase: 'cops', endsAt: null, pausedLeft: 300_000 });
  });

  it('다음 단계 버튼을 두 번 눌러도 한 단계만 넘어간다', () => {
    const ctx = makeCtx(33);
    const r = started(ctx);
    const key = phaseKey(r);
    teacherAct(r, { type: 'advance', key }, ctx);
    teacherAct(r, { type: 'advance', key }, ctx);
    expect(r).toMatchObject({ phase: 'cops', turn: 0 });
  });

  it('선생님이 응답 없는 학생의 차례를 넘길 수 있다', () => {
    const ctx = makeCtx(34);
    const r = started(ctx, { settings: fast });
    for (const t of thievesOf(r)) teach(r, { type: 'skip', id: t.id }, ctx);
    expect(r.phase).toBe('cops');
    const p = police(r);
    playerAct(r, p.id, { type: 'act', action: 'investigate', station: p.pos! }, ctx);
    teach(r, { type: 'skip', id: p.id }, ctx);
    expect(p.done).toBe(true);
    expect(r.investigations[0].claim).toBeNull();
    for (const c of copsOf(r)) if (!c.done) teach(r, { type: 'skip', id: c.id }, ctx);
    expect(r.phase).toBe('roundEnd');
  });
});

describe('투표와 피스 정산', () => {
  /** 게임을 끝내고 팀마다 정해진 대로 투표시킨다 */
  function finish(seed: number, opt: { stolen?: number; settings?: object; arrestedThieves?: number } = {}) {
    const ctx = makeCtx(seed);
    const r = started(ctx, { settings: { turnMode: 'simultaneous', ...opt.settings } });
    r.pieces.slice(0, opt.stolen ?? 0).forEach((x, i) => {
      x.takenBy = thievesOf(r)[2 - (i % (3 - (opt.arrestedThieves ?? 0)))].id;
    });
    for (let i = 0; i < (opt.arrestedThieves ?? 0); i++) {
      thief(r, i).arrested = { round: 1, by: police(r).id, station: '시청' };
    }
    teach(r, { type: 'endGame' }, ctx);
    return { r, ctx };
  }
  const voteAll = (r: Room, ctx: ReturnType<typeof makeCtx>, choose: (team: string) => string) => {
    for (const p of copsOf(r)) {
      const want = choose(p.team!);
      const ballot = playerView(r, p).me.ballot;
      if (ballot.length) playerAct(r, p.id, { type: 'vote', target: ballot.includes(want) ? want : 'none' }, ctx);
    }
  };
  const corruptIn = (r: Room, team: string) => r.players.find((p) => p.team === team && p.role === 'corrupt')?.id;
  const scoreOf = (r: Room, id: string) => r.final!.scores.find((s) => s.id === id)!.pieces;

  it('12개를 훔치고 아무도 검거되지 않으면 부패 경찰과 도둑이 2개씩 갖는다', () => {
    const { r, ctx } = finish(40, { stolen: 12 });
    voteAll(r, ctx, () => 'none');
    next(r, ctx);
    expect(r.phase).toBe('result');
    expect(r.final).toMatchObject({ total: 12, tribute: 6 });
    for (const p of r.players) expect(scoreOf(r, p.id)).toBe(p.role === 'police' ? 0 : 2);
  });

  it('검거된 부패 경찰은 못 받고 살아남은 부패 경찰이 나눠 갖는다. 검거한 팀의 일반 경찰은 1개', () => {
    const { r, ctx } = finish(41, { stolen: 12 });
    const team = corrupt(r).team!;
    voteAll(r, ctx, (t) => (t === team ? corruptIn(r, t)! : 'none'));
    next(r, ctx);
    for (const p of r.players) {
      const want = p.role === 'thief' ? 2 : p.role === 'corrupt' ? (p.team === team ? 0 : 3) : p.team === team ? 1 : 0;
      expect(scoreOf(r, p.id)).toBe(want);
    }
  });

  it('부패 경찰이 모두 검거되면 상납하지 않는다', () => {
    const { r, ctx } = finish(42, { stolen: 12 });
    voteAll(r, ctx, (t) => corruptIn(r, t) ?? 'none');
    next(r, ctx);
    expect(r.final!.tribute).toBe(0);
    expect(thievesOf(r).map((p) => scoreOf(r, p.id))).toEqual([4, 4, 4]);
  });

  it('부패 경찰이 없는 팀이 없음으로 맞혀도 추가 피스는 없다', () => {
    const { r, ctx } = finish(43);
    const clean = r.teams.find((t) => !corruptIn(r, t))!;
    voteAll(r, ctx, () => 'none');
    next(r, ctx);
    expect(membersOf(r, clean).map((p) => scoreOf(r, p.id)).every((x) => x === 0)).toBe(true);
  });

  it('도둑 체포는 1명당 1개. 잘못 지목된 일반 경찰은 체포 피스를 받지 못한다', () => {
    const { r, ctx } = finish(44, { arrestedThieves: 2, stolen: 4 });
    const victim = police(r);
    voteAll(r, ctx, (t) => (t === victim.team ? victim.id : 'none'));
    next(r, ctx);
    expect(scoreOf(r, victim.id)).toBe(0);
    for (const p of copsOf(r)) if (p.role === 'police' && p !== victim) expect(scoreOf(r, p.id)).toBe(2);
    // 체포된 도둑은 0개, 남은 도둑은 훔친 4개 중 상납하고 남은 2개
    expect(thievesOf(r).map((p) => scoreOf(r, p.id))).toEqual([0, 0, 2]);
  });

  it('설정을 바꾸면 체포한 팀만 체포 피스를 받는다', () => {
    const { r, ctx } = finish(45, { arrestedThieves: 1, settings: { arrestReward: 'team' } });
    const hero = police(r);
    voteAll(r, ctx, () => 'none');
    next(r, ctx);
    for (const p of copsOf(r)) if (p.role === 'police') expect(scoreOf(r, p.id)).toBe(p.team === hero.team ? 1 : 0);
  });

  it('동점이면 동점자끼리 결선 투표를 하고, 또 동점이면 아무도 지목하지 않는다', () => {
    const { r, ctx } = finish(46);
    voteAll(r, ctx, () => 'none');
    const team = r.teams.find((t) => membersOf(r, t).length === 4)!;
    const [a, b, c, d] = membersOf(r, team);
    playerAct(r, a.id, { type: 'vote', target: b.id }, ctx);
    playerAct(r, c.id, { type: 'vote', target: b.id }, ctx);
    playerAct(r, b.id, { type: 'vote', target: a.id }, ctx);
    playerAct(r, d.id, { type: 'vote', target: a.id }, ctx);
    next(r, ctx);
    expect(r.phase).toBe('vote');
    expect(publicView(r).votes.find((v) => v.team === team)).toMatchObject({ runoff: true, counted: false, voted: 0 });
    expect(playerView(r, c).me.ballot.sort()).toEqual([a.id, b.id].sort());
    expect(playerView(r, a).me.ballot).toEqual([b.id]);
    expect(() => playerAct(r, c.id, { type: 'vote', target: 'none' }, ctx)).toThrow();
    playerAct(r, a.id, { type: 'vote', target: b.id }, ctx);
    playerAct(r, c.id, { type: 'vote', target: b.id }, ctx);
    playerAct(r, b.id, { type: 'vote', target: a.id }, ctx);
    playerAct(r, d.id, { type: 'vote', target: a.id }, ctx);
    next(r, ctx);
    expect(r.phase).toBe('result');
    expect(r.votes[team]).toMatchObject({ counted: true, accused: null });
  });

  it('자기 자신이나 다른 팀, 도둑에게는 투표할 수 없다', () => {
    const { r, ctx } = finish(47);
    const p = police(r);
    const other = copsOf(r).find((x) => x.team !== p.team)!;
    for (const target of [p.id, other.id, thief(r).id, 'xxx']) {
      expect(() => playerAct(r, p.id, { type: 'vote', target }, ctx)).toThrow();
    }
    expect(() => playerAct(r, thief(r).id, { type: 'vote', target: 'none' }, ctx)).toThrow();
  });

  it('결과는 팀별로 한 단계씩 공개되고 마지막에 전체가 공개된다', () => {
    const { r, ctx } = finish(48, { stolen: 6 });
    voteAll(r, ctx, () => 'none');
    next(r, ctx);
    expect(publicView(r).result).toMatchObject({ step: 0, verdicts: [], final: null });
    next(r, ctx);
    expect(publicView(r).result!.verdicts).toHaveLength(1);
    for (let i = 0; i < 4; i++) next(r, ctx);
    const result = publicView(r).result!;
    expect(result.verdicts).toHaveLength(4);
    expect(result.final!.total).toBe(6);
    next(r, ctx);
    expect(publicView(r).result!.step).toBe(5);
  });

  it('정산표에 피스를 왜 받았는지 적는다', () => {
    const notes = (r: Room, p: Player) => r.final!.scores.find((s) => s.id === p.id)!.notes.join(' ');

    const a = finish(50, { stolen: 6 });
    const team = corrupt(a.r).team!;
    voteAll(a.r, a.ctx, (t) => (t === team ? corruptIn(a.r, t)! : 'none'));
    next(a.r, a.ctx);
    expect(notes(a.r, thief(a.r))).toBe('훔친 6개 중 상납하고 남은 3개를 3명이 나눔');
    for (const p of a.r.players.filter((x) => x.role === 'corrupt'))
      expect(notes(a.r, p)).toBe(p.team === team ? '부패 경찰로 검거됨' : '상납받은 3개를 2명이 나눔');

    const b = finish(51, { arrestedThieves: 2, stolen: 4 });
    voteAll(b.r, b.ctx, (t) => corruptIn(b.r, t) ?? 'none');
    next(b.r, b.ctx);
    expect(thievesOf(b.r).map((p) => notes(b.r, p))).toEqual([
      '체포되어 피스를 모두 잃음',
      '체포되어 피스를 모두 잃음',
      '훔친 4개를 혼자 가짐',
    ]);

    const c = finish(52);
    voteAll(c.r, c.ctx, () => 'none');
    next(c.r, c.ctx);
    expect(notes(c.r, thief(c.r))).toBe('훔친 피스 없음');
    expect(notes(c.r, corrupt(c.r))).toBe('상납받은 피스 없음');
  });

  it('같은 학생들로 새 게임을 시작할 수 있다', () => {
    const { r, ctx } = finish(49);
    teach(r, { type: 'newGame' }, ctx);
    expect(r).toMatchObject({ phase: 'lobby', round: 0, over: null, final: null, feed: [] });
    expect(r.players.every((p) => p.role === null && p.pos === null && p.vote === null)).toBe(true);
    next(r, ctx);
    expect(r.phase).toBe('draw');
  });
});

it('이웃 역 이름은 모두 실제 역이다', () => {
  expect(neighborsOf('강남')).toEqual(['역삼', '교대']);
});
