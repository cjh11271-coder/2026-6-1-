/**
 * 연습용 봇. 선생님이 혼자 시험해 보거나 빈자리를 채울 때 쓴다.
 * 봇도 학생과 똑같이 playerView 로 받은 정보만 보고 행동한다.
 */
import { neighborsOf, STATION_IDS, type StationId } from '../shared/board.ts';
import type { PlayerAction, PlayerView } from '../shared/types.ts';
import { playerView } from './views.ts';
import type { Ctx, Player, Room } from './game.ts';

const N = STATION_IDS.length;
const INDEX = new Map(STATION_IDS.map((s, i) => [s, i]));
const NEAR: number[][] = STATION_IDS.map((s) => neighborsOf(s).map((n) => INDEX.get(n)!));

/** 모든 역 사이의 최단 칸 수 */
const DIST: Uint8Array[] = STATION_IDS.map((_, from) => {
  const d = new Uint8Array(N).fill(255);
  d[from] = 0;
  const queue = [from];
  for (let head = 0; head < queue.length; head++) {
    for (const n of NEAR[queue[head]]) {
      if (d[n] === 255) {
        d[n] = d[queue[head]] + 1;
        queue.push(n);
      }
    }
  }
  return d;
});

export const distance = (a: StationId, b: StationId): number => DIST[INDEX.get(a)!][INDEX.get(b)!];

const argmax = <T>(list: readonly T[], score: (x: T) => number): T => {
  let best = list[0];
  let top = -Infinity;
  for (const x of list) {
    const v = score(x);
    if (v > top) {
      top = v;
      best = x;
    }
  }
  return best;
};

// ───────────── 경찰: 도둑이 있을 법한 곳 추측 ─────────────

function belief(v: PlayerView): Float64Array {
  const free = v.players.filter((p) => p.isThief && !p.arrested).length;
  let b = new Float64Array(N).fill(1 / N);
  const normalize = () => {
    const sum = b.reduce((x, y) => x + y, 0);
    if (sum > 1e-12) b = b.map((x) => (x * free) / sum);
    else b.fill(free / N);
  };
  const noClueAt = new Map<number, number>();
  const clueKnown = new Set<number>();

  const own = new Map(v.me.investigations.map((x) => [x.id, x.found]));
  type Fact = { id: number; round: number; at: number; clue: boolean | null; weight: number };
  const facts: Fact[] = [];
  for (const x of v.team?.reports ?? []) {
    const clue = own.get(x.id) ?? x.claim;
    if (clue !== null && clue !== undefined) {
      facts.push({ id: x.id, round: x.round, at: INDEX.get(x.station)!, clue, weight: own.has(x.id) ? 1 : 0.8 });
    }
  }
  for (const f of v.feed) {
    if (f.kind === 'shared') facts.push({ id: f.id, round: f.round, at: INDEX.get(f.station)!, clue: true, weight: 1 });
    if (f.kind === 'arrestFailed') {
      facts.push({ id: f.id, round: f.round, at: INDEX.get(f.station)!, clue: null, weight: 0.75 });
    }
  }
  facts.sort((x, y) => x.id - y.id);

  let k = 0;
  for (let round = 1; round <= v.round; round++) {
    const next = new Float64Array(N);
    for (let s = 0; s < N; s++) {
      if (b[s] < 1e-9) continue;
      next[s] += b[s] * 0.1;
      const share = b[s] / NEAR[s].length;
      for (const n of NEAR[s]) {
        next[n] += share * 0.2;
        const onward = NEAR[n].filter((x) => x !== s);
        for (const m of onward) next[m] += (share * 0.7) / onward.length;
        if (!onward.length) next[s] += share * 0.7;
      }
    }
    b = next;
    for (; k < facts.length && facts[k].round <= round; k++) {
      const { at, clue, weight } = facts[k];
      if (clue === null) b[at] *= 1 - weight;
      else if (!clue) {
        b[at] *= 1 - weight;
        noClueAt.set(at, round);
      } else if (!clueKnown.has(at) || noClueAt.has(at)) {
        const since = noClueAt.get(at);
        const age = since === undefined ? round : round - since;
        const spread = since === undefined ? 1.5 + age * 0.9 : 1 + age * 0.8;
        const boost = since === undefined ? 4 : 10;
        for (let s = 0; s < N; s++) b[s] *= 1 + weight * boost * Math.exp(-DIST[at][s] / spread);
        clueKnown.add(at);
        noClueAt.delete(at);
      }
    }
    normalize();
  }
  return b;
}

function copTurn(v: PlayerView, ctx: Ctx): PlayerAction {
  const here = INDEX.get(v.me.pos!)!;
  const options = [here, ...NEAR[here]];
  const act = (at: number, action: 'investigate' | 'arrest'): PlayerAction => ({
    type: 'act',
    action,
    station: STATION_IDS[at],
  });

  if (v.me.role === 'corrupt' || ctx.rand() < 0.25) {
    return act(options[Math.floor(ctx.rand() * options.length)], ctx.rand() < 0.3 ? 'arrest' : 'investigate');
  }

  const b = belief(v);
  const seen = new Map<number, { round: number; clue: boolean }>();
  for (const x of v.team!.reports) if (x.claim !== null) seen.set(INDEX.get(x.station)!, { round: x.round, clue: x.claim });

  let best: PlayerAction = act(here, 'investigate');
  let top = -Infinity;
  for (const s of options) {
    let near = 0;
    for (let x = 0; x < N; x++) near += b[x] * Math.exp(-DIST[s][x] / 1.6);
    const last = seen.get(s);
    const news = last?.round === v.round ? 0 : last?.clue ? 0.02 : 0.11;
    const jitter = ctx.rand() * 0.004;
    const arrestValue = b[s] + near * 0.06 + jitter;
    const lookValue = news * Math.min(1.5, near) + near * 0.06 + jitter;
    if (arrestValue > top) {
      top = arrestValue;
      best = act(s, 'arrest');
    }
    if (lookValue > top) {
      top = lookValue;
      best = act(s, 'investigate');
    }
  }
  return best;
}

function copPlacement(v: PlayerView, ctx: Ctx): StationId {
  const mates = v.team!.placing.filter((x) => x.id !== v.me.id && x.pos).map((x) => INDEX.get(x.pos!)!);
  const candidates = Array.from({ length: 10 }, () => Math.floor(ctx.rand() * N));
  return STATION_IDS[
    argmax(candidates, (s) => Math.min(12, ...mates.map((m) => DIST[s][m])) + NEAR[s].length * 0.7)
  ];
}

function copVote(v: PlayerView, ctx: Ctx): string {
  const suspicion = new Map<string, number>();
  const blame = (id: string, n: number) => suspicion.set(id, (suspicion.get(id) ?? 0) + n);
  const reports = v.team!.reports.filter((x) => x.claim !== null);
  const own = new Map(v.me.investigations.map((x) => [x.station, x]));
  for (const no of reports.filter((x) => !x.claim)) {
    // 도둑이 지나간 흔적은 사라지지 않으므로, 먼저 "있음"이던 역이 나중에 "없음"이면 둘 중 하나는 거짓말이다
    if (v.feed.some((f) => f.kind === 'shared' && f.station === no.station && f.round <= no.round)) blame(no.by, 3);
    for (const yes of reports) {
      if (yes.claim && yes.station === no.station && yes.round <= no.round && yes.by !== no.by) {
        blame(no.by, 1);
        blame(yes.by, 1);
      }
    }
    const mine = own.get(no.station);
    if (mine?.found && mine.round <= no.round) blame(no.by, 3);
  }
  const ballot = v.me.ballot;
  if (v.me.role === 'corrupt') {
    const others = ballot.filter((x) => x !== 'none');
    return others.length ? others[Math.floor(ctx.rand() * others.length)] : ballot[0];
  }
  const best = argmax(ballot, (id) => (suspicion.get(id) ?? 0) + ctx.rand() * 0.5);
  return (suspicion.get(best) ?? 0) > 0 ? best : ballot[Math.floor(ctx.rand() * ballot.length)];
}

// ───────────── 도둑 ─────────────

function thiefSense(v: PlayerView) {
  const corrupt = new Set(v.me.allies.filter((a) => a.role === 'corrupt').map((a) => a.id));
  const cops = v.players.filter((p) => p.team && p.pos && !corrupt.has(p.id)).map((p) => INDEX.get(p.pos!)!);
  const loot = v.thief!.pieces.filter((x) => !x.taken).map((x) => INDEX.get(x.station)!);
  const friends = v.thief!.thieves.filter((t) => t.id !== v.me.id && t.pos).map((t) => INDEX.get(t.pos!)!);
  const danger = (s: number) => {
    let sum = 0;
    for (const c of cops) {
      const d = DIST[s][c];
      if (d <= 2) sum += d === 0 ? 1 : d === 1 ? 0.8 : 0.45;
    }
    return sum;
  };
  const promise = (s: number, taken: ReadonlySet<number> = new Set()) => {
    let sum = 0;
    for (const p of loot) {
      if (taken.has(p)) continue;
      const contested = friends.some((f) => DIST[f][p] < DIST[s][p]);
      sum += (contested ? 0.45 : 1) * Math.exp(-DIST[s][p] / 2.2);
    }
    return sum;
  };
  return { loot: new Set(loot), friends, danger, promise };
}

function thiefPlacement(v: PlayerView, ctx: Ctx): StationId {
  const { loot, friends, danger, promise } = thiefSense(v);
  const free = STATION_IDS.map((_, i) => i).filter((i) => !loot.has(i));
  return STATION_IDS[
    argmax(
      free,
      (s) =>
        promise(s) * 1.2 -
        danger(s) * 0.9 -
        friends.reduce((x, f) => x + Math.exp(-DIST[s][f] / 3), 0) +
        ctx.rand() * 0.4,
    )
  ];
}

function thiefMove(v: PlayerView, ctx: Ctx): StationId[] {
  const { loot, danger, promise } = thiefSense(v);
  const here = INDEX.get(v.me.pos!)!;
  const paths: number[][] = [[]];
  for (const a of NEAR[here]) {
    paths.push([a]);
    for (const b of NEAR[a]) paths.push([a, b]);
  }
  const missing = v.settings.target - v.thief!.total;
  const best = argmax(paths, (path) => {
    const end = path.length ? path[path.length - 1] : here;
    const got = new Set(path.filter((s) => loot.has(s)));
    return (
      (got.size >= missing ? 100 : 0) +
      got.size * 1.25 +
      promise(end, got) * 0.8 -
      danger(end) * 0.85 +
      ctx.rand() * 0.5
    );
  });
  return best.map((i) => STATION_IDS[i]);
}

// ───────────── 지금 할 일 고르기 ─────────────

/** 이 봇이 지금 할 행동. 할 일이 없으면 null */
export function botDecision(r: Room, p: Player, ctx: Ctx): PlayerAction | null {
  if (r.phase === 'draw') return p.sawCard ? null : { type: 'sawCard' };
  if (r.phase === 'lobby' || r.phase === 'roundEnd' || r.phase === 'result') return null;
  if (p.done && r.phase !== 'cops') return null;

  const v = playerView(r, p);

  if (v.me.pendingId !== null && !r.over) {
    const inv = v.me.investigations.find((x) => x.id === v.me.pendingId)!;
    if (inv.claim === null) {
      const lies = p.role === 'corrupt' && ctx.rand() < (inv.found ? 0.75 : 0.25);
      return { type: 'report', id: inv.id, claim: lies ? !inv.found : inv.found };
    }
    return { type: 'share', id: inv.id, share: inv.found && ctx.rand() < (p.role === 'corrupt' ? 0.2 : 0.6) };
  }

  switch (r.phase) {
    case 'placeCops':
      if (!p.team) return null;
      return p.pos ? { type: 'confirmPlace' } : { type: 'place', station: copPlacement(v, ctx) };
    case 'placeThieves':
      if (p.role !== 'thief') return null;
      return p.pos ? { type: 'confirmPlace' } : { type: 'place', station: thiefPlacement(v, ctx) };
    case 'thieves':
      return p.role === 'thief' && !p.arrested ? { type: 'move', path: thiefMove(v, ctx) } : null;
    case 'cops':
      return p.team && v.activeTeams.includes(p.team) && p.actionsLeft > 0 ? copTurn(v, ctx) : null;
    case 'vote':
      return p.team && v.me.ballot.length ? { type: 'vote', target: copVote(v, ctx) } : null;
  }
}
