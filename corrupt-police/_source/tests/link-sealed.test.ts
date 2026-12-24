import { describe, expect, it } from 'vitest';
import { publicView } from '../game/views.ts';
import { Classroom, CLEAR, viewOf } from './classroom.ts';
import { sleep, until } from './net.ts';

describe('보내는 양', () => {
  it('입장권을 적는 동안이나 아무 일도 없을 때는 거의 보내지 않는다', async () => {
    const c = await Classroom.open();
    const { d } = await c.student('김하나');
    await d.act({ type: 'leave' });
    const { d: seated } = await c.student('이두리');
    await sleep(50);
    const before = c.net.traffic.length;
    const seconds = 40;
    await sleep((seconds * 1000) / 20);
    const sent = c.net.traffic.length - before;
    expect(seated.status).toBe('ok');
    // 선생님 신호는 4초, 기기 두 대의 신호는 6초마다
    expect(sent).toBeLessThan(seconds / 4 + (2 * seconds) / 6 + 6);
  });
});

describe('비밀', () => {
  it('중계 서버는 이름도, 역도, 신분도 읽을 수 없다', async () => {
    const c = await Classroom.open(CLEAR, { rounds: 3 });
    const { d } = await c.student('김하나');
    c.teach({ type: 'addBots', count: 18 });
    for (let i = 0; i < 6; i++) {
      c.next();
      await sleep(15);
    }
    await until('게임이 시작됨', () => viewOf(d).round > 0);
    expect(c.net.traffic.length).toBeGreaterThan(10);
    const text = c.net.traffic.map((m) => `${m.topic} ${Buffer.from(m.data).toString('utf8')} ${Buffer.from(m.data).toString('latin1')}`).join('\n');
    for (const word of ['김하나', '봇 ', 'thief', 'corrupt', 'police', '1234', 'station', 'phase', c.room.players[0].token]) {
      expect(text.replaceAll('cpolice/', '')).not.toContain(word);
    }
  });

  it('방 번호를 아는 기기가 엿들어도 공개된 내용만 열 수 있다', async () => {
    const c = await Classroom.open(CLEAR);
    const { d } = await c.student('김하나');
    c.teach({ type: 'addBots', count: 18 });
    c.next();
    await until('추첨', () => viewOf(d).phase === 'draw');
    const spy = c.device({ watch: true });
    await until('엿보는 기기도 공개 화면은 봄', () => spy.view !== null);
    expect(spy.view).toEqual(JSON.parse(JSON.stringify(publicView(c.room))));
    expect(JSON.stringify(spy.view)).not.toContain('role');

    // 다른 기기에게 간 메시지를 자기 열쇠로 열어 본다
    const inside = spy as unknown as { pair: CryptoKey; sharedKey: CryptoKey; roomKey: CryptoKey };
    const { unseal } = await import('../net/crypto.ts');
    const personal = c.net.traffic.filter((m) => m.data[0] === 4);
    expect(personal.length).toBeGreaterThan(3);
    const mine = (spy as unknown as { keys: { pub: Uint8Array } }).keys.pub;
    const { deviceId } = await import('../net/crypto.ts');
    const myTopic = await deviceId(mine);
    for (const m of personal.filter((x) => !x.topic.endsWith(myTopic))) {
      for (const key of [inside.pair, inside.sharedKey, inside.roomKey]) await expect(unseal(key, m.data)).rejects.toThrow();
    }
  });

  it('남의 자리나 지어낸 자리로는 아무것도 받지 못한다', async () => {
    const c = await Classroom.open();
    await c.student('김하나');
    const d = c.device({ seat: 'made-up-seat-token-0000' });
    await until('거절', () => d.status === 'denied');
    expect(d.view).toBeNull();
  });
});
