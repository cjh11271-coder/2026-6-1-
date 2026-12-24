import { describe, expect, it } from 'vitest';
import { botDecision } from '../game/bots.ts';
import { phaseKey, thievesOf } from '../game/game.ts';
import { publicView } from '../game/views.ts';
import { Device } from '../net/device.ts';
import type { PublicView } from '../shared/types.ts';
import { Classroom, CLEAR, open, STORM, viewOf } from './classroom.ts';
import { sleep, until } from './net.ts';

describe('게임', () => {
  /** 학생 기기가 봇처럼 행동하며 끝까지 한다 */
  async function playThrough(c: Classroom, count: number): Promise<{ d: Device; seat: string }[]> {
    const students = await Promise.all(Array.from({ length: count }, (_, i) => c.student(`학생${i + 1}`)));
    c.next();
    let acts = 0;
    for (let quiet = 0; c.room.phase !== 'result'; ) {
      const moves = await Promise.all(
        students.map(async ({ d, seat }) => {
          const p = c.room.players.find((x) => x.token === seat)!;
          // 화면이 지금 단계를 따라온 학생만 움직인다
          if (viewOf(d).phaseKey !== phaseKey(c.room)) return 1;
          const action = botDecision(c.room, p, c.ctx);
          if (!action) return 0;
          await d.act(action).then(() => acts++, () => undefined);
          return 1;
        }),
      );
      quiet = moves.some(Boolean) ? 0 : quiet + 1;
      if (quiet > 1) c.next();
      await sleep(3);
    }
    expect(acts).toBeGreaterThan(count * 5);
    return students;
  }

  it.each([
    ['좋은 연결', CLEAR],
    ['자주 잃어버리고 뒤섞이는 연결', STORM],
  ])('%s에서 끝까지 하면 모든 기기의 화면이 선생님 화면과 같아진다', async (_name, weather) => {
    const c = await Classroom.open(weather, { rounds: 3, turnMode: 'simultaneous', target: 28 });
    const tv = c.device({ watch: true });
    const students = await playThrough(c, 14);
    c.teach({ type: 'revealAll' });
    for (const { d, seat } of students) {
      await until('학생 화면이 최신', () => JSON.stringify(d.view) !== 'null' && viewOf(d).result?.final != null);
      expect(d.view).toEqual(c.playerView(seat));
    }
    await until('TV 화면이 최신', () => (tv.view as unknown as PublicView)?.result?.final != null);
    expect(tv.view).toEqual(JSON.parse(JSON.stringify(publicView(c.room))));
    // 도둑은 라운드마다 정확히 한 번 움직인다. 다시 보낸 요청이 두 번 처리되면 여기서 걸린다.
    for (const t of thievesOf(c.room)) {
      const rounds = c.room.trails.filter((x) => x.id === t.id).map((x) => x.round);
      expect(new Set(rounds).size).toBe(rounds.length);
    }
    const looks = new Map<string, number>();
    for (const x of c.room.investigations) looks.set(`${x.by}/${x.round}`, (looks.get(`${x.by}/${x.round}`) ?? 0) + 1);
    expect(Math.max(...looks.values())).toBeLessThanOrEqual(2);
  }, 60_000);

  it('답을 받을 때 화면도 이미 바뀌어 있다', async () => {
    const c = await Classroom.open({ ...CLEAR, delay: [10, 30] }, { corrupt: 0, teams: 2 });
    const students = await Promise.all(Array.from({ length: 7 }, (_, i) => c.student(`학생${i}`)));
    c.next();
    await Promise.all(
      students.map(async ({ d }) => {
        await until('추첨이 보임', () => viewOf(d).phase === 'draw');
        await d.act({ type: 'sawCard' });
        expect(viewOf(d).me.sawCard).toBe(true);
      }),
    );
  });

  it('단계가 바뀌는 동안에도 두 조각이 섞인 화면은 나오지 않는다', async () => {
    const c = await Classroom.open({ ...STORM, loss: 0.4 }, { turnMode: 'sequential' });
    const seen: string[] = [];
    const { seat } = await c.student('학생0');
    const d = new Device({
      code: '1234',
      seat,
      connect: c.net.connect,
      onChange: () => {
        const v = viewOf(d);
        // 투표 단계에는 투표할 사람이, 추첨 단계에는 신분이 함께 있어야 한다
        if (v && v.phase === 'draw') seen.push(v.me.role ? 'ok' : '신분 없음');
        if (v && v.phase === 'vote' && v.me.role !== 'thief' && !v.votes[0]?.counted) seen.push(v.me.ballot.length ? 'ok' : '투표지 없음');
      },
    });
    open.push(d);
    await until('연결', () => d.view !== null);
    c.teach({ type: 'addBots', count: 18 });
    // 대기 → 추첨 → 배치 → 배치 → 1라운드 → 투표를 되풀이한다
    for (let game = 0; game < 2; game++) {
      for (const phase of ['draw', 'placeCops', 'placeThieves', 'thieves', 'vote', 'lobby']) {
        if (phase === 'vote') c.teach({ type: 'endGame' });
        else if (phase === 'lobby') c.teach({ type: 'newGame' });
        else c.next();
        await until(`${phase} 단계가 보임`, () => viewOf(d).phase === phase);
      }
    }
    expect(seen.length).toBeGreaterThanOrEqual(2);
    expect(seen.filter((x) => x !== 'ok')).toEqual([]);
  }, 20_000);
});
