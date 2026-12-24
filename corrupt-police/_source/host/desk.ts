/**
 * 이 탭에서 진행 중인 게임을 관리한다.
 *
 * 주소가 바뀌어 다른 화면을 보는 동안에도 게임은 계속 돌아가고, 한 번에 한 게임만 연다.
 * 같은 브라우저에서 창을 두 개 열어도 한쪽만 서버 역할을 하도록 자물쇠(Web Locks)를 쓴다.
 */
import { createRoom } from '../game/game.ts';
import { newHostKeys } from '../net/crypto.ts';
import { connect } from '../net/relays.ts';
import { listRooms as listSaved, loadRoom, removeRoom, saveRoom, type RoomInfo, type Saved } from './saved.ts';
import { newCtx, Table } from './table.ts';

export type DeskState =
  | { kind: 'empty' }
  | { kind: 'opening'; code: string }
  | { kind: 'open'; code: string; table: Table }
  /** 다른 창에서 진행 중 */
  | { kind: 'elsewhere'; code: string }
  /** 이 탭에서 하던 게임을 다른 창이나 컴퓨터가 이어받음 */
  | { kind: 'moved'; code: string }
  /** 이 브라우저에 저장된 적이 없는 방 */
  | { kind: 'missing'; code: string };

const LOCK = 'corrupt-police.host';
const LOCK_WAIT_MS = 1500;

let state: DeskState = { kind: 'empty' };
let release: (() => void) | null = null;
/** 여러 번 눌렀을 때 마지막 것만 남긴다 */
let latest = 0;
const listeners = new Set<() => void>();
const windows = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('corrupt-police.desk');

function set(next: DeskState): void {
  state = next;
  for (const listener of listeners) listener();
}

export const getDesk = (): DeskState => state;
export const subscribeDesk = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const table = (): Table | null => (state.kind === 'open' ? state.table : null);

/** 지금 이 탭에서 진행 중인 방 */
export const currentCode = (): string | null => table()?.code ?? null;
export const isBusy = (): boolean => table()?.busy ?? false;

/** 이 브라우저에 저장된 방 목록. 진행 중인 방은 지금 내용으로 보여 준다. */
export function listRooms(): RoomInfo[] {
  table()?.save();
  return listSaved();
}

// ───── 자물쇠 ─────

function lock(options: LockOptions): Promise<boolean> {
  return new Promise((resolve) => {
    let mine: (() => void) | null = null;
    navigator.locks
      .request(LOCK, options, () => {
        resolve(true);
        return new Promise<void>((done) => (release = mine = done));
      })
      .catch(() => {
        // 기다리다 그만뒀거나, 잡고 있던 것을 다른 창이 가져갔다
        resolve(false);
        if (mine && release === mine) {
          release = null;
          handOver();
        }
      });
  });
}

async function takeLock(force: boolean): Promise<boolean> {
  if (release) return true;
  if (!('locks' in navigator)) return true;
  if (force) windows?.postMessage('release');
  // 새로고침 직후에는 앞의 화면이 자물쇠를 놓는 중일 수 있어 잠깐 기다린다
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), LOCK_WAIT_MS);
  const got = await lock({ signal: stop.signal });
  clearTimeout(timer);
  return got || (force && lock({ steal: true }));
}

function unlock(): void {
  const done = release;
  release = null;
  done?.();
}

/** 다른 창이나 컴퓨터가 이어받았을 때 */
function handOver(): void {
  const t = table();
  if (!t) return;
  t.abandon();
  set({ kind: 'moved', code: t.code });
  unlock();
}

// ───── 방 열고 닫기 ─────

/** 저장된 방을 이 탭에서 이어서 진행한다. force: 다른 창에서 진행 중이면 이 창으로 가져온다. */
export async function openRoom(code: string, opt: { force?: boolean; saved?: Saved } = {}): Promise<void> {
  if (currentCode() === code) return;
  if (state.kind === 'opening' && state.code === code) return;
  const mine = ++latest;
  table()?.close();
  set({ kind: 'opening', code });
  const got = await takeLock(opt.force ?? false);
  if (mine !== latest) return;
  if (!got) return set({ kind: 'elsewhere', code });
  const saved = opt.saved ?? loadRoom(code);
  if (!saved) {
    unlock();
    return set({ kind: 'missing', code });
  }
  set({ kind: 'open', code, table: new Table(saved, connect, handOver) });
}

/** 새 방을 만들어 저장하고 방 번호를 돌려준다 */
export async function createNewRoom(): Promise<string> {
  const used = new Set(listRooms().map((r) => r.code));
  const ctx = newCtx();
  let code: string;
  do code = String(1000 + Math.floor(ctx.rand() * 9000));
  while (used.has(code));
  const saved: Saved = { app: 'corrupt-police', savedAt: ctx.now, boot: 0, keys: await newHostKeys(), handled: {}, room: createRoom(code, {}, ctx) };
  saveRoom(saved);
  await openRoom(code, { saved });
  return code;
}

/** 진행을 멈춘다. 저장된 내용은 남는다. */
export function closeRoom(): void {
  latest++;
  table()?.close();
  unlock();
  set({ kind: 'empty' });
}

/** 방을 지운다. 진행 중이었으면 학생들에게도 끝났다고 알린다. */
export function deleteRoom(code: string): void {
  if (currentCode() === code) {
    table()?.end();
    latest++;
    unlock();
    set({ kind: 'empty' });
  }
  removeRoom(code);
}

/** 파일에서 읽은 게임을 저장한다. 같은 번호의 방이 있으면 바꾼다. */
export function importRoom(saved: Saved): void {
  if (currentCode() === saved.room.code) closeRoom();
  const here = loadRoom(saved.room.code);
  // 학생 기기가 이 화면을 더 새로운 것으로 알아보게 한다
  if (here) saved.boot = Math.max(saved.boot, here.boot);
  saveRoom(saved);
}

if (typeof window !== 'undefined') {
  windows?.addEventListener('message', ({ data }) => {
    const t = table();
    if (data !== 'release' || !t) return;
    t.close();
    set({ kind: 'moved', code: t.code });
    unlock();
  });
  window.addEventListener('pagehide', () => table()?.close());
  // 뒤로 가기로 되살아난 화면은 이미 게임을 닫은 상태이므로 새로 연다
  window.addEventListener('pageshow', (e) => {
    if (e.persisted && state.kind !== 'empty') location.reload();
  });
  window.addEventListener('beforeunload', (e) => {
    if (isBusy()) e.preventDefault();
  });
}
