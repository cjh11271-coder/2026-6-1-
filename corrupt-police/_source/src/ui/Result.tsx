/** 결과 발표. 학생, 교사, TV 화면이 함께 쓴다. */
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { StationId } from '../../shared/board.ts';
import { formatPieces, teamName } from '../../shared/rules.ts';
import type { FinalResult, PublicView, Role, TeamVerdict } from '../../shared/types.ts';
import { Board, type Route, type Token } from '../board/Board.tsx';
import { josa, nameOf } from '../lib/derive.ts';
import { TeamChip } from './kit.tsx';
import { overText } from './records.tsx';

const ROLE_NAME: Record<Role, string> = { thief: '도둑', corrupt: '부패 경찰', police: '일반 경찰' };

export function RoleChip({ role }: { role: Role }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-[0.86em] font-bold ${
        role === 'thief' ? 'bg-ink text-exit' : role === 'corrupt' ? 'bg-navy text-exit' : 'bg-navy text-white'
      }`}
    >
      {ROLE_NAME[role]}
    </span>
  );
}

/** 팀 하나의 투표 결과와 진짜 정체 */
export function VerdictCard({ view, verdict: v, big = false }: { view: PublicView; verdict: TeamVerdict; big?: boolean }) {
  const label = (id: string) => (id === 'none' ? '없음' : nameOf(view, id));
  const rows = Object.entries(v.tally).sort((a, b) => b[1] - a[1]);
  const most = Math.max(1, ...rows.map(([, n]) => n));

  let stamp: string;
  let text: ReactNode;
  if (v.corrupt && v.correct) {
    stamp = '검거 성공';
    text = <>진짜 부패 경찰이 맞습니다.</>;
  } else if (v.corrupt && v.accused) {
    stamp = '검거 실패';
    text = (
      <>
        하지만 {josa(nameOf(view, v.accused), '은', '는')} 일반 경찰이고, 진짜 부패 경찰은 <b>{nameOf(view, v.corrupt)}</b>입니다.
      </>
    );
  } else if (v.corrupt) {
    stamp = '검거 실패';
    text = <>하지만 <b>{josa(nameOf(view, v.corrupt), '이', '가')}</b> 부패 경찰이었습니다.</>;
  } else if (v.accused) {
    stamp = '검거 실패';
    text = <>하지만 이 팀에는 부패 경찰이 없었습니다.</>;
  } else {
    stamp = '정답';
    text = <>정말로 이 팀에는 부패 경찰이 없었습니다.</>;
  }

  return (
    <article className={`pop-in overflow-hidden rounded-xl bg-white shadow-sign ${big ? 'text-[1.9rem]' : 'text-[16px]'}`}>
      <header className={`flex items-center justify-between px-5 py-3 text-white ${TEAM_HEAD[v.team]}`}>
        <h3 className="font-sign text-[1.4em] leading-tight">{teamName(v.team)}</h3>
        <span
          className={`stamp font-sign rounded-md border-[3px] px-2.5 pt-1 pb-0.5 text-[1.15em] leading-none ${
            v.correct ? 'border-exit bg-ink text-exit' : 'border-white bg-white text-alert'
          }`}
        >
          {stamp}
        </span>
      </header>
      <div className="space-y-3 px-5 py-4">
        <ul className="space-y-1.5" aria-label="득표">
          {rows.map(([id, n]) => (
            <li key={id} className="grid grid-cols-[minmax(4.5em,auto)_1fr_auto] items-center gap-2.5">
              <span className={v.accused === id ? 'font-extrabold' : ''}>{label(id)}</span>
              <span className="h-[0.75em] rounded-sm bg-tile">
                <span
                  className={`block h-full rounded-sm ${v.accused === id ? 'bg-ink' : 'bg-soft/45'}`}
                  style={{ width: `${(n / most) * 100}%` }}
                />
              </span>
              <span className="tabular-nums">{n}표</span>
            </li>
          ))}
          {!rows.length && <li className="text-soft">아무도 투표하지 않았습니다.</li>}
        </ul>
        <p className="leading-relaxed">
          {v.accused ? (
            <>
              <b>{josa(nameOf(view, v.accused), '을', '를')}</b> 지목했습니다.{' '}
            </>
          ) : (
            <>아무도 지목하지 않았습니다. </>
          )}
          {text}
        </p>
      </div>
    </article>
  );
}

const TEAM_HEAD = {
  red: 'bg-team-red',
  blue: 'bg-team-blue',
  green: 'bg-team-green',
  purple: 'bg-team-purple',
} as const;

/** 훔친 피스가 어떻게 나뉘었는지 한 줄 요약 */
export function PieceSummary({ view, final }: { view: PublicView; final: FinalResult }) {
  const arrested = view.players.filter((p) => p.arrested).length;
  const cells: [string, string][] = [
    ['훔친 피스', `${final.total}개`],
    ['상납한 피스', `${formatPieces(final.tribute)}개`],
    ['체포된 도둑', `${arrested}명`],
  ];
  return (
    <dl className="grid grid-cols-3 overflow-hidden rounded-xl bg-ink text-white">
      {cells.map(([k, v]) => (
        <div key={k} className="border-l border-white/20 px-3 py-3 text-center first:border-0">
          <dt className="text-[0.86em] text-white/80">{k}</dt>
          <dd className="font-sign mt-0.5 text-[1.5em] leading-tight text-exit">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** 모두의 신분과 받은 피스 */
export function ScoreList({
  view,
  final,
  meId,
  notes = true,
  className = '',
}: {
  view: PublicView;
  final: FinalResult;
  meId?: string;
  notes?: boolean;
  className?: string;
}) {
  const scores = useMemo(() => [...final.scores].sort((a, b) => b.pieces - a.pieces), [final]);
  return (
    <ul className={className}>
      {scores.map((s) => (
        <li
          key={s.id}
          className={`flex break-inside-avoid items-center gap-2 border-b border-edge px-3 py-2 ${s.id === meId ? 'bg-exit/45' : ''}`}
        >
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-1.5">
              <b>{nameOf(view, s.id)}</b>
              <RoleChip role={s.role} />
              {s.team && <TeamChip team={s.team} />}
            </span>
            {notes && s.notes.length > 0 && <span className="mt-0.5 block text-[0.88em] leading-snug text-soft">{s.notes.join('. ')}</span>}
          </span>
          <span className="font-sign shrink-0 text-[1.45em] tabular-nums">
            {formatPieces(s.pieces)}
            <span className="ml-0.5 font-sans text-[0.55em] font-bold">개</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** 사실과 다르게 알린 조사 결과 */
export function LieList({ view, final }: { view: PublicView; final: FinalResult }) {
  if (!final.lies.length) return <p>조사 결과를 거짓으로 알린 사람이 없었습니다.</p>;
  const said = (b: boolean) => (b ? '단서 있음' : '단서 없음');
  return (
    <ul className="space-y-1.5">
      {final.lies.map((l, i) => (
        <li key={i} className="rounded-lg bg-white px-3 py-2 leading-snug">
          {l.round}라운드 <b>{nameOf(view, l.by)}</b> ({ROLE_NAME[final.roles[l.by]]}): {l.station}에서 ‘{said(l.found)}’을 보고 ‘
          {said(l.claim)}’이라고 말함
        </li>
      ))}
    </ul>
  );
}

/** 도둑이 어떻게 움직였는지 라운드별로 다시 본다 */
export function Replay({ view, final, auto = false, still = false, tokenSize }: { view: PublicView; final: FinalResult; auto?: boolean; still?: boolean; tokenSize?: number }) {
  const last = view.over?.round ?? 0;
  const [round, setRound] = useState(0);
  const [playing, setPlaying] = useState(auto);

  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(
      () => {
        if (round < last) setRound(round + 1);
        else if (auto) setRound(0);
        else setPlaying(false);
      },
      round === last ? 4000 : 1700,
    );
    return () => clearTimeout(t);
  }, [playing, round, last, auto]);

  const { tokens, routes, pieces } = useMemo(() => {
    const tokens: Token[] = [];
    const routes: Route[] = [];
    const caught = new Map<string, number>();
    for (const f of view.feed) if (f.kind === 'arrest') for (const n of f.caught) caught.set(n, f.round);

    for (const id of Object.keys(final.roles).filter((x) => final.roles[x] === 'thief')) {
      const name = nameOf(view, id);
      const out = caught.get(name) ?? Infinity;
      if (round > out) continue;
      const mine = final.trails.filter((t) => t.id === id).sort((a, b) => a.round - b.round);
      const before = mine.filter((t) => t.round < round).at(-1)?.path.at(-1);
      const now = mine.find((t) => t.round === round)?.path;
      const at: StationId | undefined = now?.at(-1) ?? before;
      if (at) tokens.push({ id, name: round === out ? `${name} 체포` : name, station: at, team: null });
      if (before && now && !(now.length === 1 && now[0] === before)) routes.push({ id, stations: [before, ...now] });
    }
    const pieces = final.pieces.map((p) => ({ station: p.station, taken: p.round !== null && p.round <= round }));
    return { tokens, routes, pieces };
  }, [view, final, round]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1">
        <Board tokens={tokens} routes={routes} pieces={pieces} still={still} tokenSize={tokenSize} />
      </div>
      <div className="flex shrink-0 items-center gap-2 bg-ink px-3 py-2 text-white">
        <button type="button" className="grid size-11 place-items-center rounded-lg hover:bg-white/15" aria-label={playing ? '멈춤' : '재생'} onClick={() => { if (!playing && round === last) setRound(0); setPlaying(!playing); }}>
          {playing ? <Pause /> : <Play />}
        </button>
        <button type="button" className="grid size-11 place-items-center rounded-lg hover:bg-white/15 disabled:opacity-40" aria-label="이전 라운드" disabled={round === 0} onClick={() => { setPlaying(false); setRound(round - 1); }}>
          <ChevronLeft />
        </button>
        <input
          type="range"
          min={0}
          max={last}
          value={round}
          onChange={(e) => {
            setPlaying(false);
            setRound(Number(e.target.value));
          }}
          aria-label="라운드"
          className="h-11 min-w-0 flex-1 accent-exit"
        />
        <button type="button" className="grid size-11 place-items-center rounded-lg hover:bg-white/15 disabled:opacity-40" aria-label="다음 라운드" disabled={round === last} onClick={() => { setPlaying(false); setRound(round + 1); }}>
          <ChevronRight />
        </button>
        <span className="font-sign w-[92px] text-right text-[18px] text-exit">{round === 0 ? '시작 위치' : `${round}라운드`}</span>
      </div>
    </div>
  );
}

export const OverBanner = ({ view }: { view: PublicView }) => (
  <p className="rounded-xl bg-ink px-5 py-4 text-center text-[1.12em] font-bold text-white">{overText(view, view.over!.reason)}</p>
);
