import { describe, expect, it } from 'vitest';
import { BOARD_HEIGHT, BOARD_WIDTH, EDGES, edgePoints, LINES, neighborsOf, STATION_IDS, station, STATIONS } from '../shared/board.ts';

describe('게임판', () => {
  it('149개 역이 1~9호선으로 모두 이어져 있다', () => {
    expect(STATIONS).toHaveLength(149);
    expect(LINES.map((l) => l.id)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9']);
    const seen = new Set([STATION_IDS[0]]);
    const queue = [STATION_IDS[0]];
    while (queue.length) for (const n of neighborsOf(queue.pop()!)) if (!seen.has(n)) queue.push((seen.add(n), n));
    expect(seen.size).toBe(149);
  });

  it('막다른 역이 없고 이웃 관계는 양쪽이 같다', () => {
    for (const s of STATIONS) {
      expect(s.neighbors.length, s.id).toBeGreaterThanOrEqual(2);
      for (const n of s.neighbors) expect(neighborsOf(n)).toContain(s.id);
      expect(new Set(s.neighbors).size).toBe(s.neighbors.length);
      expect(s.neighbors).not.toContain(s.id);
    }
  });

  it('실제 노선과 같은 순서로 이어진다', () => {
    expect([...neighborsOf('시청')].sort()).toEqual(['서울역', '을지로입구', '종각', '충정로'].sort());
    expect([...neighborsOf('종로3가')].sort()).toEqual(['광화문', '안국', '을지로3가', '을지로4가', '종각', '종로5가'].sort());
    expect([...neighborsOf('고속터미널')].sort()).toEqual(['교대', '내방', '반포', '사평', '신반포', '잠원'].sort());
    expect(station('동대문역사문화공원').lines.sort()).toEqual(['2', '4', '5']);
    expect(station('여의도').lines.sort()).toEqual(['5', '9']);
  });

  it('역이 판 안에 있고 서로 겹치지 않는다', () => {
    for (const s of STATIONS) {
      expect(s.x).toBeGreaterThan(40);
      expect(s.x).toBeLessThan(BOARD_WIDTH - 40);
      expect(s.y).toBeGreaterThan(40);
      expect(s.y).toBeLessThan(BOARD_HEIGHT - 40);
      for (const t of STATIONS) if (s !== t) expect(Math.hypot(s.x - t.x, s.y - t.y), `${s.id}-${t.id}`).toBeGreaterThan(30);
    }
  });

  it('선로 모양이 두 역을 정확히 잇는다', () => {
    for (const e of EDGES) {
      const pts = edgePoints(e.b, e.a);
      expect(pts[0]).toEqual([station(e.b).x, station(e.b).y]);
      expect(pts.at(-1)).toEqual([station(e.a).x, station(e.a).y]);
    }
  });
});
