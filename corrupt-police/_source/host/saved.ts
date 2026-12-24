/** 진행 중인 게임을 이 브라우저에 저장해 두고, 파일로 내보내거나 다시 연다. */
import { checkKeys } from '../net/host.ts';
import type { HostKeys } from '../net/crypto.ts';
import { GameError, type Room } from '../game/game.ts';
import { personalView, publicView, teacherExtras } from '../game/views.ts';
import { isStation } from '../shared/board.ts';
import type { Phase } from '../shared/types.ts';

export interface Saved {
  app: 'corrupt-police';
  savedAt: number;
  /** 교사용 화면을 새로 열 때마다 커지는 번호 */
  boot: number;
  keys: HostKeys;
  /** 기기마다 마지막으로 처리한 요청의 번호 */
  handled: Record<string, number>;
  room: Room;
}

export interface RoomInfo {
  code: string;
  phase: Phase;
  round: number;
  players: number;
  savedAt: number;
}

const PREFIX = 'corrupt-police.room.';
const ALIVE = 'corrupt-police.alive';
/** 학생 이름이 들어 있으므로 오래 두지 않는다 */
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;
const KEEP_ROOMS = 8;

function read(key: string): Saved | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as Saved | null;
  } catch {
    return null;
  }
}

function allSaved(): Saved[] {
  try {
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(PREFIX))
      .map(read)
      .filter((s): s is Saved => s !== null)
      .sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return []; // 저장소를 쓸 수 없는 브라우저
  }
}

export const infoOf = ({ room, savedAt }: Saved): RoomInfo => ({
  code: room.code,
  phase: room.phase,
  round: room.round,
  players: room.players.length,
  savedAt,
});

/** 저장된 방 목록. 오래된 방은 이때 지운다. */
export function listRooms(): RoomInfo[] {
  const list = allSaved();
  const keep = list.filter((s, i) => i < KEEP_ROOMS && Date.now() - s.savedAt < KEEP_MS);
  for (const s of list) if (!keep.includes(s)) removeRoom(s.room.code);
  return keep.map(infoOf);
}

export function loadRoom(code: string): Saved | null {
  const saved = read(PREFIX + code);
  return saved && looksLikeRoom(saved.room) ? saved : null;
}

/** 저장하지 못했으면 false */
export function saveRoom(saved: Saved): boolean {
  try {
    localStorage.setItem(PREFIX + saved.room.code, JSON.stringify(saved));
    return true;
  } catch {
    return false;
  }
}

export function removeRoom(code: string): void {
  try {
    localStorage.removeItem(PREFIX + code);
  } catch {
    /* 저장소를 쓸 수 없으면 지울 것도 없다 */
  }
}

/** 교사용 화면이 언제까지 살아 있었는지 남긴다. 새로고침인지 한참 만에 다시 연 것인지 구별하는 데 쓴다. */
export function markAlive(code: string): void {
  try {
    localStorage.setItem(ALIVE, JSON.stringify({ code, at: Date.now() }));
  } catch {
    /* 없어도 게임은 이어진다 */
  }
}

export function lastAlive(saved: Saved): number {
  try {
    const alive = JSON.parse(localStorage.getItem(ALIVE) ?? 'null') as { code: string; at: number } | null;
    if (alive?.code === saved.room.code) return Math.max(alive.at, saved.savedAt);
  } catch {
    /* 저장한 때를 대신 쓴다 */
  }
  return saved.savedAt;
}

/** 저장 파일의 내용을 읽는다 */
export async function parseSaved(text: string): Promise<Saved> {
  let saved: Saved;
  try {
    saved = JSON.parse(text) as Saved;
  } catch {
    throw new GameError('부패 경찰 저장 파일이 아닙니다.');
  }
  const ok =
    saved?.app === 'corrupt-police' &&
    Number.isFinite(saved.savedAt) &&
    Number.isFinite(saved.boot) &&
    typeof (saved.handled ?? 0) === 'object' &&
    looksLikeRoom(saved.room) &&
    (await checkKeys(saved.keys));
  if (!ok) throw new GameError('부패 경찰 저장 파일이 아니거나 파일이 손상되었습니다.');
  return saved;
}

/** 저장본이 쓸 수 있는 방인지 확인한다. 화면을 만들어 보다가 실패하면 못 쓰는 것이다. */
export function looksLikeRoom(r: Room): boolean {
  try {
    const stations = [
      ...r.pieces.map((x) => x.station),
      ...r.trails.flatMap((t) => t.path),
      ...r.investigations.map((x) => x.station),
      ...r.players.flatMap((p) => [...(p.pos ? [p.pos] : []), ...p.draft]),
    ];
    if (!/^\d{4}$/.test(r.code) || !Number.isFinite(r.version) || !stations.every(isStation)) return false;
    JSON.stringify([publicView(r), teacherExtras(r), ...r.players.map((p) => personalView(r, p))]);
    return r.players.every((p) => typeof p.id === 'string' && typeof p.token === 'string' && typeof p.name === 'string');
  } catch {
    return false;
  }
}
