/**
 * 게임 엔진. 규칙과 진행만 다루고 네트워크는 모른다.
 * 모든 함수는 Room 을 직접 고치고, 할 수 없는 행동이면 GameError 를 던진다.
 */
import { areAdjacent, isStation, neighborsOf, STATION_IDS, type StationId } from '../shared/board.ts';
import {
  cleanName,
  composition,
  formatPieces,
  isReportRound,
  ORIGINAL_SETTINGS,
  SETTING_LIMITS,
  silentFrom,
  TEAMS,
  turnOrderFor,
} from '../shared/rules.ts';
import type {
  FeedItem,
  FinalResult,
  OverReason,
  Phase,
  PlayerAction,
  Role,
  Score,
  Settings,
  TeacherAction,
  TeamId,
  TeamVerdict,
} from '../shared/types.ts';

export class GameError extends Error {}

export interface Ctx {
  now: number;
  /** 0 이상 1 미만 난수 */
  rand: () => number;
  /** 학생 접속용 비밀 토큰 만들기 */
  token: () => string;
}

export interface Player {
  id: string;
  token: string;
  name: string;
  bot: boolean;
  botNextAt: number;
  rejoinOpen: boolean;

  role: Role | null;
  team: TeamId | null;
  sawCard: boolean;
  pos: StationId | null;
  /** 말 배치 확정 / 도둑 이동 확정 */
  done: boolean;
  /** 도둑이 골라 둔 경로 (확정 전) */
  draft: StationId[];
  actionsLeft: number;
  arrested: { round: number; by: string; station: StationId } | null;
  vote: string | null;
}

export interface Piece {
  station: StationId;
  takenBy: string | null;
  round: number | null;
  /** 가져간 도둑이 체포되어 사라진 피스 */
  lost: boolean;
}

export interface Investigation {
  id: number;
  round: number;
  by: string;
  team: TeamId;
  station: StationId;
  found: boolean;
  /** 팀에게 알린 내용. 거짓말일 수 있다. null 이면 알리지 않음 */
  claim: boolean | null;
  shared: boolean;
  /** 보고와 공유 여부 결정까지 끝났는지 */
  closed: boolean;
}

export interface TeamVote {
  counted: boolean;
  /** 결선 투표 후보. null 이면 1차 투표 */
  runoff: string[] | null;
  tally: Record<string, number>;
  accused: string | null;
}

export interface Room {
  code: string;
  createdAt: number;
  updatedAt: number;
  version: number;
  settings: Settings;
  phase: Phase;
  round: number;
  turn: number;
  endsAt: number | null;
  pausedLeft: number | null;
  paused: boolean;
  nextId: number;
  teams: TeamId[];
  players: Player[];
  pieces: Piece[];
  trails: { id: string; round: number; path: StationId[] }[];
  investigations: Investigation[];
  radio: { round: number; spots: { id: string; station: StationId }[] } | null;
  feed: FeedItem[];
  lastReport: { round: number; total: number } | null;
  over: { reason: OverReason; round: number } | null;
  votes: Partial<Record<TeamId, TeamVote>>;
  step: number;
  final: FinalResult | null;
}

const MAX_PLAYERS = 40;

// ───────────────────────── 도구 ─────────────────────────

const pick = <T>(list: readonly T[], ctx: Ctx): T => list[Math.floor(ctx.rand() * list.length)];

export function shuffle<T>(list: readonly T[], ctx: Ctx): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(ctx.rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function need(ok: unknown, message: string): asserts ok {
  if (!ok) throw new GameError(message);
}

export const isCop = (p: Player): boolean => p.role === 'police' || p.role === 'corrupt';
export const thievesOf = (r: Room): Player[] => r.players.filter((p) => p.role === 'thief');
export const freeThieves = (r: Room): Player[] => thievesOf(r).filter((p) => !p.arrested);
export const copsOf = (r: Room): Player[] => r.players.filter(isCop);
export const membersOf = (r: Room, team: TeamId): Player[] => r.players.filter((p) => p.team === team);

export const heldPieces = (r: Room, id: string): number =>
  r.pieces.filter((x) => x.takenBy === id && !x.lost).length;
export const totalPieces = (r: Room): number => r.pieces.filter((x) => x.takenBy && !x.lost).length;

export function visitedStations(r: Room): Set<StationId> {
  const set = new Set<StationId>();
  for (const t of r.trails) for (const s of t.path) set.add(s);
  return set;
}

export const turnOrder = (r: Room): TeamId[] => (r.teams.length ? turnOrderFor(r.round, r.teams) : []);

export function activeTeams(r: Room): TeamId[] {
  if (r.phase !== 'cops') return [];
  const order = turnOrder(r);
  return r.settings.turnMode === 'simultaneous' ? order : [order[r.turn]];
}

export const phaseKey = (r: Room): string => `${r.phase}:${r.round}:${r.turn}:${r.step}`;

export const rolesRevealed = (r: Room): boolean => r.phase !== 'lobby' && r.phase !== 'draw';

/** 아직 보고하거나 공유 여부를 정하지 않은 조사 */
export const pendingOf = (r: Room, id: string): Investigation | null =>
  r.investigations.find((x) => x.by === id && !x.closed) ?? null;

type FeedInput = FeedItem extends infer T ? (T extends FeedItem ? Omit<T, 'id' | 'round'> : never) : never;

function post(r: Room, item: FeedInput): void {
  r.feed.push({ id: r.nextId++, round: r.round, ...item } as FeedItem);
}

const touch = (r: Room, ctx: Ctx) => {
  r.version++;
  r.updatedAt = ctx.now;
};

function setTimer(r: Room, seconds: number, ctx: Ctx): void {
  if (seconds <= 0) {
    r.endsAt = null;
    r.pausedLeft = null;
  } else if (r.paused) {
    r.endsAt = null;
    r.pausedLeft = seconds * 1000;
  } else {
    r.endsAt = ctx.now + seconds * 1000;
    r.pausedLeft = null;
  }
}

const findPlayer = (r: Room, id: string): Player => {
  const p = r.players.find((x) => x.id === id);
  need(p, '학생을 찾을 수 없습니다.');
  return p;
};

// ───────────────────────── 방과 입장 ─────────────────────────

export function createRoom(code: string, settings: Partial<Settings>, ctx: Ctx): Room {
  const r: Room = {
    code,
    createdAt: ctx.now,
    updatedAt: ctx.now,
    version: 1,
    settings: { ...ORIGINAL_SETTINGS },
    phase: 'lobby',
    round: 0,
    turn: 0,
    endsAt: null,
    pausedLeft: null,
    paused: false,
    nextId: 1,
    teams: [],
    players: [],
    pieces: [],
    trails: [],
    investigations: [],
    radio: null,
    feed: [],
    lastReport: null,
    over: null,
    votes: {},
    step: 0,
    final: null,
  };
  applySettings(r, settings);
  return r;
}

function newPlayer(r: Room, name: string, bot: boolean, ctx: Ctx): Player {
  const p: Player = {
    id: `p${r.nextId++}`,
    token: ctx.token(),
    name,
    bot,
    botNextAt: 0,
    rejoinOpen: false,
    role: null,
    team: null,
    sawCard: false,
    pos: null,
    done: false,
    draft: [],
    actionsLeft: 0,
    arrested: null,
    vote: null,
  };
  r.players.push(p);
  return p;
}

/** 이름으로 입장. 이미 있는 이름은 선생님이 재입장을 허용했을 때만 이어받는다. */
export function join(r: Room, rawName: unknown, ctx: Ctx): Player {
  const name = cleanName(rawName);
  need(name, '이름을 적어 주세요.');
  const same = r.players.find((p) => p.name === name);
  if (same) {
    need(
      same.rejoinOpen,
      '이미 들어와 있는 이름입니다. 다른 기기로 다시 들어오려면 선생님께 "재입장 허용"을 부탁하세요.',
    );
    same.rejoinOpen = false;
    same.bot = false;
    same.token = ctx.token();
    touch(r, ctx);
    return same;
  }
  need(r.phase === 'lobby', '게임이 이미 시작되어 새로 들어올 수 없습니다.');
  need(r.players.length < MAX_PLAYERS, '방이 가득 찼습니다.');
  const p = newPlayer(r, name, false, ctx);
  touch(r, ctx);
  return p;
}

function applySettings(r: Room, patch: Partial<Settings>): void {
  const next = { ...r.settings };
  for (const [key, limit] of Object.entries(SETTING_LIMITS) as [keyof typeof SETTING_LIMITS, { min: number; max: number }][]) {
    const v = patch[key];
    if (v === undefined) continue;
    need(typeof v === 'number' && Number.isFinite(v), '설정 값이 올바르지 않습니다.');
    next[key] = Math.round(Math.min(limit.max, Math.max(limit.min, v)));
  }
  if (patch.turnMode === 'sequential' || patch.turnMode === 'simultaneous') next.turnMode = patch.turnMode;
  if (patch.arrestReward === 'all' || patch.arrestReward === 'team') next.arrestReward = patch.arrestReward;
  next.target = Math.min(next.target, next.pieces);
  r.settings = next;
}

// ───────────────────────── 추첨 ─────────────────────────

function resetGame(r: Room): void {
  Object.assign(r, {
    round: 0,
    turn: 0,
    endsAt: null,
    pausedLeft: null,
    paused: false,
    teams: [],
    pieces: [],
    trails: [],
    investigations: [],
    radio: null,
    feed: [],
    lastReport: null,
    over: null,
    votes: {},
    step: 0,
    final: null,
  } satisfies Partial<Room>);
  for (const p of r.players) {
    Object.assign(p, {
      role: null,
      team: null,
      sawCard: false,
      pos: null,
      done: false,
      draft: [],
      actionsLeft: 0,
      arrested: null,
      vote: null,
      botNextAt: 0,
    } satisfies Partial<Player>);
  }
}

/** 신분 추첨: 도둑을 뽑고, 경찰을 팀에 고르게 나눈 뒤, 서로 다른 팀에 부패 경찰을 1명씩 넣는다. */
function drawRoles(r: Room, ctx: Ctx): void {
  const comp = composition(r.players.length, r.settings);
  need(!comp.error, comp.error ?? '');
  resetGame(r);
  r.phase = 'draw';
  r.teams = TEAMS.slice(0, r.settings.teams).map((t) => t.id);

  const order = shuffle(r.players, ctx);
  for (const p of order.slice(0, r.settings.thieves)) p.role = 'thief';
  // 5명짜리 팀이 늘 같은 팀이 되지 않도록 팀 순서도 섞는다
  const teamOrder = shuffle(r.teams, ctx);
  order.slice(r.settings.thieves).forEach((p, i) => {
    p.role = 'police';
    p.team = teamOrder[i % teamOrder.length];
  });
  for (const team of shuffle(r.teams, ctx).slice(0, r.settings.corrupt)) {
    pick(membersOf(r, team), ctx).role = 'corrupt';
  }
  r.pieces = hidePieces(r.settings.pieces, ctx).map((s) => ({ station: s, takenBy: null, round: null, lost: false }));
}

/** 피스를 숨긴다. 되도록 서로 이웃하지 않게 퍼뜨린다. */
export function hidePieces(count: number, ctx: Ctx): StationId[] {
  let best: StationId[] = [];
  for (let attempt = 0; attempt < 30 && best.length < count; attempt++) {
    const chosen: StationId[] = [];
    const blocked = new Set<StationId>();
    for (const s of shuffle(STATION_IDS, ctx)) {
      if (chosen.length === count) break;
      if (blocked.has(s)) continue;
      chosen.push(s);
      blocked.add(s);
      for (const n of neighborsOf(s)) blocked.add(n);
    }
    if (chosen.length > best.length) best = chosen;
  }
  if (best.length < count) {
    const rest = shuffle(STATION_IDS.filter((s) => !best.includes(s)), ctx);
    best = [...best, ...rest.slice(0, count - best.length)];
  }
  return best;
}

// ───────────────────────── 말 배치 ─────────────────────────

function openCopPlacement(r: Room, ctx: Ctx): void {
  r.phase = 'placeCops';
  post(r, { kind: 'thieves', names: thievesOf(r).map((p) => p.name) });
  setTimer(r, r.settings.placeSeconds, ctx);
}

const pieceAt = (r: Room, s: StationId): Piece | undefined => r.pieces.find((p) => p.station === s && !p.takenBy);

function openThiefPlacement(r: Room, ctx: Ctx): void {
  for (const p of copsOf(r)) {
    if (!p.pos) p.pos = pick(STATION_IDS, ctx);
    p.done = true;
  }
  r.phase = 'placeThieves';
  setTimer(r, r.settings.placeSeconds, ctx);
}

function closeThiefPlacement(r: Room, ctx: Ctx): void {
  const free = STATION_IDS.filter((s) => !pieceAt(r, s));
  for (const p of thievesOf(r)) {
    if (!p.pos) p.pos = pick(free, ctx);
    p.done = true;
    r.trails.push({ id: p.id, round: 0, path: [p.pos] });
  }
  startRound(r, 1, ctx);
}

// ───────────────────────── 라운드 ─────────────────────────

function startRound(r: Room, round: number, ctx: Ctx): void {
  r.round = round;
  r.turn = 0;
  r.phase = 'thieves';
  post(r, { kind: 'round' });
  if (round === silentFrom(r.settings)) post(r, { kind: 'silence' });
  for (const p of r.players) {
    p.done = p.role === 'thief' ? Boolean(p.arrested) : true;
    p.draft = [];
    p.actionsLeft = 0;
  }
  setTimer(r, r.settings.thiefSeconds, ctx);
}

/** 최대 2칸, 이어진 역으로만 */
export function isValidPath(from: StationId, path: readonly StationId[]): boolean {
  if (path.length > 2) return false;
  let at = from;
  for (const s of path) {
    if (!isStation(s) || !areAdjacent(at, s)) return false;
    at = s;
  }
  return true;
}

function moveThief(r: Room, p: Player, path: StationId[], ctx: Ctx): void {
  for (const s of path) {
    const piece = pieceAt(r, s);
    if (piece) {
      piece.takenBy = p.id;
      piece.round = r.round;
    }
  }
  if (path.length) p.pos = path[path.length - 1];
  r.trails.push({ id: p.id, round: r.round, path: path.length ? [...path] : [p.pos!] });
  p.done = true;
  p.draft = [];
  if (totalPieces(r) >= r.settings.target) finishGame(r, 'target', ctx);
}

function closeThiefMoves(r: Room, ctx: Ctx): void {
  for (const p of freeThieves(r)) {
    if (p.done) continue;
    // 시간이 다 되면 골라 둔 길로 움직인다
    moveThief(r, p, isValidPath(p.pos!, p.draft) ? p.draft : [], ctx);
    if (r.over) return;
  }
  r.radio = { round: r.round, spots: freeThieves(r).map((p) => ({ id: p.id, station: p.pos! })) };
  r.phase = 'cops';
  r.turn = 0;
  for (const p of copsOf(r)) {
    p.actionsLeft = r.settings.actionsPerCop;
    p.done = false;
  }
  setTimer(r, r.settings.copSeconds, ctx);
}

/** 할 일을 마친 경찰을 표시하고, 차례인 팀이 모두 끝났으면 넘어간다 */
function settleCops(r: Room, ctx: Ctx): void {
  if (r.phase !== 'cops') return;
  for (const p of copsOf(r)) p.done = p.actionsLeft === 0 && !pendingOf(r, p.id);
  const active = activeTeams(r);
  if (copsOf(r).every((p) => !active.includes(p.team!) || p.done)) closeCopTurn(r, ctx);
}

function closeCopTurn(r: Room, ctx: Ctx): void {
  for (const team of activeTeams(r)) {
    for (const p of membersOf(r, team)) {
      p.actionsLeft = 0;
      p.done = true;
    }
  }
  if (r.settings.turnMode === 'sequential' && r.turn < r.teams.length - 1) {
    r.turn++;
    setTimer(r, r.settings.copSeconds, ctx);
    return;
  }
  endRound(r, ctx);
}

function endRound(r: Room, ctx: Ctx): void {
  if (r.round >= r.settings.rounds) {
    finishGame(r, 'rounds', ctx);
    return;
  }
  if (isReportRound(r.round, r.settings)) {
    const total = totalPieces(r);
    r.lastReport = { round: r.round, total };
    post(r, { kind: 'report', total });
  }
  r.phase = 'roundEnd';
  r.turn = 0;
  setTimer(r, r.settings.autoNext, ctx);
}

function investigate(r: Room, p: Player, at: StationId): void {
  r.investigations.push({
    id: r.nextId++,
    round: r.round,
    by: p.id,
    team: p.team!,
    station: at,
    found: visitedStations(r).has(at),
    claim: null,
    shared: false,
    closed: false,
  });
}

function arrest(r: Room, p: Player, at: StationId, ctx: Ctx): void {
  // 부패 경찰은 도둑이 있어도 체포하지 못하고, 결과는 똑같이 "체포 실패"로 공개된다
  const caught = p.role === 'police' ? freeThieves(r).filter((t) => t.pos === at) : [];
  if (!caught.length) {
    post(r, { kind: 'arrestFailed', by: p.name, team: p.team!, station: at });
    return;
  }
  for (const t of caught) {
    t.arrested = { round: r.round, by: p.id, station: at };
    t.done = true;
    for (const piece of r.pieces) if (piece.takenBy === t.id) piece.lost = true;
  }
  if (r.radio) r.radio.spots = r.radio.spots.filter((s) => !caught.some((t) => t.id === s.id));
  post(r, { kind: 'arrest', by: p.name, team: p.team!, station: at, caught: caught.map((t) => t.name) });
  if (!freeThieves(r).length) finishGame(r, 'allArrested', ctx);
}

// ───────────────────────── 끝내기와 투표 ─────────────────────────

function finishGame(r: Room, reason: OverReason, ctx: Ctx): void {
  r.over = { reason, round: r.round };
  post(r, { kind: 'over', reason });
  r.phase = 'vote';
  r.turn = 0;
  r.step = 0;
  r.votes = {};
  for (const team of r.teams) r.votes[team] = { counted: false, runoff: null, tally: {}, accused: null };
  for (const p of r.players) {
    p.actionsLeft = 0;
    p.vote = null;
    p.done = !isCop(p);
    p.draft = [];
  }
  setTimer(r, 0, ctx);
}

/** 투표할 수 있는 대상: 자기를 뺀 팀원과 '없음'. 결선 투표에서는 동점자만. */
export function ballotOf(r: Room, p: Player): string[] {
  const vote = p.team ? r.votes[p.team] : undefined;
  if (r.phase !== 'vote' || !vote || vote.counted) return [];
  const all = [...membersOf(r, p.team!).filter((m) => m.id !== p.id).map((m) => m.id), 'none'];
  return vote.runoff ? all.filter((id) => vote.runoff!.includes(id)) : all;
}

function countVotes(r: Room, ctx: Ctx): void {
  for (const team of r.teams) {
    const vote = r.votes[team]!;
    if (vote.counted) continue;
    const tally: Record<string, number> = {};
    for (const p of membersOf(r, team)) if (p.vote) tally[p.vote] = (tally[p.vote] ?? 0) + 1;
    const top = Math.max(0, ...Object.values(tally));
    const leaders = Object.keys(tally).filter((id) => tally[id] === top);
    vote.tally = tally;
    if (leaders.length > 1 && !vote.runoff) {
      // 동점이면 동점자만 놓고 한 번 더 투표한다
      vote.runoff = leaders;
      for (const p of membersOf(r, team)) {
        p.vote = null;
        p.done = ballotOf(r, p).length === 0;
      }
      continue;
    }
    vote.counted = true;
    vote.accused = leaders.length === 1 && leaders[0] !== 'none' ? leaders[0] : null;
    for (const p of membersOf(r, team)) p.done = true;
  }
  if (r.teams.every((t) => r.votes[t]!.counted)) {
    r.phase = 'result';
    r.step = 0;
    r.final = computeFinal(r);
    setTimer(r, 0, ctx);
  }
}

export function verdictsOf(r: Room): TeamVerdict[] {
  return r.teams.map((team) => {
    const vote = r.votes[team]!;
    const corrupt = membersOf(r, team).find((p) => p.role === 'corrupt')?.id ?? null;
    return { team, tally: vote.tally, accused: vote.accused, corrupt, correct: vote.accused === corrupt };
  });
}

function computeFinal(r: Room): FinalResult {
  const verdicts = verdictsOf(r);
  const accused = new Set(verdicts.map((v) => v.accused).filter((id): id is string => id !== null));
  const total = totalPieces(r);
  const corrupt = r.players.filter((p) => p.role === 'corrupt');
  const hidden = corrupt.filter((p) => !accused.has(p.id));
  const free = freeThieves(r);
  // 부패 경찰이 모두 검거되면 상납하지 않는다
  const tribute = hidden.length ? total / 2 : 0;
  const thiefShare = free.length ? (total - tribute) / free.length : 0;
  const split = (n: number) => (n === 1 ? '혼자 가짐' : `${n}명이 나눔`);

  const scores: Score[] = r.players.map((p) => {
    const s: Score = { id: p.id, role: p.role!, team: p.team, pieces: 0, notes: [] };
    if (p.role === 'thief') {
      if (p.arrested) s.notes.push('체포되어 피스를 모두 잃음');
      else {
        s.pieces = thiefShare;
        s.notes.push(
          !total
            ? '훔친 피스 없음'
            : tribute
              ? `훔친 ${total}개 중 상납하고 남은 ${formatPieces(total - tribute)}개를 ${split(free.length)}`
              : `훔친 ${total}개를 ${split(free.length)}`,
        );
      }
    } else if (p.role === 'corrupt') {
      if (accused.has(p.id)) s.notes.push('부패 경찰로 검거됨');
      else {
        s.pieces = tribute / hidden.length;
        s.notes.push(tribute ? `상납받은 ${formatPieces(tribute)}개를 ${split(hidden.length)}` : '상납받은 피스 없음');
      }
    } else {
      const arrests = thievesOf(r).filter(
        (t) =>
          t.arrested &&
          (r.settings.arrestReward === 'all' || r.players.find((x) => x.id === t.arrested!.by)?.team === p.team),
      ).length;
      if (accused.has(p.id)) {
        s.notes.push(arrests ? '부패 경찰로 잘못 지목되어 체포 피스를 받지 못함' : '부패 경찰로 잘못 지목됨');
      } else if (arrests) {
        s.pieces += arrests;
        s.notes.push(`도둑 ${arrests}명 체포 +${arrests}`);
      }
      const v = verdicts.find((x) => x.team === p.team)!;
      if (v.corrupt && v.correct) {
        s.pieces += 1;
        s.notes.push('우리 팀 부패 경찰 검거 +1');
      }
    }
    return s;
  });

  return {
    total,
    tribute,
    scores,
    roles: Object.fromEntries(r.players.map((p) => [p.id, p.role!])),
    trails: r.trails,
    pieces: r.pieces.map((x) => ({ station: x.station, takenBy: x.takenBy, round: x.round })),
    lies: r.investigations
      .filter((x) => x.claim !== null && x.claim !== x.found)
      .map((x) => ({ round: x.round, by: x.by, station: x.station, found: x.found, claim: x.claim! })),
  };
}

// ───────────────────────── 학생 행동 ─────────────────────────

export function playerAct(r: Room, id: string, a: PlayerAction, ctx: Ctx): void {
  const p = findPlayer(r, id);
  need(!r.paused || a.type === 'sawCard', '잠시 멈춤 상태입니다. 선생님을 봐 주세요.');
  switch (a.type) {
    case 'leave':
      need(r.phase === 'lobby', '게임이 시작된 뒤에는 나갈 수 없습니다.');
      r.players = r.players.filter((x) => x.id !== p.id);
      break;

    case 'sawCard':
      need(p.role, '아직 추첨 전입니다.');
      if (p.sawCard) return;
      p.sawCard = true;
      break;

    case 'place': {
      need(isStation(a.station), '없는 역입니다.');
      const mine = (r.phase === 'placeCops' && isCop(p)) || (r.phase === 'placeThieves' && p.role === 'thief');
      need(mine, '지금은 말을 놓을 수 없습니다.');
      need(!p.done, '이미 배치를 확정했습니다.');
      need(p.role !== 'thief' || !pieceAt(r, a.station), '피스가 있는 역에는 말을 놓을 수 없습니다.');
      p.pos = a.station;
      break;
    }

    case 'confirmPlace': {
      const mine = (r.phase === 'placeCops' && isCop(p)) || (r.phase === 'placeThieves' && p.role === 'thief');
      need(mine, '지금은 말을 놓을 수 없습니다.');
      need(p.pos, '먼저 역을 골라 주세요.');
      p.done = true;
      if (r.phase === 'placeCops' && copsOf(r).every((x) => x.done)) openThiefPlacement(r, ctx);
      else if (r.phase === 'placeThieves' && thievesOf(r).every((x) => x.done)) closeThiefPlacement(r, ctx);
      break;
    }

    case 'unconfirmPlace': {
      const mine = (r.phase === 'placeCops' && isCop(p)) || (r.phase === 'placeThieves' && p.role === 'thief');
      need(mine, '지금은 배치를 바꿀 수 없습니다.');
      p.done = false;
      break;
    }

    case 'draft':
    case 'move': {
      need(r.phase === 'thieves' && p.role === 'thief', '지금은 도둑이 움직이는 때가 아닙니다.');
      need(!p.arrested, '체포되어 움직일 수 없습니다.');
      need(!p.done, '이번 라운드 이동을 이미 마쳤습니다.');
      need(Array.isArray(a.path) && isValidPath(p.pos!, a.path), '이어진 역으로 최대 2칸까지 움직일 수 있습니다.');
      if (a.type === 'draft') {
        p.draft = [...a.path];
        break;
      }
      moveThief(r, p, a.path, ctx);
      if (!r.over && freeThieves(r).every((x) => x.done)) closeThiefMoves(r, ctx);
      break;
    }

    case 'act': {
      need(r.phase === 'cops' && isCop(p), '지금은 경찰이 행동하는 때가 아닙니다.');
      need(activeTeams(r).includes(p.team!), '우리 팀 차례가 아닙니다.');
      need(!pendingOf(r, p.id), '조사 결과를 먼저 팀에 알려 주세요.');
      need(p.actionsLeft > 0, '이번 라운드 행동을 모두 마쳤습니다.');
      need(isStation(a.station), '없는 역입니다.');
      need(a.station === p.pos || areAdjacent(p.pos!, a.station), '지금 역이나 바로 옆 역에서만 행동할 수 있습니다.');
      need(a.action === 'investigate' || a.action === 'arrest', '알 수 없는 행동입니다.');
      p.pos = a.station;
      p.actionsLeft--;
      if (a.action === 'investigate') investigate(r, p, a.station);
      else arrest(r, p, a.station, ctx);
      settleCops(r, ctx);
      break;
    }

    case 'report': {
      const inv = r.investigations.find((x) => x.id === a.id && x.by === p.id);
      need(inv && !r.over, '보고할 조사가 없습니다.');
      need(inv.claim === null, '이미 팀에 알린 조사입니다.');
      need(typeof a.claim === 'boolean', '단서가 있는지 없는지 골라 주세요.');
      inv.claim = a.claim;
      // "단서 있음"이라고 알렸으면 거짓말이어도 똑같이 공유할지 묻는다.
      // 참일 때만 물으면 옆 팀원이 한 단계 더 걸리는 것을 보고 사실 여부를 알아챌 수 있다.
      inv.closed = !a.claim;
      settleCops(r, ctx);
      break;
    }

    case 'share': {
      const inv = r.investigations.find((x) => x.id === a.id && x.by === p.id);
      need(inv && !r.over, '공유할 단서가 없습니다.');
      need(inv.claim !== null && !inv.closed, '이미 공유 여부를 정했습니다.');
      need(a.share !== true || inv.found, '실제로 단서가 없는 역은 공유할 수 없습니다.');
      inv.closed = true;
      if (a.share === true) {
        inv.shared = true;
        post(r, { kind: 'shared', team: inv.team, station: inv.station });
      }
      settleCops(r, ctx);
      break;
    }

    case 'endTurn':
      need(r.phase === 'cops' && isCop(p) && activeTeams(r).includes(p.team!), '우리 팀 차례가 아닙니다.');
      need(!pendingOf(r, p.id), '조사 결과를 먼저 팀에 알려 주세요.');
      p.actionsLeft = 0;
      settleCops(r, ctx);
      break;

    case 'vote': {
      need(r.phase === 'vote' && isCop(p), '지금은 투표할 수 없습니다.');
      need(ballotOf(r, p).includes(a.target), '투표할 수 없는 대상입니다.');
      p.vote = a.target;
      p.done = true;
      break;
    }

    default:
      throw new GameError('알 수 없는 행동입니다.');
  }
  touch(r, ctx);
}

// ───────────────────────── 선생님 조작과 시간 ─────────────────────────

/** 지금 단계를 마감하고 다음으로. 선생님이 누르거나 시간이 다 됐을 때 쓴다. */
function advance(r: Room, ctx: Ctx): void {
  switch (r.phase) {
    case 'lobby':
      drawRoles(r, ctx);
      break;
    case 'draw':
      openCopPlacement(r, ctx);
      break;
    case 'placeCops':
      openThiefPlacement(r, ctx);
      break;
    case 'placeThieves':
      closeThiefPlacement(r, ctx);
      break;
    case 'thieves':
      closeThiefMoves(r, ctx);
      break;
    case 'cops':
      closeCopTurn(r, ctx);
      break;
    case 'roundEnd':
      startRound(r, r.round + 1, ctx);
      break;
    case 'vote':
      countVotes(r, ctx);
      break;
    case 'result':
      r.step = Math.min(r.step + 1, r.teams.length + 1);
      break;
  }
}

const BOT_NAMES = ['가온', '나래', '다솜', '라온', '마루', '바다', '새벽', '아라', '자람', '차돌', '하늘', '한별', '보람', '슬기', '이든', '초롱', '토리', '파랑', '해솔', '누리', '도담', '미르', '소담', '여울'];

export function teacherAct(r: Room, a: TeacherAction, ctx: Ctx): void {
  switch (a.type) {
    case 'settings':
      need(r.phase === 'lobby', '게임이 시작된 뒤에는 설정을 바꿀 수 없습니다.');
      applySettings(r, a.settings ?? {});
      break;

    case 'addBots': {
      need(r.phase === 'lobby', '게임이 시작된 뒤에는 추가할 수 없습니다.');
      const count = Math.max(0, Math.min(MAX_PLAYERS - r.players.length, Math.round(Number(a.count) || 0)));
      const used = new Set(r.players.map((p) => p.name));
      const names = BOT_NAMES.map((n) => `봇 ${n}`).filter((n) => !used.has(n));
      for (let i = 0; i < count; i++) newPlayer(r, names[i] ?? `봇 ${r.nextId}`, true, ctx);
      break;
    }

    case 'removeBots':
      need(r.phase === 'lobby', '게임이 시작된 뒤에는 뺄 수 없습니다.');
      r.players = r.players.filter((p) => !p.bot);
      break;

    case 'kick':
      need(r.phase === 'lobby', '게임이 시작된 뒤에는 내보낼 수 없습니다.');
      findPlayer(r, a.id);
      r.players = r.players.filter((p) => p.id !== a.id);
      break;

    case 'rename': {
      const p = findPlayer(r, a.id);
      const name = cleanName(a.name);
      need(name, '이름을 적어 주세요.');
      need(!r.players.some((x) => x.id !== p.id && x.name === name), '같은 이름이 이미 있습니다.');
      p.name = name;
      break;
    }

    case 'allowRejoin': {
      const p = findPlayer(r, a.id);
      p.rejoinOpen = !p.rejoinOpen;
      break;
    }

    case 'skip': {
      const p = findPlayer(r, a.id);
      if (r.phase === 'placeCops' && isCop(p) && !p.done) {
        if (!p.pos) p.pos = pick(STATION_IDS, ctx);
        p.done = true;
        if (copsOf(r).every((x) => x.done)) openThiefPlacement(r, ctx);
      } else if (r.phase === 'placeThieves' && p.role === 'thief' && !p.done) {
        if (!p.pos) p.pos = pick(STATION_IDS.filter((s) => !pieceAt(r, s)), ctx);
        p.done = true;
        if (thievesOf(r).every((x) => x.done)) closeThiefPlacement(r, ctx);
      } else if (r.phase === 'thieves' && p.role === 'thief' && !p.done) {
        moveThief(r, p, isValidPath(p.pos!, p.draft) ? p.draft : [], ctx);
        if (!r.over && freeThieves(r).every((x) => x.done)) closeThiefMoves(r, ctx);
      } else if (r.phase === 'cops' && isCop(p) && activeTeams(r).includes(p.team!) && !p.done) {
        p.actionsLeft = 0;
        const inv = pendingOf(r, p.id);
        if (inv) inv.closed = true;
        settleCops(r, ctx);
      } else {
        throw new GameError('지금은 넘길 차례가 없습니다.');
      }
      break;
    }

    case 'swap': {
      need(r.phase === 'draw', '신분 추첨 단계에서만 바꿀 수 있습니다.');
      const x = findPlayer(r, a.a);
      const y = findPlayer(r, a.b);
      need(x.id !== y.id, '서로 다른 두 학생을 골라 주세요.');
      [x.role, y.role] = [y.role, x.role];
      [x.team, y.team] = [y.team, x.team];
      x.sawCard = false;
      y.sawCard = false;
      break;
    }

    case 'redraw':
      need(r.phase === 'draw', '신분 추첨 단계에서만 다시 뽑을 수 있습니다.');
      drawRoles(r, ctx);
      break;

    case 'advance':
      // 화면이 늦게 바뀌는 사이 두 번 눌러 단계를 건너뛰는 일을 막는다
      if (a.key !== phaseKey(r)) return;
      advance(r, ctx);
      break;

    case 'pause':
      if (r.paused) return;
      r.paused = true;
      if (r.endsAt !== null) {
        r.pausedLeft = Math.max(0, r.endsAt - ctx.now);
        r.endsAt = null;
      }
      break;

    case 'resume':
      if (!r.paused) return;
      r.paused = false;
      if (r.pausedLeft !== null) {
        r.endsAt = ctx.now + r.pausedLeft;
        r.pausedLeft = null;
      }
      break;

    case 'addTime': {
      const ms = Math.max(-600, Math.min(600, Number(a.seconds) || 0)) * 1000;
      if (r.endsAt !== null) r.endsAt = Math.max(ctx.now + 1000, r.endsAt + ms);
      else if (r.pausedLeft !== null) r.pausedLeft = Math.max(1000, r.pausedLeft + ms);
      else throw new GameError('지금은 제한 시간이 없는 단계입니다.');
      break;
    }

    case 'endGame':
      need(r.round > 0 && !r.over, '진행 중인 라운드가 없습니다.');
      finishGame(r, 'teacher', ctx);
      break;

    case 'revealAll':
      need(r.phase === 'result', '결과 단계가 아닙니다.');
      r.step = r.teams.length + 1;
      break;

    case 'newGame':
      need(r.phase !== 'lobby', '이미 대기 화면입니다.');
      resetGame(r);
      r.phase = 'lobby';
      break;

    default:
      throw new GameError('알 수 없는 조작입니다.');
  }
  touch(r, ctx);
}

/** 시간이 다 되는 순간 누른 것이 중계 서버를 거쳐 도착할 때까지 기다려 주는 여유 */
const GRACE_MS = 1500;

/** 시간이 다 된 단계를 마감한다. 바뀐 것이 있으면 true */
export function tick(r: Room, ctx: Ctx): boolean {
  if (r.paused || r.endsAt === null || ctx.now < r.endsAt + GRACE_MS) return false;
  advance(r, ctx);
  touch(r, ctx);
  return true;
}
