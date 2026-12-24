import { describe, expect, it } from 'vitest';
import { Classroom, STORM, viewOf } from './classroom.ts';
import { until } from './net.ts';

describe('입장', () => {
  it('이름을 적으면 들어가고, 바로 화면에 보일 내용을 받는다', async () => {
    const c = await Classroom.open();
    const { d } = await c.student('김하나');
    expect(d.status).toBe('ok');
    expect(viewOf(d).me.name).toBe('김하나');
    expect(viewOf(d).players.map((p) => p.name)).toEqual(['김하나']);
    await c.student('이두리');
    await until('다른 학생이 들어온 것이 보임', () => viewOf(d).players.length === 2);
    expect(c.host.online().size).toBe(2);
  });

  it('할 수 없는 일이면 이유를 알려 준다', async () => {
    const c = await Classroom.open();
    const { d } = await c.student('김하나');
    await expect(c.student('김하나')).rejects.toThrow('이미 들어와 있는 이름');
    await expect(d.act({ type: 'confirmPlace' })).rejects.toThrow('지금은 말을 놓을 수 없습니다.');
  });

  it('연결이 엉망이어도 한 번만 입장하고, 들어가자마자 화면이 보인다', async () => {
    const c = await Classroom.open(STORM);
    const students = await Promise.all(Array.from({ length: 12 }, (_, i) => c.student(`학생${i}`)));
    for (const { d } of students) expect(viewOf(d).me.name).toMatch(/^학생/);
    expect(c.room.players.map((p) => p.name).sort()).toEqual(Array.from({ length: 12 }, (_, i) => `학생${i}`).sort());
  });

  it('저장된 자리로 다시 열면 이어진다', async () => {
    const c = await Classroom.open();
    const { d, seat } = await c.student('김하나');
    d.close();
    const again = c.device({ seat });
    await until('화면이 이어짐', () => again.view !== null);
    expect(viewOf(again).me.name).toBe('김하나');
  });

  it('선생님이 허용하면 다른 기기로 옮기고, 앞의 기기는 끊긴다', async () => {
    const c = await Classroom.open();
    const { d } = await c.student('김하나');
    c.teach({ type: 'allowRejoin', id: c.room.players[0].id });
    const { d: other } = await c.student('김하나');
    expect(viewOf(other).me.name).toBe('김하나');
    await until('앞의 기기가 끊김', () => d.status === 'denied');
    expect(c.room.players.length).toBe(1);
  });

  it('명단에서 빼면 끊기고, 이름을 고쳐 다시 들어올 수 있다', async () => {
    const c = await Classroom.open();
    const { d } = await c.student('김하니');
    c.teach({ type: 'kick', id: c.room.players[0].id });
    await until('끊김', () => d.status === 'denied');
    d.forget();
    expect(d.status).toBe('ok');
    await d.join('김하나');
    expect(viewOf(d).me.name).toBe('김하나');
  });

  it('스스로 나가면 끊겼다는 안내 없이 다시 입장할 수 있다', async () => {
    const c = await Classroom.open();
    const { d } = await c.student('김하니');
    await d.act({ type: 'leave' });
    expect(d.status).toBe('ok');
    await d.join('김하나');
    expect(c.room.players.map((p) => p.name)).toEqual(['김하나']);
    expect(viewOf(d).me.name).toBe('김하나');
  });
});
