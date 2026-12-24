/** 게임 화면 오른쪽(휴대폰에서는 아래쪽)의 '할 일' 칸 */
import { Check, Dices, Eye, Footprints, Megaphone, Puzzle, RotateCcw, Search, Undo2 } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { neighborsOf, STATION_IDS, type StationId } from '../../shared/board.ts';
import { silentFrom, teamName } from '../../shared/rules.ts';
import type { PlayerAction, PlayerView, PublicPlayer, PublicView } from '../../shared/types.ts';
import { josa, nameOf } from '../lib/derive.ts';
import { useBusy, usePress } from '../lib/hooks.ts';
import { Confirm, TeamChip } from '../ui/kit.tsx';
import { overText } from '../ui/records.tsx';
import { StationOptions, StationSearch } from '../ui/StationOptions.tsx';

type Send = (a: PlayerAction) => Promise<boolean>;

export function Heading({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <div>
      <h2 className="font-sign text-[24px] leading-tight">{children}</h2>
      {sub && <p className="mt-1.5 text-[16px] leading-relaxed">{sub}</p>}
    </div>
  );
}

/** 화면이 작아 내용이 다 안 보일 때도 늘 아래쪽에 붙어 보이는 단추 칸 */
const Pinned = ({ children }: { children: ReactNode }) => (
  <div className="sticky -bottom-4 z-[1] -mx-4 bg-tile px-4 py-2 before:absolute before:inset-x-0 before:-top-3 before:h-3 before:bg-linear-to-t before:from-tile before:to-transparent">
    {children}
  </div>
);

/** 수갑 그림 (아이콘 모음에 없어 직접 그림) */
export function Cuffs({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" aria-hidden>
      <circle cx="7" cy="15.5" r="4.6" />
      <circle cx="17" cy="15.5" r="4.6" />
      <path d="M7 10.500V8M17 10.500V8M7 8q5-5 10 0" />
    </svg>
  );
}

/** 누가 다 했고 누가 아직인지 */
function PeopleDone({ people, meId, note }: { people: { id: string; name: string; done: boolean }[]; meId: string; note?: (id: string) => ReactNode }) {
  return (
    <ul className="grid grid-cols-2 gap-1.5">
      {people.map((p) => (
        <li key={p.id} className="flex min-h-10 items-center gap-2 rounded-lg bg-white px-2.5 text-[15.5px]">
          <span className={`grid size-5 shrink-0 place-items-center rounded-full ${p.done ? 'bg-ok text-white' : 'border-2 border-edge'}`}>
            {p.done && <Check size={14} strokeWidth={4} aria-hidden />}
          </span>
          <span className="min-w-0 font-bold">
            {p.name}
            {p.id === meId && <span className="font-medium text-soft"> (나)</span>}
          </span>
          <span className="ml-auto shrink-0 text-[14px] text-soft">{note ? note(p.id) : p.done ? '' : '아직'}</span>
        </li>
      ))}
    </ul>
  );
}

// ───────────────────────── 말 배치 ─────────────────────────

export function PlacePane({
  view,
  picked,
  onPick,
  send,
}: {
  view: PlayerView;
  picked: StationId | null;
  onPick: (id: StationId) => void;
  send: Send;
}) {
  const { me } = view;
  const [busy, wait] = useBusy();
  const thief = me.role === 'thief';
  const mates = thief
    ? view.thief!.thieves.map((t) => ({ id: t.id, name: nameOf(view, t.id), done: t.done, pos: t.pos }))
    : view.team!.placing.map((t) => ({ id: t.id, name: nameOf(view, t.id), done: t.done, pos: t.pos }));

  const random = () => {
    const closed = new Set(view.thief?.pieces.map((p) => p.station));
    const open = STATION_IDS.filter((s) => !closed.has(s));
    onPick(open[Math.floor(Math.random() * open.length)]);
  };

  return (
    <div className="space-y-4">
      <Heading
        sub={
          me.done
            ? '모두 확정하거나 시간이 끝나면 다음 단계로 넘어갑니다.'
            : thief
              ? '노선도에서 역을 누르세요. 피스가 있는 역에는 놓을 수 없습니다.'
              : '노선도에서 역을 누르세요. 팀원과 겹쳐도 되지만, 흩어지면 더 넓게 찾을 수 있습니다.'
        }
      >
        {me.done ? `${picked}에서 시작합니다` : '시작할 역을 고르세요'}
      </Heading>

      {me.done ? (
        <button type="button" className="btn btn-line w-full" disabled={busy} onClick={() => void wait(send({ type: 'unconfirmPlace' }))}>
          <RotateCcw size={19} aria-hidden /> 다시 고르기
        </button>
      ) : (
        <>
          <StationSearch onPick={onPick} />
          <Pinned>
            <div className="flex gap-2">
              <button type="button" className="btn btn-line" disabled={busy} onClick={random}>
                <Dices size={20} aria-hidden /> 무작위
              </button>
              <button
                type="button"
                className="btn btn-go flex-1"
                disabled={!picked || busy}
                onClick={() => void wait(send({ type: 'confirmPlace' }))}
              >
                {picked ? `${josa(picked, '으로', '로')} 확정` : '역을 먼저 고르세요'}
              </button>
            </div>
          </Pinned>
        </>
      )}

      <div>
        <h3 className="mb-1.5 font-bold">{thief ? '도둑들' : teamName(me.team!)}</h3>
        <PeopleDone people={mates} meId={me.id} note={(id) => mates.find((m) => m.id === id)?.pos ?? '고르는 중'} />
      </div>
    </div>
  );
}

// ───────────────────────── 도둑 이동 ─────────────────────────

export function Haul({ view }: { view: PlayerView }) {
  const { total, thieves } = view.thief!;
  const { target } = view.settings;
  return (
    <div className="rounded-xl bg-ink px-4 py-3 text-white">
      <div className="flex items-baseline justify-between">
        <span className="font-bold">모은 피스</span>
        <span className="font-sign text-[26px] leading-none text-exit tabular-nums">
          {total} / {target}
        </span>
      </div>
      <div className="mt-2 flex gap-1" aria-hidden>
        {Array.from({ length: target }, (_, i) => (
          <span key={i} className={`h-2.5 flex-1 rounded-sm ${i < total ? 'bg-exit' : 'bg-white/25'}`} />
        ))}
      </div>
      <ul className="mt-2.5 space-y-1 text-[15px]">
        {thieves.map((t) => {
          const out = view.players.find((p) => p.id === t.id)?.arrested;
          return (
            <li key={t.id} className={`flex items-center gap-2 ${out ? 'text-white/55 line-through' : ''}`}>
              <b>{nameOf(view, t.id)}</b>
              <span>{out ? '체포됨' : t.pos}</span>
              <span className="ml-auto tabular-nums">{t.pieces}개</span>
              {view.phase === 'thieves' && !out && <span className="w-12 text-right text-white/75">{t.done ? '이동함' : '고민 중'}</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function MovePane({
  view,
  path,
  onStep,
  onUndo,
  send,
}: {
  view: PlayerView;
  path: readonly StationId[];
  onStep: (id: StationId) => void;
  onUndo: () => void;
  send: Send;
}) {
  const { me } = view;
  const thief = view.thief!;
  const here = me.pos!;
  const tip = path[path.length - 1] ?? here;
  const loot = new Set(thief.pieces.filter((p) => !p.taken).map((p) => p.station));
  const gain = new Set(path.filter((s) => loot.has(s))).size;
  const [busy, wait] = useBusy();

  if (me.done) {
    return (
      <div className="space-y-4">
        <Heading sub="다른 도둑이 모두 움직이면 경찰이 행동합니다.">{here}에 있습니다</Heading>
        <Haul view={view} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Heading sub="최대 2칸까지 움직입니다. 피스가 있는 역을 지나거나 그 역에 멈추면 피스를 얻습니다.">어디로 움직일까요?</Heading>

      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-white px-3 py-2.5 font-bold" aria-live="polite">
        <span>{here}</span>
        {path.map((s, i) => (
          <span key={i} className="flex items-center gap-1.5">
            <span aria-hidden>→</span> {s}
            {loot.has(s) && <PieceTag />}
          </span>
        ))}
        {path.length > 0 && (
          <button type="button" onClick={onUndo} className="ml-auto inline-flex min-h-9 items-center gap-1 rounded-md px-2 text-[15px] text-soft hover:bg-tile">
            <Undo2 size={17} aria-hidden /> 한 칸 취소
          </button>
        )}
      </div>

      {path.length < 2 && (
        <StationOptions
          from={tip}
          options={neighborsOf(tip)}
          selected={null}
          onPick={onStep}
          note={(id) => (loot.has(id) && !path.includes(id) ? <PieceTag /> : null)}
        />
      )}

      <Pinned>
        <button
          type="button"
          className="btn btn-go h-14 w-full text-[19px]"
          disabled={busy}
          onClick={() => void wait(send({ type: 'move', path: [...path] }))}
        >
          {path.length === 0
            ? `움직이지 않고 ${here}에 있기`
            : `${josa(tip, '으로', '로')} 이동${gain ? ` (피스 +${gain})` : ''}`}
        </button>
      </Pinned>
      <Haul view={view} />
    </div>
  );
}

const PieceTag = () => (
  <span className="inline-grid size-6 shrink-0 place-items-center rounded-md bg-ink text-exit" title="피스가 있는 역">
    <Puzzle size={15} aria-label="피스 있음" />
  </span>
);

// ───────────────────────── 경찰 행동 ─────────────────────────

export function ActionsLeft({ left, total }: { left: number; total: number }) {
  return (
    <span className="inline-flex items-center gap-1" aria-label={`남은 행동 ${left}번`}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={`size-3 rounded-full ${i < left ? 'bg-exit ring-2 ring-ink' : 'bg-edge'}`} />
      ))}
    </span>
  );
}

export function CopPane({
  view,
  target,
  onPick,
  send,
}: {
  view: PlayerView;
  target: StationId;
  onPick: (id: StationId) => void;
  send: Send;
}) {
  const { me } = view;
  const [busy, wait] = useBusy();
  const [ending, setEnding] = useState(false);
  const moving = target !== me.pos;
  const act = (action: 'investigate' | 'arrest') => wait(send({ type: 'act', action, station: target }));

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <Heading>무엇을 할까요?</Heading>
        <span className="mt-1 flex shrink-0 items-center gap-2 text-[15px] font-bold">
          남은 행동 <ActionsLeft left={me.actionsLeft} total={view.settings.actionsPerCop} />
        </span>
      </div>
      <StationOptions from={me.pos!} options={neighborsOf(me.pos!)} selected={target} onPick={onPick} hereLabel="지금 있는 역" />
      <Pinned>
        <p className="mb-2 text-center text-[16px]">
          <b>{target}</b>
          {moving ? `${josa(target, '으로', '로').slice(target.length)} 한 칸 옮겨서` : '에서 그대로'}
        </p>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className="btn btn-navy h-16 text-[20px]" disabled={busy} onClick={() => void act('investigate')}>
            <Search size={23} aria-hidden /> 조사
          </button>
          <button type="button" className="btn btn-alert h-16 text-[20px]" disabled={busy} onClick={() => void act('arrest')}>
            <Cuffs /> 체포
          </button>
        </div>
      </Pinned>
      <button type="button" className="btn btn-line w-full" disabled={busy} onClick={() => setEnding(true)}>
        남은 행동 하지 않고 끝내기
      </button>
      {ending && (
        <Confirm title="행동 끝내기" yes="끝내기" onClose={() => setEnding(false)} onYes={() => void wait(send({ type: 'endTurn' }))}>
          이번 라운드에 남은 행동 {me.actionsLeft}번을 하지 않고 끝냅니다. 되돌릴 수 없습니다.
        </Confirm>
      )}
    </div>
  );
}

/** 조사 결과 확인 → 팀에 알리기 → 다른 팀에 공지할지 정하기 */
export function ReportPane({ view, send }: { view: PlayerView; send: Send }) {
  const inv = view.me.investigations.find((x) => x.id === view.me.pendingId)!;
  const [pressed, bind] = usePress();
  const [looked, setLooked] = useState(false);
  const [busy, wait] = useBusy();

  useEffect(() => {
    if (pressed) setLooked(true);
  }, [pressed]);

  const answer = (a: PlayerAction) => wait(send(a));

  const result = (
    <button
      type="button"
      {...bind}
      aria-label="조사 결과. 누르고 있으면 보입니다"
      className={`press flex min-h-[92px] w-full flex-col items-center justify-center gap-1 rounded-xl px-4 text-center ${
        pressed ? (inv.found ? 'bg-exit text-ink' : 'bg-white text-ink ring-2 ring-edge ring-inset') : 'bg-ink text-white'
      }`}
    >
      {pressed ? (
        <span className="font-sign flex items-center gap-2 text-[30px]">
          {inv.found ? (
            <>
              <Footprints size={30} aria-hidden /> 단서 있음
            </>
          ) : (
            '단서 없음'
          )}
        </span>
      ) : (
        <>
          <span className="flex items-center gap-2 text-[19px] font-bold">
            <Eye size={22} aria-hidden /> 꾹 눌러 결과 보기
          </span>
          <span className="text-[14.5px] text-white/75">나만 볼 수 있습니다</span>
        </>
      )}
    </button>
  );

  if (inv.claim === null) {
    return (
      <div className="space-y-4">
        <Heading>{inv.station} 조사 결과</Heading>
        {result}
        <p className="text-[16px] leading-relaxed">
          <b>팀원에게 말로 알려 주세요.</b> 사실대로 말하지 않아도 됩니다. 말한 대로 아래에서 고르면 팀 기록에 남습니다.
        </p>
        <Pinned>
          <div className="grid grid-cols-2 gap-2">
            {([true, false] as const).map((claim) => (
              <button
                key={String(claim)}
                type="button"
                className="btn btn-line h-14 text-[18px]"
                disabled={!looked || busy}
                onClick={() => void answer({ type: 'report', id: inv.id, claim })}
              >
                {claim ? '단서 있음' : '단서 없음'}
              </button>
            ))}
          </div>
          {!looked && <p className="mt-1.5 text-center text-[15px] text-soft">결과를 먼저 확인하세요.</p>}
        </Pinned>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Heading sub="공지하면 어느 역에서 단서가 나왔는지 모든 팀이 알게 됩니다. 실제로 단서가 나온 역만 공지할 수 있습니다.">
        다른 팀에도 알릴까요?
      </Heading>
      {result}
      <div className="grid gap-2">
        <button type="button" className="btn btn-line h-14" disabled={busy} onClick={() => void answer({ type: 'share', id: inv.id, share: false })}>
          우리 팀만 알기
        </button>
        <button type="button" className="btn btn-line h-14" disabled={busy} onClick={() => void answer({ type: 'share', id: inv.id, share: true })}>
          <Megaphone size={20} aria-hidden /> 모든 팀에 공지하기
        </button>
      </div>
    </div>
  );
}

// ───────────────────────── 기다리는 동안 ─────────────────────────

export function TurnOrder({
  view,
  big = false,
}: {
  view: Pick<PublicView, 'settings' | 'turnOrder' | 'activeTeams'>;
  big?: boolean;
}) {
  if (view.settings.turnMode !== 'sequential') return null;
  return (
    <ol className={`flex flex-wrap items-center gap-1.5 ${big ? 'text-[1.5rem]' : 'text-[15px]'}`} aria-label="이번 라운드 행동 순서">
      {view.turnOrder.map((t, i) => {
        const now = view.activeTeams.includes(t);
        return (
          <li key={t} className="flex items-center gap-1.5" aria-current={now ? 'step' : undefined}>
            {i > 0 && <span aria-hidden>›</span>}
            <TeamChip team={t} className={now ? 'ring-[3px] ring-exit ring-offset-2 ring-offset-ink' : 'opacity-55'} />
          </li>
        );
      })}
    </ol>
  );
}

function MyTeam({ view }: { view: PlayerView }) {
  const { me } = view;
  if (!me.team) return null;
  const mates = view.players.filter((p) => p.team === me.team);
  return (
    <div>
      <h3 className="mb-1.5 font-bold">{teamName(me.team)}</h3>
      <ul className="space-y-1.5">
        {mates.map((p) => (
          <MateRow key={p.id} p={p} view={view} />
        ))}
      </ul>
    </div>
  );
}

const MateRow = ({ p, view }: { p: PublicPlayer; view: PlayerView }) => (
  <li className="flex min-h-10 items-center gap-2 rounded-lg bg-white px-3 text-[15.5px]">
    <b>
      {p.name}
      {p.id === view.me.id && <span className="font-medium text-soft"> (나)</span>}
    </b>
    <span className="text-soft">{p.pos}</span>
    {view.phase === 'cops' && (
      <span className="ml-auto">
        <ActionsLeft left={p.actionsLeft} total={view.settings.actionsPerCop} />
      </span>
    )}
  </li>
);

export function WaitPane({ view }: { view: PlayerView }) {
  const { me, phase } = view;
  const cop = me.role !== 'thief';
  const discuss = view.silent ? '우리 팀끼리만' : '팀원과';

  let title: string;
  let sub: ReactNode;
  if (me.arrested) {
    title = '체포되었습니다';
    sub = '훔친 피스를 모두 잃었습니다. 게임이 끝날 때까지 다른 학생과 떨어져서 지켜보세요. 알고 있는 것을 말하면 안 됩니다.';
  } else if (phase === 'placeCops') {
    title = '경찰이 말을 놓고 있습니다';
    sub = '노선도에서 피스가 있는 역을 확인하고, 다른 도둑과 어디서 시작할지 의논하세요.';
  } else if (phase === 'placeThieves') {
    title = '도둑이 말을 놓고 있습니다';
    sub = '모든 경찰의 위치가 공개됐습니다. 도둑의 위치는 체포될 때까지 비밀입니다.';
  } else if (phase === 'thieves') {
    title = '도둑이 움직이고 있습니다';
    sub = `도둑은 최대 2칸까지 움직입니다. ${discuss} 어디를 조사할지 정해 두세요.`;
  } else if (phase === 'cops' && cop && view.activeTeams.includes(me.team!)) {
    title = '행동을 마쳤습니다';
    sub = '팀원이 모두 끝내면 다음으로 넘어갑니다.';
  } else if (phase === 'cops') {
    title = view.activeTeams.length === 1 ? `${josa(teamName(view.activeTeams[0]), '이', '가')} 행동하고 있습니다` : '경찰이 행동하고 있습니다';
    sub = cop ? '노선도에서 말이 움직이는 것을 볼 수 있습니다.' : '노선도에서 경찰이 어디를 조사하는지 지켜보세요.';
  } else {
    title = '잠시 기다리세요';
  }

  return (
    <div className="space-y-4">
      <Heading sub={sub}>{title}</Heading>
      {phase === 'cops' && <TurnOrder view={view} />}
      {view.thief && <Haul view={view} />}
      {cop && phase !== 'placeCops' && <MyTeam view={view} />}
    </div>
  );
}

export function RoundEndPane({ view }: { view: PlayerView }) {
  const next = view.round + 1;
  const report = view.lastReport?.round === view.round ? view.lastReport : null;
  const quietNext = next === silentFrom(view.settings);
  return (
    <div className="space-y-4">
      <Heading
        sub={
          view.me.arrested
            ? '선생님이 다음 라운드를 시작할 때까지 기다리세요.'
            : view.silent
              ? '다른 팀과 이야기할 수 없습니다. 우리 팀끼리만 의논하세요.'
              : quietNext
                ? `다음 라운드부터는 다른 팀과 이야기할 수 없습니다. 지금이 마지막 기회입니다.`
                : '다른 팀의 자리가 아닌 곳에서 누구와도 자유롭게 이야기할 수 있습니다.'
        }
      >
        {view.round}라운드가 끝났습니다
      </Heading>
      {report && (
        <p className="rounded-xl bg-ink px-4 py-4 text-white">
          <span className="block font-bold">지금까지 도둑이 모은 피스</span>
          <span className="font-sign text-[38px] leading-tight text-exit">{report.total}개</span>
          <span className="ml-2 text-white/75">{view.settings.target}개를 모으면 게임이 끝납니다</span>
        </p>
      )}
      {view.thief && <Haul view={view} />}
      {view.me.role !== 'thief' && <MyTeam view={view} />}
    </div>
  );
}

// ───────────────────────── 투표 ─────────────────────────

export function VotePane({ view, send }: { view: PlayerView; send: Send }) {
  const { me } = view;
  /** 눌렀지만 아직 선생님 화면에 전해지지 않은 것 */
  const [pressed, setPressed] = useState<string | null>(null);
  const choice = pressed ?? me.vote;
  const vote = async (target: string) => {
    setPressed(target);
    await send({ type: 'vote', target });
    setPressed(null);
  };
  const over = <p className="rounded-lg bg-ink px-4 py-3 font-bold text-white">{overText(view, view.over!.reason)}</p>;
  const mine = view.votes.find((v) => v.team === me.team);

  if (me.role === 'thief') {
    return (
      <div className="space-y-4">
        {over}
        <Heading sub="경찰 팀마다 우리 팀에 부패 경찰이 있었는지 투표하고 있습니다.">경찰이 투표하고 있습니다</Heading>
      </div>
    );
  }
  if (!mine || mine.counted) {
    return (
      <div className="space-y-4">
        {over}
        <Heading sub="다른 팀의 투표가 끝나면 결과를 발표합니다.">우리 팀은 투표를 마쳤습니다</Heading>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {over}
      <Heading
        sub={
          mine.runoff
            ? '표가 같은 사람만 놓고 한 번 더 투표합니다. 이번에도 같으면 아무도 지목하지 않습니다.'
            : '가장 많은 표를 받은 사람이 부패 경찰로 지목됩니다. 부패 경찰이 없는 팀도 있습니다.'
        }
      >
        {mine.runoff ? '다시 투표합니다' : '우리 팀의 부패 경찰은 누구일까요?'}
      </Heading>
      {me.ballot.length ? (
        <div className="grid gap-2" role="group" aria-label="투표할 사람">
          {me.ballot.map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={choice === id}
              disabled={pressed !== null}
              onClick={() => void vote(id)}
              className={`flex min-h-14 items-center gap-3 rounded-lg border-2 px-4 text-left text-[18px] font-bold ${
                choice === id ? 'border-ink bg-exit' : 'border-edge bg-white hover:border-ink/50'
              }`}
            >
              {id === 'none' ? '없음 (우리 팀에는 부패 경찰이 없다)' : nameOf(view, id)}
              {me.vote === id && <Check className="ml-auto shrink-0" aria-hidden />}
            </button>
          ))}
        </div>
      ) : (
        <p className="rounded-lg bg-white px-4 py-3">이번 투표에는 내가 고를 수 있는 사람이 없습니다. 결과를 기다리세요.</p>
      )}
      <p className="text-[15.5px] text-soft" role="status">
        {me.vote ? '투표했습니다. 선생님이 마감하기 전에는 바꿀 수 있습니다. ' : ''}
        우리 팀 {mine.total}명 중 {mine.voted}명 투표
      </p>
    </div>
  );
}
