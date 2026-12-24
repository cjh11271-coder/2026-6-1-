import { describe, expect, it } from 'vitest';
import { diff, patch, type Json } from '../net/json.ts';
import { Incoming, keepSame, Outgoing, type StreamMessage } from '../net/stream.ts';
import { publicView } from '../game/views.ts';
import { botDecision } from '../game/bots.ts';
import { phaseKey, playerAct, teacherAct } from '../game/game.ts';
import { makeCtx, roomWith } from './helpers.ts';

/** 시드가 정해진 난수 */
const dice = (seed: number) => makeCtx(seed).rand;

function randomJson(rand: () => number, depth = 0): Json {
  const kind = Math.floor(rand() * (depth > 2 ? 5 : 7));
  if (kind === 0) return null;
  if (kind === 1) return rand() < 0.5;
  if (kind <= 3) return Math.floor(rand() * 5);
  if (kind === 4) return 'abc'[Math.floor(rand() * 3)];
  if (kind === 5) return Array.from({ length: Math.floor(rand() * 5) }, () => randomJson(rand, depth + 1));
  return Object.fromEntries(['a', 'b', 'c', '__proto__x', 'length'].filter(() => rand() < 0.6).map((k) => [k, randomJson(rand, depth + 1)]));
}

describe('바뀐 부분만 뽑기', () => {
  it('아무 JSON 두 개라도 바뀐 부분만으로 똑같이 되살린다', () => {
    const rand = dice(7);
    for (let i = 0; i < 4000; i++) {
      const a = randomJson(rand);
      const b = randomJson(rand);
      const before = JSON.stringify(a);
      const d = diff(a, b);
      // 실제로는 글자로 바꿔 보낸다
      const sent = d && JSON.parse(JSON.stringify(d));
      expect(sent ? patch(a, sent) : a).toEqual(b);
      expect(JSON.stringify(a)).toBe(before);
    }
  });

  it('같으면 아무것도 보내지 않는다', () => {
    const rand = dice(8);
    for (let i = 0; i < 300; i++) {
      const a = randomJson(rand);
      expect(diff(a, JSON.parse(JSON.stringify(a)))).toBeNull();
    }
  });

  it('바뀌지 않은 부분은 전에 쓰던 객체를 그대로 쓴다', () => {
    const before = { players: [{ id: 'p1' }, { id: 'p2' }], feed: [{ n: 1 }], round: 1 };
    const next = keepSame(before, { players: [{ id: 'p1' }, { id: 'p2' }], feed: [{ n: 1 }, { n: 2 }], round: 1 }) as typeof before;
    expect(next.players).toBe(before.players);
    expect(next.feed).not.toBe(before.feed);
    expect(next.feed[0]).toBe(before.feed[0]);
    expect(keepSame(before, JSON.parse(JSON.stringify(before)))).toBe(before);
  });
});

describe('이어지는 내용 보내기', () => {
  it('받은 것이 없으면 전체를, 최신이면 아무것도 보내지 않는다', () => {
    const out = new Outgoing();
    expect(out.since(0)).toBeUndefined();
    expect(out.cast()).toBeUndefined();
    out.update({ a: 1 });
    expect(out.update({ a: 1 })).toBe(false);
    const m = out.since(0)!;
    expect(m.f).toEqual({ a: 1 });
    const inc = new Incoming();
    expect(inc.take(m)).toBe('new');
    expect(inc.take(m)).toBe('old');
    expect(out.since(inc.n)).toBeUndefined();
  });

  it('기준이 되는 내용을 못 받았으면 알아채고, 다시 받으면 이어진다', () => {
    const out = new Outgoing();
    out.update({ list: [1] }, 0);
    out.update({ list: [1, 2] }, 10_000);
    const inc = new Incoming();
    expect(inc.take(out.cast(10_000)!)).toBe('gap');
    expect(inc.take(out.since(inc.n)!)).toBe('new');
    expect(inc.value).toEqual({ list: [1, 2] });
  });

  it('하나쯤 못 받아도 다음 것으로 따라잡는다', () => {
    const out = new Outgoing();
    const inc = new Incoming();
    out.update({ list: [1] }, 0);
    inc.take(out.since(0)!);
    out.update({ list: [1, 2] }, 10_000); // 이 소식은 잃어버림
    out.update({ list: [1, 2, 3] }, 10_500);
    const m = out.cast(10_500)!;
    expect(m.b).toBe(1);
    expect(inc.take(m)).toBe('new');
    expect(inc.value).toEqual({ list: [1, 2, 3] });
  });

  it('처음 내용으로 되돌아와도 맞게 전달된다', () => {
    const out = new Outgoing();
    const inc = new Incoming();
    for (const n of [1, 2, 1, 3, 1]) {
      out.update({ n });
      inc.take(out.since(inc.n)!);
      expect(inc.value).toEqual({ n });
    }
  });

  /** 봇끼리 하는 게임의 공개 정보를, 자주 잃어버리고 뒤섞이는 길로 보낸다 */
  it.each([1, 2, 3])('실제 게임을 엉망인 연결로 보내도 결국 같아진다 (시드 %i)', (seed) => {
    const ctx = makeCtx(seed);
    const rand = dice(seed + 50);
    const r = roomWith(19, ctx, { turnMode: 'simultaneous', rounds: 6 });
    const out = new Outgoing();
    const inc = new Incoming();
    const road: string[] = [];
    let bytes = 0;
    let whole = 0;

    const send = (m: StreamMessage | undefined) => {
      if (!m) return;
      const text = JSON.stringify(m);
      bytes += text.length;
      if (rand() < 0.3) return; // 잃어버림
      road.push(text);
      if (rand() < 0.2) road.push(text); // 두 번 옴
    };
    const arrive = () => {
      // 뒤섞여서 도착
      const [m] = road.splice(Math.floor(rand() * road.length), 1);
      if (m && inc.take(JSON.parse(m)) === 'gap') send(out.since(inc.n));
    };

    for (let i = 0; i < 4000 && r.phase !== 'result'; i++) {
      let moved = false;
      for (const p of r.players) {
        const a = botDecision(r, p, ctx);
        if (!a) continue;
        playerAct(r, p.id, a, ctx);
        moved = true;
        ctx.now += 300;
        const view = publicView(r);
        out.update(view, ctx.now);
        whole += JSON.stringify(view).length;
        send(out.cast(ctx.now));
        if (rand() < 0.8) arrive();
      }
      if (!moved) teacherAct(r, { type: 'advance', key: phaseKey(r) }, ctx);
    }
    while (road.length) arrive();
    out.update(publicView(r), ctx.now);
    const last = out.since(inc.n);
    if (last) expect(inc.take(last)).toBe('new');
    expect(inc.value).toEqual(JSON.parse(JSON.stringify(publicView(r))));
    // 매번 전체를 보내는 것보다 훨씬 적게 보낸다
    expect(bytes).toBeLessThan(whole / 3);
  });
});
