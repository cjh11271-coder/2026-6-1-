/** 교실 TV에 띄우는 공개 화면. 모두에게 공개된 내용만 나온다. */
import { Check, Maximize, MonitorUp, PauseCircle, WifiOff } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import type { LinkStatus } from '../../net/device.ts';
import { composition, silentFrom, teamName, TEAMS } from '../../shared/rules.ts';
import type { PublicPlayer, PublicView, TeamId } from '../../shared/types.ts';
import { Board } from '../board/Board.tsx';
import { useDevice } from '../lib/device.ts';
import { clueMarks, copTokens, failedArrests, josa, membersOf, phaseTitle } from '../lib/derive.ts';
import { useLasting, useWakeLock } from '../lib/hooks.ts';
import { digits, go, joinUrl, tvLink, type Route } from '../lib/route.ts';
import { BROKEN, BROKEN_MS } from '../play/broken.ts';
import { ActionsLeft, TurnOrder } from '../play/panes.tsx';
import { CenterPage, Spinner, TeamChip, teamBg, Timer } from '../ui/kit.tsx';
import { Qr } from '../ui/Qr.tsx';
import { ArrestSplash, FeedFlash, feedLine, overText, SilenceTape, ThiefSplash } from '../ui/records.tsx';
import { PieceSummary, Replay, ScoreList, VerdictCard } from '../ui/Result.tsx';
import { SiteAddress } from '../ui/SiteAddress.tsx';

/** 1rem 이 화면 크기에 맞춰 커진다 (index.css 의 html.tv). 그림의 글자 크기를 맞추려고 값을 읽는다. */
function useRem(): number {
  const read = () => parseFloat(getComputedStyle(document.documentElement).fontSize);
  const [rem, setRem] = useState(16);
  useEffect(() => {
    document.documentElement.classList.add('tv');
    const update = () => setRem(read());
    update();
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('resize', update);
      document.documentElement.classList.remove('tv');
    };
  }, []);
  return rem;
}

export function TvPage({ route: { room } }: { route: Route }) {
  const rem = useRem();
  if (room.length !== 4) return <CodeForm onCode={(code) => go(tvLink(code), { replace: true })} />;
  return <Tv key={room} code={room} rem={rem} onLeave={() => go(tvLink(), { replace: true })} />;
}

function CodeForm({ onCode }: { onCode: (code: string) => void }) {
  const [text, setText] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (text.length === 4) onCode(text);
  };
  return (
    <CenterPage>
      <form onSubmit={submit} className="board-card space-y-4 p-7">
        <h1 className="font-sign flex items-center gap-2 text-[28px] leading-tight">
          <MonitorUp size={30} aria-hidden /> TV 화면
        </h1>
        <label className="block font-bold">
          방 번호
          <input
            className="field mt-1.5 h-16 text-center text-[32px] tracking-[0.2em]"
            inputMode="numeric"
            autoComplete="off"
            autoFocus
            maxLength={4}
            value={text}
            onChange={(e) => setText(digits(e.target.value))}
          />
        </label>
        <button type="submit" className="btn btn-go h-14 w-full text-[19px]" disabled={text.length !== 4}>
          화면 열기
        </button>
      </form>
    </CenterPage>
  );
}

const EMPTY: Partial<Record<LinkStatus, string>> = {
  noHost: '선생님 화면이 답하지 않습니다. 방 번호가 맞는지, 교사용 화면이 열려 있는지 확인하세요.',
  noRelay: '인터넷에 연결되지 않았습니다. 인터넷이 되면 저절로 이어집니다.',
  closed: '방이 닫혔습니다.',
  outdated: '화면이 예전 것입니다. 새로 고쳐 주세요.',
};

function Tv({ code, rem, onLeave }: { code: string; rem: number; onLeave: () => void }) {
  const { view, status, offset } = useDevice<PublicView>(code, { watch: true });
  const broken = useLasting(status in BROKEN, BROKEN_MS);
  useWakeLock(status === 'ok');

  if (!view) {
    return (
      <CenterPage>
        <div className="board-card p-7 text-center">
          {EMPTY[status] ? (
            <div role="status">
              <h1 className="font-sign text-[28px] leading-tight">{code}번 방</h1>
              <p className="mt-3 text-[17px] leading-relaxed">{EMPTY[status]}</p>
            </div>
          ) : (
            <Spinner label={`${code}번 방에 연결하고 있습니다.`} />
          )}
          <button type="button" className="btn btn-line mt-5 w-full" onClick={onLeave}>
            다른 방 번호 넣기
          </button>
        </div>
      </CenterPage>
    );
  }

  const { phase } = view;
  return (
    <div className="flex h-dvh flex-col overflow-hidden text-[1.15rem]">
      <TvBar view={view} offset={offset} />
      <SilenceTape view={view} className="text-[1.5rem]" />
      {broken && (
        <p role="alert" className="flex shrink-0 items-center justify-center gap-2 bg-alert py-1 font-bold text-white">
          <WifiOff aria-hidden /> {BROKEN[status]}
        </p>
      )}
      <div className="relative min-h-0 flex-1 [&>*]:h-full">
        {phase === 'lobby' && <TvLobby view={view} />}
        {phase === 'draw' && <TvDraw view={view} />}
        {phase === 'vote' && <TvVote view={view} />}
        {phase === 'result' && <TvResult view={view} rem={rem} />}
        {!['lobby', 'draw', 'vote', 'result'].includes(phase) && <TvGame view={view} rem={rem} />}
        {view.paused && (
          <div className="absolute inset-0 z-30 grid place-items-center bg-ink/80 text-center text-white" role="alert">
            <div>
              <PauseCircle className="mx-auto size-[7rem] text-exit" aria-hidden />
              <p className="font-sign mt-4 text-[4.5rem] leading-tight">잠시 멈춤</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function TvBar({ view, offset }: { view: PublicView; offset: number }) {
  const [full, setFull] = useState(Boolean(document.fullscreenElement));
  useEffect(() => {
    const update = () => setFull(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', update);
    return () => document.removeEventListener('fullscreenchange', update);
  }, []);
  return (
    <header className="flex min-h-[4.6rem] shrink-0 items-center gap-[1.25rem] bg-ink px-[1.5rem] text-white">
      {view.round > 0 && (
        <span className="font-sign rounded-[0.4rem] bg-exit px-[0.8rem] pt-[0.45rem] pb-[0.3rem] text-[2.1rem] leading-none text-ink tabular-nums">
          {view.round}
          <span className="text-[1.3rem]"> / {view.settings.rounds} 라운드</span>
        </span>
      )}
      <h1 className="font-sign text-[2.3rem] leading-tight">{phaseTitle(view)}</h1>
      {view.phase === 'cops' && <TurnOrder view={view} big />}
      <span className="ml-auto flex items-center gap-[1rem]">
        {view.phase === 'lobby' || view.phase === 'draw' ? (
          <span className="font-sign text-[1.6rem] text-white/80">부패 경찰</span>
        ) : (
          <Timer view={view} offset={offset} className="pt-[0.35rem] pb-[0.2rem] text-[3.4rem]" />
        )}
        {!full && document.fullscreenEnabled && (
          <button
            type="button"
            className="grid size-[2.8rem] place-items-center rounded-lg text-white/80 hover:bg-white/15"
            aria-label="전체 화면"
            title="전체 화면"
            onClick={() => void document.documentElement.requestFullscreen().catch(() => undefined)}
          >
            <Maximize className="size-[1.6rem]" />
          </button>
        )}
      </span>
    </header>
  );
}

// ───────────────────────── 게임 전 ─────────────────────────

function TvLobby({ view }: { view: PublicView }) {
  const c = composition(view.players.length, view.settings);
  return (
    <main className="grid grid-cols-[minmax(0,31rem)_minmax(0,1fr)]">
      <section className="flex flex-col items-center justify-center gap-[1.2rem] bg-exit px-[2rem] text-center">
        <Qr text={joinUrl(view.code)} className="w-[17rem] rounded-[0.8rem]" />
        <p>
          <span className="block text-[1.2rem] text-balance">또는 이 주소에서 ‘학생용’을 누르고 방 번호를 적으세요</span>
          <span className="mt-[0.2rem] block text-[1.6rem] leading-tight font-extrabold">
            <SiteAddress />
          </span>
        </p>
        <p>
          <span className="block text-[1.4rem] font-bold">방 번호</span>
          <span className="font-sign block text-[7.4rem] leading-[0.95] tracking-wide tabular-nums">{view.code}</span>
        </p>
      </section>
      <section className="flex min-h-0 flex-col p-[2rem]">
        <h2 className="font-sign text-[2.6rem] leading-tight">들어온 학생 {view.players.length}명</h2>
        <p className="mt-[0.4rem] text-[1.5rem]">
          {view.players.length === 0
            ? '카메라로 QR 코드를 찍고 자기 이름을 적으세요.'
            : `도둑 ${view.settings.thieves}명, 부패 경찰 ${view.settings.corrupt}명${c.error ? '' : `, 일반 경찰 ${c.police}명`}`}
        </p>
        <ul className="mt-[1.4rem] flex min-h-0 flex-wrap content-start gap-[0.7rem]">
          {view.players.map((p) => (
            <li key={p.id} className="pop-in rounded-[0.5rem] bg-white px-[1rem] py-[0.55rem] text-[1.8rem] leading-tight font-bold shadow-sign">
              {p.name}
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}

function TvDraw({ view }: { view: PublicView }) {
  const seen = view.players.filter((p) => p.done).length;
  return (
    <main className="flex flex-col items-center justify-center gap-[1.6rem] px-[3rem] text-center">
      <h2 className="font-sign text-[4rem] leading-tight">내 기기에서 신분을 확인하세요</h2>
      <p className="text-[1.7rem]">다른 사람이 보지 못하게 가리고 카드를 꾹 누르세요. 신분은 아무에게도 말하지 마세요.</p>
      <ul className="flex max-w-[66rem] flex-wrap justify-center gap-[0.7rem]">
        {view.players.map((p) => (
          <li
            key={p.id}
            className={`flex items-center gap-[0.5rem] rounded-[0.5rem] px-[1rem] py-[0.55rem] text-[1.7rem] leading-tight font-bold ${
              p.done ? 'bg-ink text-white' : 'bg-white text-ink shadow-sign'
            }`}
          >
            {p.done && <Check className="size-[1.4rem] text-exit" strokeWidth={4} aria-hidden />} {p.name}
          </li>
        ))}
      </ul>
      <p className="font-sign text-[2.2rem]">
        {view.players.length}명 중 {seen}명 확인
      </p>
    </main>
  );
}

// ───────────────────────── 게임 중 ─────────────────────────

function TvGame({ view, rem }: { view: PublicView; rem: number }) {
  const tokens = useMemo(() => copTokens(view.players), [view.players]);
  const clues = useMemo(() => clueMarks([], view.feed), [view.feed]);
  const failed = useMemo(() => failedArrests(view), [view]);
  const thieves = view.players.filter((p) => p.isThief);

  return (
    <main className="grid grid-cols-[minmax(0,1fr)_21rem]">
      <div className="relative min-h-0">
        <Board tokens={tokens} clues={clues} failed={failed} still tokenSize={Math.round(rem * 0.78)} />
        <FeedFlash view={view} big />
      </div>
      <aside className="flex min-h-0 flex-col gap-[0.9rem] overflow-hidden p-[1rem]">
        <section className="shrink-0 rounded-[0.7rem] bg-ink px-[1rem] py-[0.8rem] text-white">
          <h2 className="text-[1.05rem] font-bold text-white/80">도둑</h2>
          <ul className="mt-[0.15rem] space-y-[0.1rem]">
            {thieves.map((p) => (
              <li key={p.id} className="font-sign flex items-baseline justify-between text-[1.65rem] leading-snug">
                <span className={p.arrested ? 'text-white/55 line-through' : 'text-exit'}>{p.name}</span>
                {p.arrested && <span className="text-[1.2rem]">체포</span>}
              </li>
            ))}
          </ul>
        </section>
        <section className="shrink-0">
          <PhaseNote view={view} />
        </section>
        <RecentFeed view={view} />
      </aside>
      <ArrestSplash view={view} big />
      <ThiefSplash view={view} big />
    </main>
  );
}

const teamsOf = (view: PublicView) => view.turnOrder.filter((t) => membersOf(view, t).length);

function PhaseNote({ view }: { view: PublicView }) {
  const lead = (text: ReactNode) => <p className="text-[1.25rem] leading-snug font-bold">{text}</p>;
  switch (view.phase) {
    case 'placeCops':
      return (
        <div className="space-y-[0.7rem]">
          {lead('경찰은 시작할 역을 고르세요.')}
          <TeamCounts teams={teamsOf(view)} note={(t) => {
            const members = membersOf(view, t);
            const done = members.filter((p) => p.done).length;
            return done === members.length ? <Check className="size-[1.5rem] text-ok" strokeWidth={4} aria-label="끝" /> : `${done} / ${members.length}`;
          }} />
        </div>
      );
    case 'placeThieves':
      return lead('경찰의 위치가 공개됐습니다. 이제 도둑이 시작할 역을 고릅니다.');
    case 'thieves':
      return lead('도둑이 움직이고 있습니다. 한 번에 최대 2칸까지 갑니다.');
    case 'cops':
      return view.activeTeams.length === 1 ? (
        <TeamMembers view={view} team={view.activeTeams[0]} />
      ) : (
        <div className="space-y-[0.7rem]">
          {lead('모든 경찰 팀이 함께 행동합니다.')}
          <TeamCounts teams={view.activeTeams} note={(t) => {
            const left = membersOf(view, t).reduce((sum, p) => sum + p.actionsLeft, 0);
            return left ? `남은 행동 ${left}` : <Check className="size-[1.5rem] text-ok" strokeWidth={4} aria-label="끝" />;
          }} />
        </div>
      );
    case 'roundEnd': {
      const report = view.lastReport?.round === view.round ? view.lastReport : null;
      return (
        <div className="space-y-[0.7rem]">
          {report && (
            <p className="rounded-[0.7rem] bg-exit px-[1rem] py-[0.8rem] text-center">
              <span className="block text-[1.2rem] font-bold">도둑이 모은 피스</span>
              <span className="font-sign block text-[4.2rem] leading-none">{report.total}개</span>
              <span className="mt-[0.2rem] block text-[1.05rem] font-medium">{view.settings.target}개가 되면 끝납니다</span>
            </p>
          )}
          {lead(
            view.silent
              ? '우리 팀끼리만 이야기할 수 있습니다.'
              : view.round + 1 === silentFrom(view.settings)
                ? '다른 팀과 이야기할 수 있는 마지막 시간입니다.'
                : '다른 팀의 자리가 아닌 곳에서 누구와도 자유롭게 이야기할 수 있습니다.',
          )}
        </div>
      );
    }
    default:
      return null;
  }
}

function TeamCounts({ teams, note }: { teams: readonly TeamId[]; note: (t: TeamId) => ReactNode }) {
  return (
    <ul className="space-y-[0.35rem]">
      {teams.map((t) => (
        <li key={t} className="flex min-h-[2.4rem] items-center justify-between rounded-[0.5rem] bg-white pr-[0.8rem] pl-[0.5rem] text-[1.2rem] font-bold tabular-nums">
          <TeamChip team={t} /> {note(t)}
        </li>
      ))}
    </ul>
  );
}

function TeamMembers({ view, team }: { view: PublicView; team: TeamId }) {
  const row = (p: PublicPlayer) => (
    <li key={p.id} className="flex items-center gap-[0.6rem] bg-white px-[0.9rem] py-[0.4rem] text-[1.2rem]">
      <b>{p.name}</b>
      <span className="min-w-0 truncate text-soft">{p.pos}</span>
      <span className="ml-auto shrink-0">
        <ActionsLeft left={p.actionsLeft} total={view.settings.actionsPerCop} />
      </span>
    </li>
  );
  return (
    <div className="overflow-hidden rounded-[0.7rem]">
      <p className={`font-sign px-[0.9rem] pt-[0.5rem] pb-[0.35rem] text-[1.5rem] leading-tight text-white ${teamBg(team)}`}>
        {josa(teamName(team), '이', '가')} 행동합니다
      </p>
      <ul className="divide-y divide-edge">{membersOf(view, team).map(row)}</ul>
    </div>
  );
}

function RecentFeed({ view }: { view: PublicView }) {
  const items = view.feed.filter((f) => f.kind !== 'round' && f.kind !== 'thieves').slice(-14).reverse();
  if (!items.length) return null;
  return (
    <ul className="min-h-0 flex-1 space-y-[0.35rem] overflow-hidden [mask-image:linear-gradient(#000_82%,transparent)]">
      {items.map((f) => {
        const line = feedLine(view, f)!;
        return (
          <li
            key={f.id}
            className={`flex items-start gap-[0.6rem] rounded-[0.5rem] px-[0.8rem] py-[0.5rem] text-[1.08rem] leading-snug ${
              line.loud ? 'bg-white shadow-[inset_0.3rem_0_0_var(--color-exit)]' : 'bg-white/60'
            }`}
          >
            <span className="mt-[0.1rem] shrink-0 [&>svg]:size-[1.25rem]" aria-hidden>
              {line.icon}
            </span>
            <span className="min-w-0">{line.text}</span>
            <span className="ml-auto shrink-0 text-[0.95rem] text-soft">{f.round}R</span>
          </li>
        );
      })}
    </ul>
  );
}

// ───────────────────────── 게임 후 ─────────────────────────

function TvVote({ view }: { view: PublicView }) {
  return (
    <main className="flex flex-col items-center justify-center gap-[1.8rem] px-[3rem] text-center">
      <p className="rounded-[0.7rem] bg-ink px-[1.8rem] py-[0.9rem] text-[1.9rem] font-bold text-white">{overText(view, view.over!.reason)}</p>
      <div>
        <h2 className="font-sign text-[3.8rem] leading-tight">우리 팀의 부패 경찰은 누구일까요?</h2>
        <p className="mt-[0.5rem] text-[1.7rem]">경찰은 자기 기기에서 투표하세요. 부패 경찰이 없는 팀도 있습니다.</p>
      </div>
      <ul className="grid w-full max-w-[68rem] auto-cols-fr grid-flow-col gap-[1.2rem]">
        {view.votes.map((v) => (
          <li key={v.team} className="overflow-hidden rounded-[0.8rem] bg-white shadow-sign">
            <p className={`font-sign pt-[0.6rem] pb-[0.45rem] text-[1.9rem] leading-tight text-white ${teamBg(v.team)}`}>{teamName(v.team)}</p>
            <div className="px-[1rem] py-[1.2rem]">
              <p className="font-sign text-[3.2rem] leading-none tabular-nums">{v.counted ? '투표 끝' : `${v.voted} / ${v.total}`}</p>
              <p className="mt-[0.6rem] text-[1.25rem]">{v.counted ? '결과를 기다리세요' : v.runoff ? '표가 같아 다시 투표합니다' : '명이 투표했습니다'}</p>
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}

function TvResult({ view, rem }: { view: PublicView; rem: number }) {
  const { verdicts, final } = view.result!;
  if (final) return <TvFinal view={view} rem={rem} />;
  const now = verdicts[verdicts.length - 1];
  return (
    <main className="flex flex-col items-center justify-center gap-[2rem] px-[3rem]">
      <ul className="flex flex-wrap justify-center gap-[0.8rem]">
        {TEAMS.slice(0, view.settings.teams).map(({ id: team }) => {
          const v = verdicts.find((x) => x.team === team);
          return (
            <li key={team} className={`flex items-center gap-[0.8rem] rounded-[0.6rem] bg-white px-[1rem] py-[0.55rem] text-[1.5rem] font-bold ${team === now?.team ? 'ring-[0.25rem] ring-ink' : ''}`}>
              <TeamChip team={team} />
              {v ? <span className={v.correct ? 'text-ok' : 'text-alert'}>{v.correct ? (v.corrupt ? '검거 성공' : '정답') : '검거 실패'}</span> : <span className="text-soft">발표 전</span>}
            </li>
          );
        })}
      </ul>
      {now ? (
        <div key={now.team} className="w-full max-w-[52rem]">
          <VerdictCard view={view} verdict={now} big />
        </div>
      ) : (
        <div className="text-center">
          <h2 className="font-sign text-[4.4rem] leading-tight">투표가 모두 끝났습니다</h2>
          <p className="mt-[0.6rem] text-[1.8rem]">이제 팀마다 숨어 있던 부패 경찰을 공개합니다.</p>
        </div>
      )}
    </main>
  );
}

const SCORE_MS = 25_000;

/** 정산표와 도둑의 이동 경로를 번갈아 보여 준다. 직접 누르면 그 화면에 머문다. */
function TvFinal({ view, rem }: { view: PublicView; rem: number }) {
  const final = view.result!.final!;
  const [page, setPage] = useState<'score' | 'map'>('score');
  const [auto, setAuto] = useState(true);
  useEffect(() => {
    if (!auto) return;
    const rounds = view.over?.round ?? 0;
    const t = setTimeout(() => setPage(page === 'score' ? 'map' : 'score'), page === 'score' ? SCORE_MS : rounds * 1700 + 5000);
    return () => clearTimeout(t);
  }, [page, auto, view.over?.round]);

  const tab = (key: typeof page, label: string) => (
    <button
      type="button"
      aria-pressed={page === key}
      onClick={() => {
        setPage(key);
        setAuto(false);
      }}
      className={`rounded-[0.5rem] px-[1.1rem] py-[0.45rem] text-[1.35rem] font-bold ${page === key ? 'bg-ink text-white' : 'text-soft hover:text-ink'}`}
    >
      {label}
    </button>
  );

  return (
    <main className="flex flex-col gap-[0.8rem] p-[1.1rem]">
      <div className="flex shrink-0 items-center gap-[1rem]">
        <div className="flex shrink-0 rounded-[0.6rem] bg-white p-[0.25rem]">
          {tab('score', '피스 정산')}
          {tab('map', '도둑의 이동 경로')}
        </div>
        <p className="text-[1.35rem] font-bold">{overText(view, view.over!.reason)}</p>
        <div className="ml-auto w-[34rem] text-[1rem]">
          <PieceSummary view={view} final={final} />
        </div>
      </div>
      {page === 'score' ? (
        <ScoreList
          view={view}
          final={final}
          notes={false}
          className="min-h-0 flex-1 columns-3 gap-[1rem] overflow-hidden rounded-[0.8rem] text-[1.35rem] [&>li]:mb-[0.5rem] [&>li]:rounded-[0.5rem] [&>li]:border-0 [&>li]:bg-white [&>li]:py-[0.55rem]"
        />
      ) : (
        <div className="min-h-0 flex-1 overflow-hidden rounded-[0.8rem] shadow-sign">
          <Replay view={view} final={final} auto still tokenSize={Math.round(rem * 0.95)} />
        </div>
      )}
    </main>
  );
}
