/**
 * 비밀이 새지 않는지 확인하는 테스트.
 *
 * 봇으로 게임을 진행하다가 아무 때나 멈추고, "그 사람이 알면 안 되는 것"만 바꾼 복사본을 만든다.
 * 화면에 보내는 정보가 원본과 완전히 같다면, 그 비밀은 어떤 형태로도 전달되지 않은 것이다.
 */
import { describe, expect, it } from 'vitest';
import { STATION_IDS } from '../shared/board.ts';
import { copsOf, phaseKey, playerAct, teacherAct, thievesOf, totalPieces, type Ctx, type Room } from '../game/game.ts';
import { botDecision } from '../game/bots.ts';
import { personalView, publicView } from '../game/views.ts';
import { makeCtx, roomWith } from './helpers.ts';

/** 봇 행동을 steps 번 진행한 방 */
function playSome(seed: number, steps: number): { r: Room; ctx: Ctx } {
  const ctx = makeCtx(seed);
  const r = roomWith(19 + (seed % 3), ctx, { turnMode: seed % 2 ? 'simultaneous' : 'sequential' });
  let done = 0;
  while (done < steps && r.phase !== 'result') {
    const before = done;
    for (const p of r.players) {
      const a = botDecision(r, p, ctx);
      if (!a) continue;
      playerAct(r, p.id, a, ctx);
      if (++done >= steps) return { r, ctx };
    }
    if (done === before) teacherAct(r, { type: 'advance', key: phaseKey(r) }, ctx);
  }
  return { r, ctx };
}

const clone = (r: Room): Room => structuredClone(r);
const somewhere = (ctx: Ctx) => STATION_IDS[Math.floor(ctx.rand() * STATION_IDS.length)];

function scrambleThieves(r: Room, ctx: Ctx) {
  for (const t of thievesOf(r)) {
    if (t.arrested) continue;
    t.pos = somewhere(ctx);
    t.draft = [somewhere(ctx)];
  }
}
function scrambleLoot(r: Room, ctx: Ctx) {
  for (const x of r.pieces) {
    x.station = somewhere(ctx);
    x.takenBy = ctx.rand() < 0.5 ? thievesOf(r)[0].id : null;
  }
  for (const t of r.trails) t.path = [somewhere(ctx)];
}
/** 그 사람이 직접 하지 않은 조사의 실제 결과 */
function flipResults(r: Room, except: string | null) {
  for (const x of r.investigations) if (x.by !== except) x.found = !x.found;
}
/** 같은 팀 안에서 부패 경찰을 다른 사람으로 바꾼다 */
function moveCorruption(r: Room, except: string | null) {
  for (const team of r.teams) {
    const members = r.players.filter((p) => p.team === team && p.id !== except);
    const bad = members.find((p) => p.role === 'corrupt');
    const good = members.find((p) => p.role === 'police');
    if (bad && good) [bad.role, good.role] = [good.role, bad.role];
  }
}
function changeVotes(r: Room, except: string | null) {
  for (const p of copsOf(r)) if (p.id !== except && p.vote) p.vote = p.vote === 'none' ? 'someone' : 'none';
}

const MOMENTS = Array.from({ length: 48 }, (_, i) => ({ seed: 100 + i, steps: 25 + i * 17 }));

describe.each(MOMENTS)('$steps번째 행동에서 멈춘 게임 (시드 $seed)', ({ seed, steps }) => {
  const { r, ctx } = playSome(seed, steps);
  const playing = r.phase !== 'result';

  it('TV 화면에는 공개 정보만 나간다', () => {
    if (!playing) return;
    const x = clone(r);
    scrambleThieves(x, ctx);
    scrambleLoot(x, ctx);
    flipResults(x, null);
    moveCorruption(x, null);
    changeVotes(x, null);
    x.radio = null;
    for (const inv of x.investigations) if (inv.claim !== null) inv.claim = !inv.claim;
    expect(publicView(x)).toEqual(publicView(r));
  });

  it('일반 경찰은 도둑·피스·남의 신분·남의 조사 결과를 받지 않는다', () => {
    if (!playing) return;
    for (const p of r.players.filter((q) => q.role === 'police')) {
      const x = clone(r);
      scrambleThieves(x, ctx);
      scrambleLoot(x, ctx);
      flipResults(x, p.id);
      moveCorruption(x, p.id);
      changeVotes(x, p.id);
      x.radio = null;
      for (const inv of x.investigations) if (inv.team !== p.team) inv.station = somewhere(ctx);
      expect(personalView(x, x.players.find((q) => q.id === p.id)!)).toEqual(personalView(r, p));
    }
  });

  it('부패 경찰은 무전으로 받은 위치 말고는 도둑의 현재 위치·피스를 받지 않는다', () => {
    if (!playing) return;
    for (const p of r.players.filter((q) => q.role === 'corrupt')) {
      const x = clone(r);
      scrambleThieves(x, ctx);
      scrambleLoot(x, ctx);
      flipResults(x, p.id);
      changeVotes(x, p.id);
      expect(personalView(x, x.players.find((q) => q.id === p.id)!)).toEqual(personalView(r, p));
    }
  });

  it('도둑은 경찰의 조사 내용과 투표를 받지 않고, 체포된 도둑은 동료의 정보도 받지 않는다', () => {
    if (!playing) return;
    for (const p of thievesOf(r)) {
      const x = clone(r);
      flipResults(x, null);
      changeVotes(x, null);
      for (const inv of x.investigations) inv.station = somewhere(ctx);
      if (p.arrested) {
        scrambleThieves(x, ctx);
        scrambleLoot(x, ctx);
      }
      expect(personalView(x, x.players.find((q) => q.id === p.id)!)).toEqual(personalView(r, p));
    }
  });

  it('접속 토큰은 어떤 화면에도 나가지 않는다', () => {
    const all = JSON.stringify([publicView(r), ...r.players.map((p) => personalView(r, p))]);
    for (const p of r.players) expect(all).not.toContain(p.token);
  });
});

describe('봇끼리 끝까지 하는 게임', () => {
  it.each(Array.from({ length: 12 }, (_, i) => 500 + i))('시드 %i: 규칙이 깨지지 않고 결과까지 간다', (seed) => {
    const { r } = playSome(seed, Infinity);
    expect(r.phase).toBe('result');
    expect(r.round).toBeLessThanOrEqual(15);
    const { final } = r;
    expect(final!.total).toBe(totalPieces(r));
    const shared = final!.scores.filter((s) => s.role !== 'police').reduce((a, s) => a + s.pieces, 0);
    expect(shared).toBeCloseTo(final!.total, 6);
    if (r.over!.reason === 'target') expect(final!.total).toBeGreaterThanOrEqual(12);
    if (r.over!.reason === 'allArrested') expect(final!.total).toBe(0);
    // 도둑은 라운드마다 최대 2칸
    for (const t of r.trails) expect(t.path.length).toBeLessThanOrEqual(2);
    // 부패 경찰은 아무도 체포하지 못한다
    for (const t of thievesOf(r)) if (t.arrested) expect(final!.roles[t.arrested.by]).toBe('police');
    // 경찰은 라운드마다 최대 2번 조사
    const perCop = new Map<string, number>();
    for (const x of r.investigations) {
      const key = `${x.round}:${x.by}`;
      perCop.set(key, (perCop.get(key) ?? 0) + 1);
    }
    expect(Math.max(...perCop.values())).toBeLessThanOrEqual(2);
  });
});
