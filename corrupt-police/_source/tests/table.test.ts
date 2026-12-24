/** 선생님 브라우저에서 돌아가는 게임: 저장, 이어하기, 저장 파일 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRoom, phaseKey, teacherAct, type Room } from '../game/game.ts';
import { playerView } from '../game/views.ts';
import { listRooms, loadRoom, parseSaved, saveRoom, type Saved } from '../host/saved.ts';
import { absorbGap, newCtx, Table } from '../host/table.ts';
import { newHostKeys } from '../net/crypto.ts';
import { Device } from '../net/device.ts';
import { viewOf } from './classroom.ts';
import { FakeNet, sleep, until } from './net.ts';

/** 브라우저 저장소 흉내. Object.keys() 로 저장된 이름을 알 수 있는 것까지 같다. */
function fakeStorage() {
  const kept = new Map<string, string>();
  const methods = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem(k: string, v: string) {
      if (storageFull) throw new Error('QuotaExceededError');
      kept.set(k, v);
    },
    removeItem: (k: string) => void kept.delete(k),
  };
  return new Proxy(methods, {
    ownKeys: () => [...kept.keys()],
    getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
  });
}

const open: { close(): void }[] = [];
let storageFull = false;
beforeEach(() => vi.stubGlobal('localStorage', fakeStorage()));
afterEach(() => {
  for (const x of open.splice(0)) x.close();
  vi.unstubAllGlobals();
});

async function newSaved(code = '1234'): Promise<Saved> {
  return { app: 'corrupt-police', savedAt: Date.now(), boot: 0, keys: await newHostKeys(), handled: {}, room: createRoom(code, {}, newCtx()) };
}
function openTable(saved: Saved, net = new FakeNet(), onReplaced: () => void = () => undefined): Table {
  const t = new Table(saved, net.connect, onReplaced);
  open.push(t);
  return t;
}
function device(net: FakeNet): Device {
  const d = new Device({ code: '1234', connect: net.connect, onChange: () => undefined });
  open.push(d);
  return d;
}
const plain = (v: unknown): unknown => JSON.parse(JSON.stringify(v));

describe('진행', () => {
  it('학생이 들어오면 교사용 화면에 접속 중으로 나오고, 학생의 자리를 열 수 있다', async () => {
    const net = new FakeNet();
    const t = openTable(await newSaved(), net);
    const seen: number[] = [];
    t.subscribe(() => seen.push(t.getState().view.players.length));
    expect(t.busy).toBe(false);
    const seat = await device(net).join('김하나');
    await until('접속 표시', () => t.getState().online.length === 1);
    const [p] = t.getState().view.players;
    expect(p.name).toBe('김하나');
    expect(t.getState().online).toEqual([p.id]);
    expect(t.seatOf(p.id)).toBe(seat);
    expect(t.busy).toBe(true);
    expect(seen).toContain(1);
    expect(t.getState().relays).toEqual({ up: 1, total: 1 });
  });

  it('할 수 없는 조작은 이유를 알려 준다', async () => {
    const t = openTable(await newSaved());
    expect(() => t.act({ type: 'advance', key: t.getState().view.phaseKey })).toThrow(/명/);
  });

  it('화면에 주는 내용은 엔진이 고치는 원본과 분리되어 있고, 그대로인 부분은 다시 만들지 않는다', async () => {
    const t = openTable(await newSaved());
    t.act({ type: 'addBots', count: 19 });
    const before = t.getState().view;
    t.act({ type: 'rename', id: before.players[3].id, name: '바뀐이름' });
    const after = t.getState().view;
    expect(before.players[3].name).not.toBe('바뀐이름');
    expect(after.players[3].name).toBe('바뀐이름');
    expect(after.players[4]).toBe(before.players[4]);
    expect(after.settings).toBe(before.settings);
  });
});

describe('저장과 이어하기', () => {
  it('창을 닫았다가 다시 열면 학생 화면이 저절로 이어진다', async () => {
    const net = new FakeNet();
    const first = openTable(await newSaved(), net);
    const d = device(net);
    const seat = await d.join('김하나');
    first.act({ type: 'addBots', count: 18 });
    first.act({ type: 'advance', key: first.getState().view.phaseKey });
    await until('추첨 화면', () => viewOf(d).phase === 'draw');
    const role = viewOf(d).me.role;
    first.close();
    await until('끊긴 것을 앎', () => d.status === 'noHost');

    const saved = loadRoom('1234')!;
    const bootBefore = saved.boot;
    const second = openTable(saved, net);
    expect(saved.boot).toBeGreaterThan(bootBefore);
    await until('이어짐', () => d.status === 'ok');
    await d.act({ type: 'sawCard' });
    expect(viewOf(d).me).toMatchObject({ name: '김하나', role, sawCard: true });
    expect(second.getState().view.players.find((p) => p.name === '김하나')!.done).toBe(true);
    const p = saved.room.players.find((x) => x.token === seat)!;
    expect(d.view).toEqual(plain(playerView(saved.room, p)));
  });

  it('답을 전하지 못하고 닫혔어도, 어디까지 처리했는지 저장되어 있어 같은 요청을 두 번 처리하지 않는다', async () => {
    const net = new FakeNet();
    const first = openTable(await newSaved(), net);
    const d = device(net);
    await d.join('김하나');
    first.subscribe(() => first.getState().view.players.length === 0 && net.power(false));
    const pressed = d.act({ type: 'leave' });
    await until('처리됨', () => first.getState().view.players.length === 0);
    first.close();
    net.power(true);
    openTable(loadRoom('1234')!, net);
    await expect(pressed).resolves.toBeUndefined();
  });

  it('바뀌고 나서 곧바로 저장한다', async () => {
    const t = openTable(await newSaved());
    t.act({ type: 'addBots', count: 3 });
    await sleep(450);
    expect(loadRoom('1234')!.room.players.length).toBe(3);
    expect(t.getState().unsaved).toBe(false);
  });

  it('저장소가 막혀 있으면 알린다', async () => {
    const t = openTable(await newSaved());
    storageFull = true;
    t.act({ type: 'addBots', count: 3 });
    await until('저장 실패를 알림', () => t.getState().unsaved);
    storageFull = false;
    t.act({ type: 'removeBots' });
    await until('다시 저장됨', () => !t.getState().unsaved);
  });

  it('방을 지우면 학생에게 닫혔다고 알린다', async () => {
    const net = new FakeNet();
    const t = openTable(await newSaved(), net);
    const d = device(net);
    await d.join('김하나');
    t.end();
    await until('닫힘', () => d.status === 'closed');
  });

  it('다른 컴퓨터가 이어받으면 앞의 화면이 물러난다', async () => {
    const net = new FakeNet();
    const saved = await newSaved();
    let replaced = 0;
    const here = openTable(saved, net, () => {
      replaced++;
      here.abandon();
    });
    await sleep(50);
    const copy = structuredClone(saved);
    copy.boot += 1000;
    openTable(copy, net);
    await until('물러남', () => replaced === 1);
  });

  it('오래된 방과 너무 많은 방은 목록을 볼 때 지운다', async () => {
    const keys = await newHostKeys();
    const day = 24 * 60 * 60 * 1000;
    for (let i = 0; i < 12; i++) {
      saveRoom({ app: 'corrupt-police', savedAt: Date.now() - i * day, boot: 0, keys, handled: {}, room: createRoom(String(1000 + i), {}, newCtx()) });
    }
    expect(listRooms().map((r) => r.code)).toEqual(['1000', '1001', '1002', '1003', '1004', '1005', '1006']);
    expect(loadRoom('1007')).toBeNull();
  });
});

describe('꺼져 있던 시간', () => {
  const timed = (): Room => {
    const ctx = { ...newCtx(), now: 1_000_000 };
    const r = createRoom('1234', { placeSeconds: 60 }, ctx);
    teacherAct(r, { type: 'addBots', count: 19 }, ctx);
    teacherAct(r, { type: 'advance', key: phaseKey(r) }, ctx);
    teacherAct(r, { type: 'advance', key: phaseKey(r) }, ctx);
    expect(r).toMatchObject({ phase: 'placeCops', endsAt: 1_060_000 });
    return r;
  };

  it('새로고침처럼 짧으면 그만큼 시간을 더 준다', () => {
    const r = timed();
    absorbGap(r, 1_010_000, 1_015_000);
    expect(r).toMatchObject({ endsAt: 1_065_000, paused: false });
  });

  it('길면 남은 시간을 그대로 두고 멈춰 놓는다', () => {
    const r = timed();
    absorbGap(r, 1_010_000, 9_999_999);
    expect(r).toMatchObject({ endsAt: null, paused: true, pausedLeft: 50_000 });
    teacherAct(r, { type: 'resume' }, { ...newCtx(), now: 10_000_000 });
    expect(r).toMatchObject({ endsAt: 10_050_000, paused: false });
  });

  it('시간이 거의 다 됐을 때 꺼졌어도 다시 시작하면 움직일 틈을 준다', () => {
    const r = timed();
    absorbGap(r, 1_059_000, 9_999_999);
    expect(r.pausedLeft).toBe(15_000);
  });

  it('시간제한이 없는 단계에서는 아무것도 바꾸지 않는다', () => {
    const r = createRoom('1234', {}, newCtx());
    const before = JSON.stringify(r);
    absorbGap(r, 0, 9_999_999);
    expect(JSON.stringify(r)).toBe(before);
  });
});

describe('저장 파일', () => {
  it('파일로 내보낸 게임을 다른 컴퓨터에서 열면 그대로 이어진다', async () => {
    const t = openTable(await newSaved());
    t.act({ type: 'addBots', count: 19 });
    t.act({ type: 'advance', key: t.getState().view.phaseKey });
    const text = JSON.stringify(t.export());
    vi.stubGlobal('localStorage', fakeStorage());
    const back = await parseSaved(text);
    expect(JSON.stringify(back)).toBe(text);
    const again = openTable(back);
    expect(again.getState().view).toEqual(t.getState().view);
  });

  it.each([
    ['글자가 깨진 파일', 'PK\u0003\u0004'],
    ['다른 파일', '{"app":"other"}'],
    ['빈 값', 'null'],
    ['방이 없는 파일', '{"app":"corrupt-police","savedAt":1,"boot":1}'],
  ])('%s은 열지 않고 알려 준다', async (_name, text) => {
    await expect(parseSaved(text)).rejects.toThrow('부패 경찰 저장 파일이');
  });

  it('내용이나 열쇠가 망가진 파일도 열지 않는다', async () => {
    const saved = await newSaved();
    const broken = (change: (s: Saved) => void) => {
      const copy = structuredClone(saved);
      change(copy);
      return parseSaved(JSON.stringify(copy));
    };
    await expect(broken(() => undefined)).resolves.toBeTruthy();
    const nowhere = { station: '없는역' as never, takenBy: null, round: null, lost: false };
    await expect(broken((s) => (s.room.pieces = [nowhere]))).rejects.toThrow('손상');
    await expect(broken((s) => (s.room.code = '../1'))).rejects.toThrow('손상');
    await expect(broken((s) => (s.handled = null as never))).rejects.toThrow('손상');
    await expect(broken((s) => (s.keys.shared = 'x'))).rejects.toThrow('손상');
    await expect(broken((s) => (s.keys.priv.d = undefined))).rejects.toThrow('손상');
  });
});
