import { describe, expect, it } from 'vitest';
import { newHostKeys } from '../net/crypto.ts';
import { TIMING } from '../net/protocol.ts';
import { Classroom, viewOf } from './classroom.ts';
import { sleep, until } from './net.ts';

describe('끊김과 다시 연결', () => {
  it('교사용 화면을 새로고침해도 학생 화면은 저절로 이어진다', async () => {
    const c = await Classroom.open();
    const { d, seat } = await c.student('김하나');
    c.host.close();
    await until('끊긴 것을 바로 앎', () => d.status === 'noHost');
    expect(d.view).not.toBeNull();
    c.room = JSON.parse(JSON.stringify(c.room)); // 저장했다가 다시 읽음
    c.teach({ type: 'addBots', count: 2 });
    await c.startHost();
    await until('다시 연결', () => d.status === 'ok' && viewOf(d).players.length === 3);
    await expect(d.act({ type: 'leave' })).resolves.toBeUndefined();
    expect(c.room.players.some((p) => p.token === seat)).toBe(false);
  });

  it('교사용 화면이 닫혀 있는 동안 누른 것은 다시 열리면 전해진다', async () => {
    const c = await Classroom.open();
    const { d, seat } = await c.student('김하나');
    c.host.close();
    await until('끊김', () => d.status === 'noHost');
    const pressed = d.act({ type: 'leave' });
    await sleep(TIMING.retry * 2);
    await c.reopen();
    await expect(pressed).resolves.toBeUndefined();
    expect(c.room.players.some((p) => p.token === seat)).toBe(false);
  });

  it('처리한 뒤 답을 전하지 못하고 닫혔어도 같은 요청을 두 번 처리하지 않는다', async () => {
    const c = await Classroom.open();
    const { d } = await c.student('김하나');
    const { d: other } = await c.student('이둘');
    const before = c.handled;
    c.onHandled = () => c.net.power(false);
    const pressed = d.act({ type: 'leave' });
    await until('처리됨', () => c.handled === before + 1);
    c.onHandled = () => undefined;
    const reopened = c.reopen();
    c.net.power(true);
    await reopened;
    await expect(pressed).resolves.toBeUndefined();
    expect(c.handled).toBe(before + 1);
    expect(c.room.players.map((p) => p.name)).toEqual(['이둘']);
    // 다른 기기의 새 요청은 그대로 처리된다
    await other.act({ type: 'leave' });
    expect(c.room.players).toEqual([]);
  });

  it('방을 지우면 닫혔다고 안내한다', async () => {
    const c = await Classroom.open();
    const { d } = await c.student('김하나');
    await c.host.end();
    await until('닫힘', () => d.status === 'closed');
  });

  it('인터넷이 끊기면 알리고, 돌아오면 그사이 바뀐 것까지 받는다', async () => {
    const c = await Classroom.open();
    const { d, seat } = await c.student('김하나');
    c.net.power(false);
    await until('끊김', () => d.status === 'noRelay');
    c.teach({ type: 'addBots', count: 5 });
    await sleep(50);
    c.net.power(true);
    await until('이어짐', () => d.status === 'ok' && viewOf(d).players.length === 6);
    expect(d.view).toEqual(c.playerView(seat));
  });

  it('방 번호가 틀리면 선생님 화면을 못 찾았다고 한다', async () => {
    const c = await Classroom.open();
    const d = c.device({ code: '4321' });
    expect(d.status).toBe('connecting');
    await until('못 찾음', () => d.status === 'noHost');
    expect(d.view).toBeNull();
  });

  it('답이 오지 않는 요청은 포기하고 알린다', async () => {
    const c = await Classroom.open();
    const { d } = await c.student('김하나');
    c.net.power(false);
    await expect(d.act({ type: 'leave' })).rejects.toThrow('전하지 못했습니다');
  });

  it('같은 방을 다른 컴퓨터에서 열면 앞의 화면이 알아챈다', async () => {
    const c = await Classroom.open();
    const { d } = await c.student('김하나');
    const first = c.host;
    await c.startHost();
    await until('알아챔', () => c.replaced > 0);
    first.close();
    c.teach({ type: 'addBots', count: 1 });
    await until('새 화면과 이어짐', () => d.status === 'ok' && viewOf(d).players.length === 2);
  });

  it('다른 선생님이 같은 방 번호를 쓰면 알아채고, 이미 들어온 학생은 흔들리지 않는다', async () => {
    const c = await Classroom.open();
    const { d } = await c.student('김하나');
    const other = await newHostKeys();
    const mine = c.keys;
    c.keys = other;
    const real = c.host;
    const impostor = await c.startHost();
    await until('알아챔', () => c.clashes > 0);
    c.keys = mine;
    c.host = real;
    c.teach({ type: 'addBots', count: 1 });
    await until('원래 방과 그대로 이어짐', () => viewOf(d).players.length === 2);
    await sleep(TIMING.beacon * 2);
    expect(d.status).toBe('ok');
    impostor.close();
  });
});
