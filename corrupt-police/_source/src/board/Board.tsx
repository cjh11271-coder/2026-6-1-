import { Locate, Maximize, Minus, Plus } from 'lucide-react';
import { memo, useImperativeHandle, useMemo, useRef, type Ref } from 'react';
import { LINE_BY_ID, station, type StationId } from '../../shared/board.ts';
import type { TeamId } from '../../shared/types.ts';
import { useCamera, type CameraApi } from './camera.ts';
import { routePath, stackUp, textWidth } from './geometry.ts';
import { StaticLabels, StaticMap } from './StaticMap.tsx';

export interface Token {
  id: string;
  name: string;
  station: StationId;
  /** 경찰이면 팀, 도둑이면 null */
  team: TeamId | null;
  me?: boolean;
  /** 아직 확정하지 않은 자리 */
  faint?: boolean;
  /** 부패 경찰인 것을 아는 사람에게만 노란 글씨로 보여 준다 */
  corrupt?: boolean;
}

export interface ClueMark {
  station: StationId;
  state: 'yes' | 'no' | 'conflict';
  round: number;
  /** 모든 팀에 공지된 단서 */
  shared: boolean;
}

export interface Route {
  id: string;
  stations: readonly StationId[];
  dashed?: boolean;
}

interface Props {
  ref?: Ref<CameraApi>;
  tokens: readonly Token[];
  clues?: readonly ClueMark[];
  pieces?: readonly { station: StationId; taken: boolean }[];
  /** 도둑이 지나간 역 */
  visited?: readonly StationId[];
  reachable?: readonly StationId[];
  selected?: StationId | null;
  routes?: readonly Route[];
  /** 이번 라운드에 체포를 시도했다가 실패한 역 */
  failed?: readonly StationId[];
  onTap?: (id: StationId) => void;
  /** 내 말이 있는 역. 있으면 처음에 이 역을 보여 주고 '내 위치' 단추를 단다 */
  home?: StationId | null;
  /** 움직이지 않는 화면 (TV) */
  still?: boolean;
  /** 이름표 글자 크기(px) */
  tokenSize?: number;
}

const NONE: readonly never[] = [];

export const Board = memo(function Board({
  ref,
  tokens,
  clues = NONE,
  pieces = NONE,
  visited = NONE,
  reachable = NONE,
  selected = null,
  routes = NONE,
  failed = NONE,
  onTap,
  home = null,
  still = false,
  tokenSize = 13,
}: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const layerRef = useRef<SVGGElement>(null);
  const preferRef = useRef(reachable);
  preferRef.current = reachable;
  const tapRef = useRef(onTap);
  tapRef.current = onTap;

  const { camera, handlers } = useCamera(svgRef, layerRef, { still, prefer: preferRef, onTap: tapRef, start: home });
  useImperativeHandle(ref, () => camera, [camera]);

  const clueAt = useMemo(() => new Set(clues.map((c) => c.station)), [clues]);

  return (
    <div className="relative h-full w-full overflow-hidden">
      <svg
        ref={svgRef}
        className={`board ${still ? 'still' : ''}`}
        role="img"
        aria-label="서울 지하철 노선도를 참고한 게임판"
        {...handlers}
      >
        <g ref={layerRef}>
          <StaticMap />

          {routes.map((r) => (
            <g key={r.id} fill="none" strokeLinejoin="round" strokeLinecap="round" className="pointer-events-none">
              <path d={routePath(r.stations)} stroke="#16181d" strokeWidth={16} />
              <path
                d={routePath(r.stations)}
                stroke="var(--color-exit)"
                strokeWidth={9}
                strokeDasharray={r.dashed ? '1 15' : undefined}
              />
            </g>
          ))}

          {visited.map((id) =>
            clueAt.has(id) ? null : <circle key={id} cx={station(id).x} cy={station(id).y} r={4.5} fill="#16181d" />,
          )}

          {reachable.map((id) => (
            <circle
              key={id}
              className="reach"
              cx={station(id).x}
              cy={station(id).y}
              r={18}
              fill="var(--color-exit)"
              fillOpacity={0.45}
              stroke="#16181d"
              strokeWidth={3}
            />
          ))}

          {selected && (
            <At id={selected}>
              <circle r={17} fill="none" stroke="#fff" strokeWidth={8} />
              <circle r={17} fill="none" stroke="#16181d" strokeWidth={5} />
              <circle r={17} fill="none" stroke="var(--color-exit)" strokeWidth={2} />
            </At>
          )}

          <TokenDots tokens={tokens} />
          <StaticLabels />
          {clues.map((c) => (
            <ClueBadge key={c.station} mark={c} />
          ))}
          {failed.map((id) => (
            <At key={`x${id}`} id={id}>
              <path d="M-8-8L8 8M8-8L-8 8" stroke="#fff" strokeWidth={8} strokeLinecap="round" />
              <path d="M-8-8L8 8M8-8L-8 8" stroke="var(--color-alert)" strokeWidth={4.5} strokeLinecap="round" />
            </At>
          ))}
          {pieces.map((p) => (
            <At key={`p${p.station}`} id={p.station}>
              <PieceShape taken={p.taken} />
            </At>
          ))}

          <TokenNames tokens={tokens} size={tokenSize} />
        </g>
      </svg>

      {!still && (
        <div className="absolute right-3 bottom-3 flex gap-2 side:flex-col">
          <MapButton label="확대" onClick={() => camera.zoom(1.5)}>
            <Plus />
          </MapButton>
          <MapButton label="축소" onClick={() => camera.zoom(1 / 1.5)}>
            <Minus />
          </MapButton>
          <MapButton label="노선도 전체 보기" onClick={() => camera.fit()}>
            <Maximize />
          </MapButton>
          {home && (
            <MapButton label="내 위치 보기" onClick={() => camera.focus(home)}>
              <Locate />
            </MapButton>
          )}
        </div>
      )}
    </div>
  );
});

function MapButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="grid size-11 place-items-center rounded-lg bg-white text-ink shadow-sign hover:bg-tile"
    >
      {children}
    </button>
  );
}

/** 그 역 자리에, 확대해도 크기가 거의 그대로인 그림을 놓는다 */
function At({ id, children }: { id: StationId; children: React.ReactNode }) {
  const s = station(id);
  return (
    <g transform={`translate(${s.x} ${s.y})`} data-station={id}>
      <g className="fixed-size">{children}</g>
    </g>
  );
}

export function PieceShape({ taken }: { taken: boolean }) {
  return taken ? (
    <path d="M0-9L9 0L0 9L-9 0Z" fill="#fff" stroke="#8a93a0" strokeWidth={2.5} strokeDasharray="3 2.5" />
  ) : (
    <>
      <path d="M0-12L12 0L0 12L-12 0Z" fill="#fff" />
      <path d="M0-10L10 0L0 10L-10 0Z" fill="var(--color-exit)" stroke="#16181d" strokeWidth={2.5} />
    </>
  );
}

/** 단서 표시. 숫자는 조사한 라운드 */
export function ClueShape({ mark }: { mark: Pick<ClueMark, 'state' | 'round' | 'shared'> }) {
  const look = {
    yes: { fill: 'var(--color-exit)', stroke: '#16181d', text: '#16181d' },
    no: { fill: '#eef1f4', stroke: '#6b7482', text: '#555e6b' },
    conflict: { fill: 'var(--color-alert)', stroke: '#fff', text: '#fff' },
  }[mark.state];
  return (
    <>
      {mark.shared && <circle r={16} fill="#16181d" />}
      <circle r={12} fill={look.fill} stroke={mark.shared ? '#fff' : look.stroke} strokeWidth={2.5} />
      <text y={4.8} textAnchor="middle" fontSize={13} fontWeight={800} fill={look.text}>
        {mark.state === 'conflict' ? '?!' : mark.round}
      </text>
    </>
  );
}

function ClueBadge({ mark }: { mark: ClueMark }) {
  return (
    <At id={mark.station}>
      <ClueShape mark={mark} />
    </At>
  );
}

const TEAM_FILL: Record<TeamId, string> = {
  red: 'var(--color-team-red)',
  blue: 'var(--color-team-blue)',
  green: 'var(--color-team-green)',
  purple: 'var(--color-team-purple)',
};
const fillOf = (team: TeamId | null) => (team ? TEAM_FILL[team] : '#16181d');
const TEAM_ORDER: (TeamId | null)[] = [null, 'red', 'blue', 'green', 'purple'];

/** 한 역에 이보다 많으면 나머지는 "+몇"으로 줄인다 */
const MAX_PILLS = 5;

/** 말이 이만큼 적으면 작게 볼 때도 점 대신 이름표를 보여 준다 */
const FEW = 5;

function byStation(tokens: readonly Token[]): [StationId, Token[]][] {
  const map = new Map<StationId, Token[]>();
  for (const t of tokens) map.set(t.station, [...(map.get(t.station) ?? []), t]);
  for (const list of map.values()) {
    list.sort((a, b) => Number(b.me ?? 0) - Number(a.me ?? 0) || TEAM_ORDER.indexOf(a.team) - TEAM_ORDER.indexOf(b.team));
  }
  // 아래쪽 역의 이름표가 위쪽 역 이름표에 가리지 않게 위에서부터 그린다
  return [...map.entries()].sort((a, b) => station(a[0]).y - station(b[0]).y);
}

/** 말이 있는 역을 팀 색으로 칠한다 */
const TokenDots = memo(function TokenDots({ tokens }: { tokens: readonly Token[] }) {
  return byStation(tokens).map(([id, [first]]) => (
    <g key={id} data-station={id}>
      <circle cx={station(id).x} cy={station(id).y} r={11} fill={fillOf(first.team)} stroke="#fff" strokeWidth={3} />
      <circle cx={station(id).x} cy={station(id).y} r={4.5} fill={first.team ? '#fff' : 'var(--color-exit)'} />
    </g>
  ));
});

const TokenNames = memo(function TokenNames({ tokens, size }: { tokens: readonly Token[]; size: number }) {
  const groups = useMemo(() => byStation(tokens), [tokens]);
  const few = tokens.length <= FEW;
  return (
    <>
      <g className={few ? '' : 'tokens-near'}>
        {groups.map(([id, list]) => (
          <PillStack key={id} id={id} list={list} size={size} />
        ))}
      </g>
      {!few && (
        <g className="tokens-far">
          {groups.map(([id, list]) => (
            <DotCluster key={id} id={id} list={list} />
          ))}
        </g>
      )}
    </>
  );
});

function PillStack({ id, list, size }: { id: StationId; list: Token[]; size: number }) {
  const s = station(id);
  const up = stackUp(id) ? -1 : 1;
  const height = size * 1.65;
  const step = height + 3;
  const shown = list.length > MAX_PILLS ? list.slice(0, MAX_PILLS - 1) : list;
  const rest = list.length - shown.length;
  const first = list[0];
  return (
    <g data-station={id}>
      <g transform={`translate(${s.x} ${s.y + up * 9})`}>
        <g className="fixed-size">
          <path d={`M-5 ${up * 9}L5 ${up * 9}L0 ${up * 1}Z`} fill={fillOf(first.team)} />
          {shown.map((t, i) => {
            const width = textWidth(t.name, size) + size * 1.15;
            return (
              <g
                key={t.id}
                transform={`translate(0 ${up * (height / 2 + 7 + i * step)})`}
                opacity={t.faint ? 0.62 : 1}
              >
                <rect
                  x={-width / 2}
                  y={-height / 2}
                  width={width}
                  height={height}
                  rx={height / 2}
                  fill={fillOf(t.team)}
                  stroke={t.me ? 'var(--color-exit)' : '#fff'}
                  strokeWidth={t.me ? 3 : 2}
                />
                <text
                  y={size * 0.36}
                  textAnchor="middle"
                  fontSize={size}
                  fontWeight={750}
                  fill={t.team && !t.corrupt ? '#fff' : 'var(--color-exit)'}
                >
                  {t.name}
                </text>
              </g>
            );
          })}
          {rest > 0 && (
            <g transform={`translate(0 ${up * (height / 2 + 7 + shown.length * step)})`}>
              <rect x={-size * 1.7} y={-height / 2} width={size * 3.4} height={height} rx={height / 2} fill="#fff" stroke="#16181d" strokeWidth={2} />
              <text y={size * 0.36} textAnchor="middle" fontSize={size} fontWeight={750} fill="#16181d">
                +{rest}명
              </text>
            </g>
          )}
        </g>
      </g>
    </g>
  );
}

/** 전체 보기: 팀마다 점 하나, 여러 명이면 숫자 */
function DotCluster({ id, list }: { id: StationId; list: Token[] }) {
  const byTeam = TEAM_ORDER.map((team) => ({ team, members: list.filter((t) => t.team === team) })).filter(
    (g) => g.members.length,
  );
  return (
    <At id={id}>
      {byTeam.map((g, i) => {
        const me = g.members.some((t) => t.me);
        return (
          <g key={g.team ?? 'thief'} transform={`translate(${(i - (byTeam.length - 1) / 2) * 13} 0)`}>
            <circle r={me ? 9.5 : 7.5} fill={fillOf(g.team)} stroke={me ? 'var(--color-exit)' : '#fff'} strokeWidth={me ? 3 : 2} />
            {g.members.length > 1 && (
              <text y={3.8} textAnchor="middle" fontSize={10.5} fontWeight={800} fill={g.team ? '#fff' : 'var(--color-exit)'}>
                {g.members.length}
              </text>
            )}
          </g>
        );
      })}
    </At>
  );
}

/** 노선 색 동그라미 */
export function LineDot({ line, size = 18 }: { line: string; size?: number }) {
  const l = LINE_BY_ID.get(line)!;
  return (
    <span
      className="inline-grid shrink-0 place-items-center rounded-full font-extrabold text-white"
      style={{ background: l.color, width: size, height: size, fontSize: size * 0.64, lineHeight: 1 }}
      title={l.name}
    >
      {l.id}
    </span>
  );
}
