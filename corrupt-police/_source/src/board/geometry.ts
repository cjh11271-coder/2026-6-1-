import { edgePoints, station, type LabelSide, type Point, type StationId } from '../../shared/board.ts';

/** 꺾인 곳을 둥글게 이은 선 */
export function roundedPath(points: readonly Point[], radius = 26): string {
  let d = `M${points[0]}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b, c] = [points[i - 1], points[i], points[i + 1]];
    const before = Math.hypot(a[0] - b[0], a[1] - b[1]);
    const after = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const r = Math.min(radius, before / 2, after / 2);
    if (r < 0.5) {
      d += `L${b}`;
      continue;
    }
    const p = [b[0] + ((a[0] - b[0]) * r) / before, b[1] + ((a[1] - b[1]) * r) / before];
    const q = [b[0] + ((c[0] - b[0]) * r) / after, b[1] + ((c[1] - b[1]) * r) / after];
    d += `L${p}Q${b} ${q}`;
  }
  return points.length > 1 ? `${d}L${points[points.length - 1]}` : d;
}

/** 역을 차례로 지나는 길을 선로 모양대로 그린 선 */
export function routePath(stations: readonly StationId[]): string {
  if (stations.length < 2) return '';
  const points: Point[] = [];
  for (let i = 1; i < stations.length; i++) {
    const part = edgePoints(stations[i - 1], stations[i]);
    points.push(...(i === 1 ? part : part.slice(1)));
  }
  return roundedPath(points, 14);
}

/** 이름표 위치: [가로, 세로, 정렬] */
export const LABEL_OFFSET: Record<LabelSide, readonly [number, number, 'start' | 'middle' | 'end']> = {
  n: [0, -15, 'middle'],
  s: [0, 27, 'middle'],
  e: [13, 6, 'start'],
  w: [-13, 6, 'end'],
  ne: [9, -10, 'start'],
  nw: [-9, -10, 'end'],
  se: [9, 22, 'start'],
  sw: [-9, 22, 'end'],
};

/** 말을 역의 위에 쌓을지 아래에 쌓을지. 이름표를 가리지 않는 쪽으로 한다. */
export const stackUp = (id: StationId): boolean => !station(id).labelSide.startsWith('n');

/** 한글은 1칸, 영문·숫자는 약 0.6칸으로 어림한 글자 폭 */
export function textWidth(text: string, size: number): number {
  let w = 0;
  for (const ch of text) w += /[\u1100-\u11ff\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(ch) ? 0.94 : ch === ' ' ? 0.3 : 0.6;
  return w * size;
}

const ARROWS = ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'];

/** from 에서 to 로 갈 때 노선도에서 보이는 방향 */
export function arrowTo(from: StationId, to: StationId): string {
  // 선로가 휘어 있으면 출발하는 쪽 방향을 보여 준다
  const [a, b] = edgePoints(from, to);
  const turn = Math.round(Math.atan2(b[1] - a[1], b[0] - a[0]) / (Math.PI / 4));
  return ARROWS[(turn + 8) % 8];
}

/** 두 역을 잇는 노선들의 번호 */
export function linesBetween(a: StationId, b: StationId): string[] {
  const other = station(b).lines;
  return station(a).lines.filter((l) => other.includes(l));
}
