import { memo } from 'react';
import { LINE_BY_ID, LINES, station, STATIONS, type StationId } from '../../shared/board.ts';
import { LABEL_OFFSET, roundedPath } from './geometry.ts';

const LABEL_SIZE = 17;

/** 한강. 노선도 뒤에 옅게 깐다. */
const RIVER = roundedPath(
  [
    [-40, 520],
    [120, 520],
    [330, 592],
    [470, 640],
    [620, 668],
    [800, 668],
    [960, 590],
    [1180, 590],
    [1330, 520],
    [1470, 566],
    [1526, 520],
    [1526, 400],
    [1590, 330],
    [1700, 330],
  ],
  70,
);

/** 전체 보기에서도 이름을 보여 줄 큰 역 */
const LANDMARKS = ['홍대입구', '시청', '왕십리', '군자', '천호', '잠실', '강남', '고속터미널', '사당', '신도림', '여의도', '불광', '삼각지', '옥수'];
/** 조금 더 크게 보이면 함께 보여 줄 역 */
const MORE_LANDMARKS = ['합정', '당산', '공덕', '서울역', '종로3가', '동대문', '신설동', '건대입구', '노량진', '동작', '이수', '대림', '종합운동장', '신당', '교대', '충무로', '경복궁', '신논현', '청담', '가산디지털단지'];

function FarLabels({ ids }: { ids: readonly StationId[] }) {
  return ids.map((id) => {
    const s = station(id);
    const down = s.labelSide === 's' || s.labelSide === 'se' || s.labelSide === 'sw';
    return (
      <g key={id} transform={`translate(${s.x} ${s.y})`}>
        <text
          className="halo fixed-size"
          y={down ? 18 : -9}
          textAnchor="middle"
          fontSize={11.5}
          fontWeight={750}
          strokeWidth={3.5}
          fill="#16181d"
        >
          {id}
        </text>
      </g>
    );
  });
}

/** 역 이름표. 강조 표시에 가리지 않도록 그 위에 따로 그린다. */
export const StaticLabels = memo(function StaticLabels() {
  return (
    <g className="pointer-events-none">
      <g className="labels-near">
        {STATIONS.map((s) => {
          const [dx, dy, anchor] = LABEL_OFFSET[s.labelSide];
          const up = s.labelSide.startsWith('n');
          return (
            <text
              key={s.id}
              className="halo"
              textAnchor={anchor}
              fontSize={LABEL_SIZE}
              fontWeight={s.lines.length > 1 ? 750 : 520}
              strokeWidth={4.5}
              fill="#16181d"
            >
              {s.labelLines.map((line, i) => (
                <tspan
                  key={line}
                  x={s.x + dx}
                  y={s.y + dy + (up ? i - s.labelLines.length + 1 : i) * LABEL_SIZE * 1.1}
                >
                  {line}
                </tspan>
              ))}
            </text>
          );
        })}
      </g>
      <g className="labels-far">
        <FarLabels ids={LANDMARKS} />
      </g>
      <g className="labels-mid">
        <FarLabels ids={MORE_LANDMARKS} />
      </g>
    </g>
  );
});

/** 게임이 진행되어도 바뀌지 않는 노선도 바탕 */
export const StaticMap = memo(function StaticMap() {
  return (
    <g>
      <path d={RIVER} fill="none" stroke="var(--color-river)" strokeWidth={50} strokeLinecap="round" />
      <text x={1130} y={597} fontSize={19} fontWeight={600} letterSpacing={14} fill="#7fb0cf">
        한강
      </text>
      <g fill="none" strokeWidth={8} strokeLinejoin="round" strokeLinecap="round">
        {LINES.flatMap((l) => l.tracks.map((t, i) => <path key={`${l.id}-${i}`} d={roundedPath(t)} stroke={l.color} />))}
      </g>
      <g fill="#fff">
        {STATIONS.map((s) =>
          s.lines.length > 1 ? (
            <circle key={s.id} cx={s.x} cy={s.y} r={9} stroke="#16181d" strokeWidth={3.5} />
          ) : (
            <circle key={s.id} cx={s.x} cy={s.y} r={6} stroke={LINE_BY_ID.get(s.lines[0])!.color} strokeWidth={3} />
          ),
        )}
      </g>
      <LineLegend />
    </g>
  );
});

/** 왼쪽 위 빈 곳에 넣은 노선 안내 */
function LineLegend() {
  return (
    <g transform="translate(176 128)" className="labels-near">
      <text fontSize={22} fontWeight={800} fill="#16181d">
        노선 안내
      </text>
      {LINES.map((l, i) => (
        <g key={l.id} transform={`translate(${(i % 3) * 92} ${34 + Math.floor(i / 3) * 34})`}>
          <circle cx={11} cy={0} r={11} fill={l.color} />
          <text x={11} y={5.5} fontSize={15} fontWeight={800} textAnchor="middle" fill="#fff">
            {l.id}
          </text>
          <text x={28} y={6} fontSize={16} fontWeight={520} fill="#16181d">
            {l.name}
          </text>
        </g>
      ))}
    </g>
  );
}
