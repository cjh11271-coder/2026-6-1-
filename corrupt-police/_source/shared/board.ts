/**
 * 게임판: 서울 지하철 1~9호선을 참고해 만든 149개 역.
 *
 * - ANCHORS 에 적은 역은 그 좌표에 고정되고, 나머지 역은 앞뒤 고정역 사이 선로를 따라
 *   같은 간격으로 자동 배치된다.
 * - 선로(paths)에는 역 이름과 꺾이는 점 [x, y] 를 순서대로 적는다.
 * - 역 이름이 곧 역의 id 다. (판 안에서 이름이 겹치지 않는다)
 */

export type StationId = string;
export type Point = readonly [number, number];
export type LabelSide = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

type PathNode = string | Point;

interface LineSource {
  id: string;
  name: string;
  color: string;
  paths: PathNode[][];
}

export const BOARD_WIDTH = 1640;
export const BOARD_HEIGHT = 1010;

const ANCHORS: Record<StationId, Point> = {
  // 2호선 순환 (판의 뼈대)
  합정: [160, 430],
  홍대입구: [236, 350],
  충정로: [492, 350],
  시청: [566, 350],
  을지로3가: [714, 350],
  을지로4가: [790, 350],
  동대문역사문화공원: [866, 350],
  신당: [968, 350],
  왕십리: [1112, 350],
  성수: [1324, 350],
  건대입구: [1396, 350],
  구의: [1456, 396],
  강변: [1480, 480],
  잠실나루: [1480, 655],
  잠실: [1480, 770],
  잠실새내: [1422, 858],
  종합운동장: [1350, 930],
  교대: [954, 930],
  사당: [716, 930],
  구로디지털단지: [240, 930],
  대림: [170, 860],
  신도림: [160, 770],
  영등포구청: [160, 660],
  당산: [160, 590],
  // 2호선 성수지선
  용두: [1090, 250],
  신답: [1152, 250],
  용답: [1266, 292],

  // 1호선
  신설동: [1040, 215],
  동묘앞: [968, 215],
  동대문: [866, 215],
  종로3가: [714, 215],
  종각: [636, 215],
  서울역: [566, 440],
  남영: [545, 492],
  용산: [545, 592],
  노량진: [500, 725],
  신길: [300, 770],
  구로: [85, 845],
  가산디지털단지: [85, 930],

  // 3호선
  충무로: [780, 440],
  약수: [954, 480],
  옥수: [954, 558],
  압구정: [954, 622],
  고속터미널: [954, 725],
  안국: [714, 142],
  경복궁: [640, 70],
  불광: [285, 70],

  // 4호선
  삼각지: [660, 535],
  이촌: [716, 612],
  동작: [716, 725],
  이수: [716, 840],

  // 5호선
  여의도: [340, 690],
  여의나루: [372, 634],
  마포: [386, 546],
  공덕: [432, 500],
  애오개: [492, 422],
  서대문: [492, 262],
  광화문: [566, 160],
  청구: [968, 415],
  마장: [1164, 298],
  답십리: [1250, 215],
  군자: [1396, 215],
  광나루: [1540, 275],
  천호: [1570, 430],
  아차산: [1466, 215],
  신금호: [1016, 415],
  행당: [1070, 392],

  // 6호선
  응암: [140, 70],
  마포구청: [70, 330],
  효창공원앞: [602, 535],
  새절: [70, 128],

  // 7호선
  자양: [1396, 450],
  청담: [1288, 655],
  논현: [1080, 655],
  내방: [816, 810],

  // 8호선
  강동구청: [1570, 530],
  몽촌토성: [1570, 626],

  // 9호선
  국회의사당: [246, 640],
  샛강: [416, 690],
  사평: [992, 763],
  신논현: [1072, 805],
};

const LINE_SOURCES: LineSource[] = [
  {
    id: '1',
    name: '1호선',
    color: '#0052A4',
    paths: [
      ['신설동', '동묘앞', '동대문', '종로5가', '종로3가', '종각', [622, 215], [566, 271], '시청', '서울역', [566, 458], [545, 479], '남영', '용산', [545, 680], '노량진', [455, 770], '대방', '신길', '영등포', '신도림', '구로', '가산디지털단지'],
    ],
  },
  {
    id: '2',
    name: '2호선',
    color: '#00A84D',
    paths: [
      ['합정', [160, 426], '홍대입구', '신촌', '이대', '아현', '충정로', '시청', '을지로입구', '을지로3가', '을지로4가', '동대문역사문화공원', '신당', '상왕십리', '왕십리', '한양대', '뚝섬', '성수', '건대입구', [1410, 350], '구의', [1480, 420], '강변', '잠실나루', '잠실', [1480, 800], '잠실새내', '종합운동장', '삼성', '선릉', '역삼', '강남', '교대', '서초', '방배', '사당', '낙성대', '서울대입구', '봉천', '신림', '신대방', '구로디지털단지', '대림', [160, 850], '신도림', '문래', '영등포구청', '당산', '합정'],
      ['신설동', [1075, 250], '용두', '신답', [1224, 250], '용답', '성수'],
    ],
  },
  {
    id: '3',
    name: '3호선',
    color: '#EF7C1C',
    paths: [
      ['불광', '녹번', '홍제', '무악재', '독립문', '경복궁', [656, 70], [714, 128], '안국', '종로3가', '을지로3가', [714, 374], '충무로', [820, 480], '동대입구', '약수', '금호', '옥수', '압구정', '신사', '잠원', '고속터미널', '교대'],
    ],
  },
  {
    id: '4',
    name: '4호선',
    color: '#00A5DE',
    paths: [
      ['동대문', '동대문역사문화공원', [866, 366], [796, 436], '충무로', '명동', '회현', '서울역', '숙대입구', '삼각지', '신용산', '이촌', '동작', '이수', '사당'],
    ],
  },
  {
    id: '5',
    name: '5호선',
    color: '#996CAC',
    paths: [
      ['영등포구청', [190, 660], '영등포시장', '신길', [340, 730], '여의도', [340, 666], '여의나루', [372, 560], '마포', '공덕', [492, 440], '애오개', '충정로', '서대문', [492, 234], '광화문', [659, 160], '종로3가', [790, 291], '을지로4가', [798, 358], [858, 358], '동대문역사문화공원', [931, 415], '청구', '신금호', [1047, 415], '행당', '왕십리', '마장', '답십리', '장한평', '군자', '아차산', [1480, 215], '광나루', [1570, 305], '천호'],
    ],
  },
  {
    id: '6',
    name: '6호선',
    color: '#CD7C2F',
    paths: [
      ['불광', '역촌', '응암', [110, 70], [70, 110], '새절', '증산', '디지털미디어시티', '월드컵경기장', '마포구청', [70, 340], '망원', '합정', [230, 500], '상수', '광흥창', '대흥', '공덕', [480, 500], [515, 535], '효창공원앞', '삼각지', '녹사평', '이태원', '한강진', [899, 535], '버티고개', '약수', [954, 429], '청구', '신당', '동묘앞'],
    ],
  },
  {
    id: '7',
    name: '7호선',
    color: '#747F00',
    paths: [
      ['군자', '어린이대공원', '건대입구', '자양', [1396, 567], [1308, 655], '청담', '강남구청', '학동', '논현', [1024, 655], '반포', '고속터미널', [869, 810], '내방', [746, 810], '이수', [696, 860], '남성', '숭실대입구', '상도', '장승배기', '신대방삼거리', '보라매', '신풍', '대림', '남구로', '가산디지털단지'],
    ],
  },
  {
    id: '8',
    name: '8호선',
    color: '#E6186C',
    paths: [['천호', '강동구청', '몽촌토성', [1570, 680], '잠실']],
  },
  {
    id: '9',
    name: '9호선',
    color: '#A08B3F',
    paths: [
      ['당산', [196, 590], '국회의사당', [296, 690], '여의도', '샛강', [465, 690], '노량진', '노들', '흑석', '동작', '구반포', '신반포', '고속터미널', '사평', [1034, 805], '신논현', '언주', '선정릉', [1225, 805], '삼성중앙', '봉은사', '종합운동장'],
    ],
  },
];

/** 이름표를 역의 어느 쪽에 둘지. 적지 않은 역은 아래쪽('s'). */
const LABEL_SIDES: Record<StationId, LabelSide> = {
  // 왼쪽 위 6호선
  새절: 'e', 증산: 'e', 디지털미디어시티: 'e', 월드컵경기장: 'e', 마포구청: 'e', 망원: 'e',
  합정: 'sw', 상수: 'ne', 공덕: 'nw', 효창공원앞: 's', 녹사평: 's', 이태원: 's', 한강진: 's', 버티고개: 'nw',
  // 2호선
  홍대입구: 'n', 신촌: 'n', 이대: 'n', 아현: 'n', 충정로: 'se', 시청: 'ne', 을지로입구: 's', 을지로3가: 'nw',
  을지로4가: 's', 동대문역사문화공원: 'ne', 신당: 'se', 상왕십리: 'n', 왕십리: 'se', 한양대: 'n', 뚝섬: 's', 성수: 's',
  건대입구: 'ne', 구의: 'ne', 강변: 'w', 잠실나루: 'w', 잠실: 'w', 잠실새내: 'se', 용두: 'n', 신답: 'n', 용답: 'ne',
  대림: 'w', 신도림: 'nw', 문래: 'w', 영등포구청: 'w', 당산: 'w',
  // 1호선
  종각: 'n', 종로3가: 'ne', 종로5가: 's', 동대문: 'n', 동묘앞: 'n', 신설동: 'n', 서울역: 'nw', 남영: 'w', 용산: 'w',
  노량진: 'se', 대방: 's', 신길: 's', 영등포: 's', 구로: 'w',
  // 3호선
  안국: 'e', 충무로: 'sw', 동대입구: 'n', 약수: 'e', 금호: 'e', 옥수: 'e', 압구정: 'w', 신사: 'w', 잠원: 'w', 고속터미널: 'nw',
  // 4호선
  명동: 'n', 회현: 'n', 숙대입구: 'e', 삼각지: 'ne', 신용산: 'e', 이촌: 'e', 동작: 'se', 이수: 'se',
  // 5호선
  영등포시장: 'e', 여의도: 'se', 여의나루: 'e', 마포: 'se', 애오개: 'w', 서대문: 'e', 광화문: 'n', 청구: 'ne', 신금호: 's', 행당: 'se',
  마장: 'nw', 답십리: 'n', 장한평: 'n', 군자: 'n', 아차산: 'n', 광나루: 'ne', 천호: 'w',
  // 7·8·9호선
  어린이대공원: 'e', 자양: 'w', 청담: 's', 반포: 'nw', 내방: 'n', 신대방삼거리: 'n', 남구로: 'se',
  노들: 'n', 강동구청: 'w', 몽촌토성: 'w', 국회의사당: 'ne', 샛강: 'n', 사평: 'ne', 삼성중앙: 'ne', 봉은사: 'ne',
};

/** 두 줄로 쓰는 긴 이름 */
const LABEL_LINES: Record<StationId, string[]> = {
  동대문역사문화공원: ['동대문역사', '문화공원'],
  디지털미디어시티: ['디지털', '미디어시티'],
  구로디지털단지: ['구로디지털', '단지'],
  가산디지털단지: ['가산디지털', '단지'],
};

export interface Station {
  id: StationId;
  x: number;
  y: number;
  lines: string[];
  neighbors: StationId[];
  labelSide: LabelSide;
  labelLines: string[];
}

export interface Edge {
  a: StationId;
  b: StationId;
  line: string;
  /** a 에서 b 까지 선로를 따라가는 점들 */
  points: Point[];
}

export interface Line {
  id: string;
  name: string;
  color: string;
  /** 그리기용 꺾은선 */
  tracks: Point[][];
}

const isPoint = (n: PathNode): n is Point => typeof n !== 'string';
const dist = (p: Point, q: Point) => Math.hypot(p[0] - q[0], p[1] - q[1]);

/** 꺾은선에서 시작점으로부터 길이 d 만큼 떨어진 점 */
function pointAt(poly: Point[], d: number): Point {
  let left = d;
  for (let i = 1; i < poly.length; i++) {
    const seg = dist(poly[i - 1], poly[i]);
    if (left <= seg || i === poly.length - 1) {
      const t = seg === 0 ? 0 : Math.min(1, left / seg);
      return [
        Math.round((poly[i - 1][0] + (poly[i][0] - poly[i - 1][0]) * t) * 10) / 10,
        Math.round((poly[i - 1][1] + (poly[i][1] - poly[i - 1][1]) * t) * 10) / 10,
      ];
    }
    left -= seg;
  }
  return poly[poly.length - 1];
}

/** 꺾은선에서 길이 [from, to] 구간만 잘라낸다 */
function slice(poly: Point[], from: number, to: number): Point[] {
  const out: Point[] = [pointAt(poly, from)];
  let acc = 0;
  for (let i = 1; i < poly.length - 1; i++) {
    acc += dist(poly[i - 1], poly[i]);
    if (acc > from + 0.5 && acc < to - 0.5) out.push(poly[i]);
  }
  out.push(pointAt(poly, to));
  return out;
}

function buildBoard() {
  const stations = new Map<StationId, Station>();
  const edges: Edge[] = [];
  const lines: Line[] = [];

  const ensure = (id: StationId, at: Point, line: string) => {
    let s = stations.get(id);
    if (!s) {
      s = {
        id,
        x: at[0],
        y: at[1],
        lines: [],
        neighbors: [],
        labelSide: LABEL_SIDES[id] ?? 's',
        labelLines: LABEL_LINES[id] ?? [id],
      };
      stations.set(id, s);
    }
    if (!s.lines.includes(line)) s.lines.push(line);
    return s;
  };
  const link = (a: StationId, b: StationId) => {
    const sa = stations.get(a)!;
    const sb = stations.get(b)!;
    if (!sa.neighbors.includes(b)) sa.neighbors.push(b);
    if (!sb.neighbors.includes(a)) sb.neighbors.push(a);
  };

  for (const src of LINE_SOURCES) {
    const tracks: Point[][] = [];
    for (const path of src.paths) {
      const track: Point[] = [];
      let from = -1; // 직전 고정역의 위치
      for (let i = 0; i < path.length; i++) {
        const node = path[i];
        if (isPoint(node) || !ANCHORS[node]) continue;
        const here = ANCHORS[node];
        ensure(node, here, src.id);
        if (from >= 0) {
          const between = path.slice(from + 1, i);
          const poly: Point[] = [ANCHORS[path[from] as string], ...between.filter(isPoint), here];
          const names = between.filter((n): n is string => !isPoint(n));
          let total = 0;
          for (let k = 1; k < poly.length; k++) total += dist(poly[k - 1], poly[k]);
          const step = total / (names.length + 1);
          names.forEach((n, k) => ensure(n, pointAt(poly, step * (k + 1)), src.id));
          const chain = [path[from] as string, ...names, node];
          for (let k = 1; k < chain.length; k++) {
            link(chain[k - 1], chain[k]);
            edges.push({
              a: chain[k - 1],
              b: chain[k],
              line: src.id,
              points: slice(poly, step * (k - 1), step * k),
            });
          }
          track.push(...poly.slice(1));
        } else {
          track.push(here);
        }
        from = i;
      }
      tracks.push(track);
    }
    lines.push({ id: src.id, name: src.name, color: src.color, tracks });
  }
  return { stations, edges, lines };
}

const built = buildBoard();

export const LINES: readonly Line[] = built.lines;
export const EDGES: readonly Edge[] = built.edges;
export const STATIONS: readonly Station[] = [...built.stations.values()];
export const STATION_IDS: readonly StationId[] = STATIONS.map((s) => s.id);
export const LINE_BY_ID: ReadonlyMap<string, Line> = new Map(LINES.map((l) => [l.id, l]));

const byId: ReadonlyMap<StationId, Station> = built.stations;

export function station(id: StationId): Station {
  const s = byId.get(id);
  if (!s) throw new Error(`없는 역: ${id}`);
  return s;
}

export const isStation = (id: unknown): id is StationId => typeof id === 'string' && byId.has(id);

export const neighborsOf = (id: StationId): readonly StationId[] => station(id).neighbors;

export const areAdjacent = (a: StationId, b: StationId): boolean => station(a).neighbors.includes(b);

/** 두 역 사이 선로 모양. 방향에 맞춰 돌려준다. */
export function edgePoints(a: StationId, b: StationId): Point[] {
  for (const e of EDGES) {
    if (e.a === a && e.b === b) return e.points;
    if (e.a === b && e.b === a) return [...e.points].reverse();
  }
  const sa = station(a);
  const sb = station(b);
  return [
    [sa.x, sa.y],
    [sb.x, sb.y],
  ];
}
