import { Ban, Footprints, Megaphone, MicOff, Puzzle, Siren, UserX } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { StationId } from '../../shared/board.ts';
import { silentFrom, teamName } from '../../shared/rules.ts';
import type { FeedItem, OverReason, PublicView, TeamReport } from '../../shared/types.ts';
import { josa, nameOf } from '../lib/derive.ts';
import { TeamChip } from './kit.tsx';

/** 게임이 끝난 까닭 */
export function overText(view: Pick<PublicView, 'settings'>, reason: OverReason): string {
  switch (reason) {
    case 'target':
      return `도둑이 피스 ${view.settings.target}개를 모두 모았습니다.`;
    case 'allArrested':
      return '경찰이 도둑을 모두 체포했습니다.';
    case 'rounds':
      return `${view.settings.rounds}라운드가 모두 끝났습니다.`;
    case 'teacher':
      return '선생님이 게임을 마쳤습니다.';
  }
}

/** 전체 소식 한 줄의 글과 그림 */
export function feedLine(view: PublicView, f: FeedItem): { icon: ReactNode; text: ReactNode; loud?: boolean } | null {
  switch (f.kind) {
    case 'thieves':
      return { icon: <UserX />, text: <>도둑의 정체가 공개됐습니다: <b>{f.names.join(', ')}</b></>, loud: true };
    case 'round':
      return null;
    case 'silence':
      return { icon: <MicOff />, text: <>이제부터 다른 팀과 이야기할 수 없습니다.</>, loud: true };
    case 'arrest':
      return {
        icon: <Siren />,
        text: (
          <>
            <b>체포 성공!</b> {teamName(f.team)} {josa(f.by, '이', '가')} <b>{f.station}</b>에서 도둑{' '}
            <b>{josa(f.caught.join(', '), '을', '를')}</b> 잡았습니다.
          </>
        ),
        loud: true,
      };
    case 'arrestFailed':
      return {
        icon: <Ban />,
        text: (
          <>
            체포 실패. {teamName(f.team)} {f.by}, <b>{f.station}</b>
          </>
        ),
      };
    case 'shared':
      return {
        icon: <Megaphone />,
        text: (
          <>
            단서 공지. {josa(teamName(f.team), '이', '가')} <b>{f.station}</b>에서 단서를 찾았습니다.
          </>
        ),
        loud: true,
      };
    case 'report':
      return {
        icon: <Puzzle />,
        text: (
          <>
            {f.round}라운드까지 도둑이 모은 피스: <b>{f.total}개</b>
          </>
        ),
        loud: true,
      };
    case 'over':
      return { icon: <Siren />, text: <b>{overText(view, f.reason)}</b>, loud: true };
  }
}

function RoundGroup({ round, children }: { round: number; children: ReactNode }) {
  return (
    <section>
      <h3 className="sticky top-0 z-[1] bg-tile py-1.5 text-[15px] font-bold text-soft">
        {round === 0 ? '준비' : `${round}라운드`}
      </h3>
      <ul className="space-y-1.5">{children}</ul>
    </section>
  );
}

function byRound<T extends { round: number }>(items: readonly T[]): [number, T[]][] {
  const map = new Map<number, T[]>();
  for (const x of items) map.set(x.round, [...(map.get(x.round) ?? []), x]);
  return [...map].sort((a, b) => b[0] - a[0]).map(([r, list]) => [r, list.reverse()]);
}

/** 모두에게 공개된 소식. 새것이 위로 온다 */
export function FeedList({ view, onStation }: { view: PublicView; onStation?: (id: StationId) => void }) {
  const groups = useMemo(() => byRound(view.feed.filter((f) => f.kind !== 'round')), [view.feed]);
  if (!groups.length) return <Empty>아직 소식이 없습니다.</Empty>;
  return (
    <div className="space-y-3">
      {groups.map(([round, items]) => (
        <RoundGroup key={round} round={round}>
          {items.map((f) => {
            const line = feedLine(view, f)!;
            const at = 'station' in f ? f.station : null;
            const body = (
              <>
                <span className="mt-0.5 shrink-0 [&>svg]:size-5" aria-hidden>
                  {line.icon}
                </span>
                <span className="min-w-0">{line.text}</span>
              </>
            );
            const look = `flex w-full items-start gap-2.5 rounded-lg px-3 py-2 text-left text-[15.5px] leading-snug ${
              line.loud ? 'bg-white shadow-[inset_4px_0_0_var(--color-exit)]' : 'bg-white/60 text-soft'
            }`;
            return (
              <li key={f.id}>
                {at && onStation ? (
                  <button type="button" className={look} onClick={() => onStation(at)}>
                    {body}
                  </button>
                ) : (
                  <div className={look}>{body}</div>
                )}
              </li>
            );
          })}
        </RoundGroup>
      ))}
    </div>
  );
}

const Empty = ({ children }: { children: ReactNode }) => (
  <p className="rounded-lg bg-white/60 px-4 py-6 text-center text-soft">{children}</p>
);

export function ClaimTag({ report }: { report: TeamReport }) {
  if (report.waiting) return <span className="text-soft">조사 중</span>;
  if (report.claim === null) return <span className="text-soft">결과를 알리지 않음</span>;
  return report.claim ? (
    <span className="inline-flex items-center gap-1 rounded-md bg-exit px-1.5 font-bold">
      <Footprints size={16} aria-hidden /> 단서 있음
    </span>
  ) : (
    <span className="rounded-md bg-edge/70 px-1.5 font-bold text-soft">단서 없음</span>
  );
}

/** 우리 팀이 서로에게 알린 조사 결과 */
export function TeamRecords({
  view,
  reports,
  onStation,
}: {
  view: PublicView;
  reports: readonly TeamReport[];
  onStation?: (id: StationId) => void;
}) {
  const groups = useMemo(() => byRound(reports), [reports]);
  return (
    <div className="space-y-3">
      <p className="text-[15px] text-soft">팀원이 말한 결과입니다. 사실이 아닐 수도 있습니다.</p>
      {!groups.length && <Empty>아직 조사한 기록이 없습니다.</Empty>}
      {groups.map(([round, items]) => (
        <RoundGroup key={round} round={round}>
          {items.map((x) => (
            <li key={x.id}>
              <button
                type="button"
                onClick={() => onStation?.(x.station)}
                className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-white px-3 py-2 text-left text-[15.5px]"
              >
                <b>{x.station}</b>
                <ClaimTag report={x} />
                {x.shared && (
                  <span className="inline-flex items-center gap-1 text-[14px] font-bold text-navy">
                    <Megaphone size={15} aria-hidden /> 공지함
                  </span>
                )}
                <span className="ml-auto text-soft">{nameOf(view, x.by)}</span>
              </button>
            </li>
          ))}
        </RoundGroup>
      ))}
    </div>
  );
}

/** 화면 전체로 따로 알리거나 알릴 필요가 없는 소식 */
const NOT_FLASHED: FeedItem['kind'][] = ['round', 'arrest', 'thieves'];

/** 새 소식이 오면 노선도 위에 잠깐 한 줄로 띄운다. TV(big)에서는 중요한 것만 띄운다. */
export function FeedFlash({ view, big = false }: { view: PublicView; big?: boolean }) {
  const last = view.feed.length ? view.feed[view.feed.length - 1].id : 0;
  const seen = useRef(last);
  const [item, setItem] = useState<FeedItem | null>(null);

  useEffect(() => {
    // 새 게임이 시작되면 처음부터 다시 센다
    if (last < seen.current) seen.current = last;
    const fresh = view.feed.filter((f) => f.id > seen.current && !NOT_FLASHED.includes(f.kind));
    seen.current = last;
    const loud = fresh.filter((f) => feedLine(view, f)!.loud);
    const next = loud[loud.length - 1] ?? (big ? undefined : fresh[fresh.length - 1]);
    // 중요한 소식이 떠 있는 동안에는 덜 중요한 소식이 덮지 않는다
    if (next) setItem((now) => (now && feedLine(view, now)!.loud && !loud.length ? now : next));
    // view.feed 는 새 소식이 있을 때만 의미 있게 바뀐다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [last]);

  useEffect(() => {
    if (!item) return;
    const t = setTimeout(() => setItem(null), big ? 8000 : 4500);
    return () => clearTimeout(t);
  }, [item, big]);

  const line = item && feedLine(view, item);
  return (
    <div className="pointer-events-none absolute inset-x-3 top-3 z-[2] flex justify-center" role="status" aria-live="polite">
      {line && (
        <p
          key={item.id}
          className={`pop-in flex items-center gap-[0.6em] rounded-lg px-[1em] py-[0.6em] leading-snug shadow-sign [&_svg]:size-[1.3em] ${
            line.loud ? 'bg-exit text-ink' : 'bg-ink text-white'
          } ${big ? 'text-[1.7rem]' : 'text-[15px]'}`}
        >
          <span aria-hidden>{line.icon}</span>
          <span>{line.text}</span>
        </p>
      )}
    </div>
  );
}

/** 추첨이 끝나고 도둑이 공개되는 순간. 말 배치가 시작될 때 한 번 화면 전체로 보여 준다. */
export function ThiefSplash({ view, big = false }: { view: PublicView; big?: boolean }) {
  const [show, setShow] = useState(view.phase === 'placeCops');
  useEffect(() => {
    if (!show) return;
    const t = setTimeout(() => setShow(false), big ? 9000 : 6000);
    return () => clearTimeout(t);
  }, [show, big]);

  const thieves = view.players.filter((p) => p.isThief);
  if (!show || !thieves.length) return null;
  return (
    <button
      type="button"
      onClick={() => setShow(false)}
      className={`fixed inset-0 z-40 flex flex-col bg-ink text-center text-white ${big ? 'text-[1.9rem]' : 'text-[17px]'}`}
    >
      <span className="tape-edge block h-[1.2em] w-full" aria-hidden />
      <span className="flex min-h-0 w-full flex-1 flex-col items-center justify-center gap-[1.4em] p-6">
        <span className="font-sign text-[1.7em] leading-tight">도둑이 공개됐습니다</span>
        <span className="flex flex-wrap justify-center gap-[0.8em]">
          {thieves.map((p, i) => (
            <span
              key={p.id}
              className="stamp font-sign rounded-[0.2em] bg-exit px-[0.5em] pt-[0.25em] pb-[0.15em] text-[2.6em] leading-tight text-ink"
              style={{ animationDelay: `${0.4 + i * 0.5}s` }}
            >
              {p.name}
            </span>
          ))}
        </span>
        <span className="leading-relaxed">
          경찰 안에는 도둑과 한편인 부패 경찰 {view.settings.corrupt}명이 숨어 있습니다.
        </span>
      </span>
      <span className="tape-edge block h-[1.2em] w-full" aria-hidden />
    </button>
  );
}

/** 도둑이 체포되면 화면 전체로 알린다 */
export function ArrestSplash({ view, big = false }: { view: PublicView; big?: boolean }) {
  const arrests = view.feed.filter((f) => f.kind === 'arrest');
  const last = arrests[arrests.length - 1];
  const seen = useRef(last?.id ?? 0);
  const [show, setShow] = useState<Extract<FeedItem, { kind: 'arrest' }> | null>(null);

  useEffect(() => {
    if (!last || last.id <= seen.current) {
      if (!last) seen.current = 0;
      return;
    }
    seen.current = last.id;
    setShow(last);
    const t = setTimeout(() => setShow(null), big ? 8000 : 5000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [last?.id]);

  if (!show) return null;
  return (
    <button
      type="button"
      onClick={() => setShow(null)}
      className="fixed inset-0 z-40 grid place-items-center bg-ink/80 p-6 text-center"
      aria-live="assertive"
    >
      <span className="block max-w-3xl rounded-xl bg-white px-8 py-9 shadow-sign">
        <span
          className={`stamp font-sign inline-block rounded-lg border-[6px] border-alert px-6 pt-2 pb-1 leading-tight text-alert ${
            big ? 'text-[6.5rem]' : 'text-[60px]'
          }`}
        >
          체포
        </span>
        <span className={`mt-6 block leading-snug font-bold ${big ? 'text-[2.6rem]' : 'text-[22px]'}`}>
          도둑 {show.caught.join(', ')}
        </span>
        <span className={`mt-3 flex flex-wrap items-center justify-center gap-2 ${big ? 'text-[1.75rem]' : 'text-[17px]'}`}>
          <TeamChip team={show.team} /> {josa(show.by, '이', '가')} {show.station}에서 잡았습니다.
        </span>
      </span>
    </button>
  );
}

/** 다른 팀과 이야기할 수 없는 때를 알리는 띠 */
export function SilenceTape({ view, className = '' }: { view: PublicView; className?: string }) {
  if (!view.silent) return null;
  return (
    <div className={`tape flex shrink-0 items-center justify-center gap-[0.6em] px-4 py-[0.4em] ${className}`} role="status">
      <MicOff className="size-[1.25em]" aria-hidden />
      {silentFrom(view.settings)}라운드부터는 다른 팀과 이야기할 수 없습니다
    </div>
  );
}
