import { STATION_IDS, type StationId } from '../shared/board.ts';
import type { Settings, TeacherAction } from '../shared/types.ts';
import {
  copsOf,
  createRoom,
  join,
  phaseKey,
  playerAct,
  teacherAct,
  thievesOf,
  type Ctx,
  type Player,
  type Room,
} from '../game/game.ts';

/** 시드가 정해진 난수라 실패하면 그대로 다시 돌려 볼 수 있다 */
export function makeCtx(seed = 1): Ctx {
  let s = seed >>> 0;
  let t = 0;
  return {
    now: 1_000_000,
    rand: () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let x = Math.imul(s ^ (s >>> 15), 1 | s);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    },
    token: () => `token-${seed}-${++t}`,
  };
}

export function roomWith(count: number, ctx: Ctx, settings: Partial<Settings> = {}): Room {
  const r = createRoom('1234', settings, ctx);
  for (let i = 1; i <= count; i++) join(r, `학생${i}`, ctx);
  return r;
}

export const next = (r: Room, ctx: Ctx) => teacherAct(r, { type: 'advance', key: phaseKey(r) }, ctx);
export const teach = (r: Room, a: TeacherAction, ctx: Ctx) => teacherAct(r, a, ctx);

/** 추첨까지 마친 방 */
export function drawn(count: number, ctx: Ctx, settings: Partial<Settings> = {}): Room {
  const r = roomWith(count, ctx, settings);
  next(r, ctx);
  return r;
}

/**
 * 1라운드 도둑 이동 직전까지 간 방.
 * 모든 경찰은 copsAt, 모든 도둑은 thievesAt 에 놓고 피스는 pieces 에만 둔다.
 */
export function started(
  ctx: Ctx,
  opt: { count?: number; settings?: Partial<Settings>; copsAt?: StationId; thievesAt?: StationId; pieces?: StationId[] } = {},
): Room {
  const r = drawn(opt.count ?? 20, ctx, opt.settings);
  if (opt.pieces) r.pieces = opt.pieces.map((station) => ({ station, takenBy: null, round: null, lost: false }));
  else {
    // 무작위로 숨긴 피스가 도둑의 시작 역과 겹치면 빈 역으로 옮긴다
    const used = new Set(r.pieces.map((x) => x.station));
    const clash = r.pieces.find((x) => x.station === (opt.thievesAt ?? '천호'));
    if (clash) clash.station = STATION_IDS.find((s) => !used.has(s) && s !== clash.station)!;
  }
  next(r, ctx); // 경찰 배치
  for (const p of copsOf(r)) playerAct(r, p.id, { type: 'place', station: opt.copsAt ?? '불광' }, ctx);
  next(r, ctx); // 도둑 배치
  for (const p of thievesOf(r)) playerAct(r, p.id, { type: 'place', station: opt.thievesAt ?? '천호' }, ctx);
  next(r, ctx); // 1라운드
  return r;
}

export const police = (r: Room): Player => r.players.find((p) => p.role === 'police')!;
export const corrupt = (r: Room): Player => r.players.find((p) => p.role === 'corrupt')!;
export const thief = (r: Room, i = 0): Player => thievesOf(r)[i];

/** 그 팀 차례가 되도록 순서를 맞춘다 */
export function giveTurn(r: Room, p: Player, ctx: Ctx): void {
  while (r.phase === 'thieves') next(r, ctx);
  for (let i = 0; i < 8 && r.phase === 'cops'; i++) {
    const order = r.teams.map((_, k) => r.teams[(k + r.round - 1) % r.teams.length]);
    if (r.settings.turnMode === 'simultaneous' || order[r.turn] === p.team) return;
    next(r, ctx);
  }
}
