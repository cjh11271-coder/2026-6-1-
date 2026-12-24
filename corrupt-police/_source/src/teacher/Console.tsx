import { ArrowLeft, BookOpen, ChevronDown, ChevronUp, Download, Eye, EyeOff, Flag, LogOut, Menu, MonitorUp, Pause, Play, Plus, RotateCcw, Shuffle, Wifi, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { GameError } from '../../game/game.ts';
import { getDesk, openRoom, subscribeDesk } from '../../host/desk.ts';
import type { Table, TableState } from '../../host/table.ts';
import { TEAMS } from '../../shared/rules.ts';
import type { TeacherAction, TeacherView } from '../../shared/types.ts';
import { Board, type Token } from '../board/Board.tsx';
import { clueMarks, copTokens, failedArrests, membersOf, nameOf, phaseTitle } from '../lib/derive.ts';
import { useLasting, useWakeLock } from '../lib/hooks.ts';
import { seatLink, tvLink } from '../lib/route.ts';
import { TurnOrder } from '../play/panes.tsx';
import { CenterPage, Confirm, Modal, Spinner, TeamChip, Timer } from '../ui/kit.tsx';
import { FeedList, overText, SilenceTape } from '../ui/records.tsx';
import { LieList, OverBanner, PieceSummary, Replay, RoleChip, ScoreList, VerdictCard } from '../ui/Result.tsx';
import { RulesDialog } from '../ui/Rules.tsx';
import { useToast } from '../ui/toast.tsx';
import { download } from './file.ts';
import { LobbyConsole } from './LobbyConsole.tsx';
import { NextStepButton } from './NextStep.tsx';
import { StudentDialog, StudentTable } from './Students.tsx';

type Send = (a: TeacherAction) => Promise<boolean>;

/** 방 하나를 이 탭에서 열어 진행한다 */
export function Console({ code, onExit, onLogout }: { code: string; onExit: () => void; onLogout: () => void }) {
  const desk = useSyncExternalStore(subscribeDesk, getDesk);
  useEffect(() => void openRoom(code), [code]);

  if (desk.kind !== 'empty' && desk.code === code) {
    switch (desk.kind) {
      case 'open':
        return <OpenRoom table={desk.table} onExit={onExit} onLogout={onLogout} />;
      case 'elsewhere':
        return (
          <Notice title="다른 창에서 게임을 진행하고 있습니다" onExit={onExit}>
            <p>게임은 한 창에서만 진행할 수 있습니다. 이 창에서 {code}번 방을 열면 다른 창은 멈춥니다. 학생들은 화면을 그대로 두면 됩니다.</p>
            <button type="button" className="btn btn-go mt-5 h-14 w-full text-[19px]" onClick={() => void openRoom(code, { force: true })}>
              이 창에서 진행하기
            </button>
          </Notice>
        );
      case 'moved':
        return (
          <Notice title={`${code}번 방은 다른 곳에서 진행하고 있습니다`} onExit={onExit}>
            <p>이 방을 다른 창이나 다른 컴퓨터에서 열어, 이 창은 멈췄습니다. 이 창은 닫아도 됩니다.</p>
          </Notice>
        );
      case 'missing':
        return (
          <Notice title={`${code}번 방이 이 브라우저에 없습니다`} onExit={onExit}>
            <p>방은 만든 컴퓨터의 브라우저에만 저장됩니다. 그 컴퓨터에서 열거나, 저장 파일을 옮겨 여세요.</p>
          </Notice>
        );
    }
  }
  return (
    <CenterPage>
      <div className="board-card p-7">
        <Spinner label="방을 열고 있습니다." />
      </div>
    </CenterPage>
  );
}

function Notice({ title, onExit, children }: { title: string; onExit: () => void; children: ReactNode }) {
  return (
    <CenterPage>
      <div className="board-card p-7 text-center text-[17px] leading-relaxed">
        <h1 className="font-sign mb-3 text-[28px] leading-tight">{title}</h1>
        {children}
        <button type="button" className="btn btn-line mt-3 w-full" onClick={onExit}>
          방 목록으로
        </button>
      </div>
    </CenterPage>
  );
}

function OpenRoom({ table, onExit, onLogout }: { table: Table; onExit: () => void; onLogout: () => void }) {
  const toast = useToast();
  const state = useSyncExternalStore(table.subscribe, table.getState);
  const { view, online } = state;
  const [picked, setPicked] = useState<string | null>(null);
  /** 중계 서버에 하나도 이어지지 않은 지 한참 됨 */
  const cut = useLasting(state.relays.up === 0, 6000);
  useWakeLock(true);

  const send = useCallback<Send>(
    async (action) => {
      try {
        table.act(action);
        return true;
      } catch (e) {
        if (!(e instanceof GameError)) console.error(e);
        toast(e instanceof GameError ? e.message : '처리하지 못했습니다. 다시 해 주세요.', 'bad');
        return false;
      }
    },
    [table, toast],
  );

  const student = view.players.find((p) => p.id === picked);
  const seat = student && table.seatOf(student.id);
  return (
    <div className="game">
      <ConsoleBar state={state} cut={cut} send={send} onSave={() => download(table.export())} onExit={onExit} onLogout={onLogout} />
      <div className="flex min-h-0 flex-col">
        <Alerts state={state} cut={cut} send={send} onExit={onExit} />
        <div className="flex min-h-0 flex-1 flex-col [&>*]:flex-1">
          {view.phase === 'lobby' && <LobbyConsole view={view} online={online} send={send} onPick={setPicked} />}
          {view.phase === 'draw' && <DrawConsole view={view} online={online} send={send} onPick={setPicked} />}
          {view.phase === 'result' && <ResultConsole view={view} send={send} />}
          {!['lobby', 'draw', 'result'].includes(view.phase) && (
            <GameConsole view={view} online={online} send={send} onPick={setPicked} />
          )}
        </div>
      </div>
      {student && seat && (
        <StudentDialog
          key={student.id}
          view={view}
          player={student}
          online={online.includes(student.id)}
          screen={seatLink(view.code, seat)}
          send={send}
          onClose={() => setPicked(null)}
        />
      )}
    </div>
  );
}

/** 선생님이 바로 알아야 하는 문제 */
function Alerts({ state, cut, send, onExit }: { state: TableState; cut: boolean; send: Send; onExit: () => void }) {
  const { view, unsaved, clash } = state;
  const bar = 'flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 px-4 py-2 text-center font-bold';
  return (
    <>
      {cut && (
        <div role="alert" className={`${bar} bg-alert text-white`}>
          <WifiOff size={20} className="shrink-0" aria-hidden />
          <span>학생 기기와 연결되지 않습니다. 인터넷을 확인하세요. 학교 인터넷에서 계속 이러면 휴대폰 핫스팟으로 바꿔 보세요.</span>
          {view.endsAt !== null && (
            <button type="button" className="btn btn-line btn-small" onClick={() => void send({ type: 'pause' })}>
              <Pause size={18} aria-hidden /> 게임 멈추기
            </button>
          )}
        </div>
      )}
      {unsaved && (
        <p role="alert" className={`${bar} bg-alert text-white`}>
          이 브라우저에 게임이 저장되지 않습니다. 이 창을 닫거나 새로 고치면 게임이 사라집니다. 메뉴에서 ‘저장 파일 받기’를 해 두세요.
        </p>
      )}
      {clash && (
        <div role="alert" className={`${bar} bg-alert text-white`}>
          <span>다른 곳에서도 {view.code}번 방을 쓰고 있어, 학생이 엉뚱한 방으로 들어갈 수 있습니다.</span>
          {view.phase === 'lobby' && (
            <button type="button" className="btn btn-line btn-small" onClick={onExit}>
              <Plus size={18} aria-hidden /> 방 목록에서 새 방 만들기
            </button>
          )}
        </div>
      )}
      {view.paused && (
        <div className={`${bar} bg-exit text-[17px]`}>
          게임이 멈춰 있습니다. 학생들은 움직일 수 없습니다.
          <button type="button" className="btn btn-dark btn-small" onClick={() => void send({ type: 'resume' })}>
            <Play size={18} aria-hidden /> 다시 시작
          </button>
        </div>
      )}
    </>
  );
}

function ConsoleBar({
  state: { view, relays },
  cut,
  send,
  onSave,
  onExit,
  onLogout,
}: {
  state: TableState;
  cut: boolean;
  send: Send;
  onSave: () => void;
  onExit: () => void;
  onLogout: () => void;
}) {
  const [menu, setMenu] = useState(false);
  const [rules, setRules] = useState(false);
  const [asking, setAsking] = useState<'end' | 'new' | 'logout' | null>(null);
  const linked = `학생 기기와 이어 주는 중계 서버 ${relays.total}곳 중 ${relays.up}곳에 연결됨`;
  const timed = view.endsAt !== null || view.pausedLeft !== null;
  const playing = view.round > 0 && !view.over;
  const icon = 'grid size-11 shrink-0 place-items-center rounded-lg hover:bg-white/15';

  return (
    <header className="flex min-h-[60px] flex-wrap items-center gap-x-3 gap-y-1 bg-ink px-3 py-1 text-white">
      <button type="button" onClick={onExit} className={icon} aria-label="방 목록으로" title="방 목록으로">
        <ArrowLeft />
      </button>
      <span className="font-sign text-[26px] tabular-nums">
        <span className="sr-only">방 번호 </span>
        {view.code}
      </span>
      {view.round > 0 && (
        <span className="font-sign rounded-md bg-exit px-2.5 py-1 text-[19px] leading-tight text-ink tabular-nums">
          {view.round}/{view.settings.rounds}
        </span>
      )}
      <h1 className="font-sign min-w-0 text-[21px]">{phaseTitle(view)}</h1>

      <div className="ml-auto flex items-center gap-1.5">
        {timed && (
          <>
            <Timer view={view} offset={0} className="py-1.5 text-[32px]" />
            <button type="button" className="min-h-11 rounded-lg px-2.5 font-bold whitespace-nowrap hover:bg-white/15" onClick={() => void send({ type: 'addTime', seconds: 30 })}>
              +30초
            </button>
          </>
        )}
        {timed && !view.paused && (
          <button type="button" className="flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 font-bold hover:bg-white/15" onClick={() => void send({ type: 'pause' })}>
            <Pause size={20} aria-hidden /> <span className="max-sm:sr-only">멈춤</span>
          </button>
        )}
        <span
          role="img"
          aria-label={linked}
          title={linked}
          className={`grid size-9 shrink-0 place-items-center ${cut ? 'text-[#ff8c94]' : 'text-white/80'}`}
        >
          {cut ? <WifiOff size={20} /> : <Wifi size={20} />}
        </span>
        <a href={tvLink(view.code)} target="_blank" rel="noreferrer" className="flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 font-bold hover:bg-white/15">
          <MonitorUp size={20} aria-hidden /> <span className="max-sm:sr-only">TV 화면</span>
        </a>
        <button type="button" onClick={() => setMenu(true)} className={icon} aria-label="메뉴" title="메뉴">
          <Menu />
        </button>
      </div>

      {menu && (
        <Modal title="메뉴" onClose={() => setMenu(false)}>
          <div className="grid gap-2.5">
            <button type="button" className="btn btn-line w-full justify-start" onClick={() => { setMenu(false); setRules(true); }}>
              <BookOpen size={20} aria-hidden /> 게임 규칙
            </button>
            {playing && (
              <button type="button" className="btn btn-line w-full justify-start" onClick={() => { setMenu(false); setAsking('end'); }}>
                <Flag size={20} aria-hidden /> 여기서 게임을 끝내고 투표하기
              </button>
            )}
            {view.phase !== 'lobby' && (
              <button type="button" className="btn btn-line w-full justify-start" onClick={() => { setMenu(false); setAsking('new'); }}>
                <RotateCcw size={20} aria-hidden /> 같은 학생들로 새 게임 준비하기
              </button>
            )}
            <div>
              <button type="button" className="btn btn-line w-full justify-start" onClick={onSave}>
                <Download size={20} aria-hidden /> 저장 파일 받기
              </button>
              <p className="mt-1.5 text-[15px] leading-snug text-soft">
                다른 컴퓨터에서 이어 할 때 씁니다. 학생 이름과 신분이 들어 있으니 다른 사람에게 보내지 마세요.
              </p>
            </div>
            <button type="button" className="btn btn-line w-full justify-start" onClick={() => { setMenu(false); setAsking('logout'); }}>
              <LogOut size={20} aria-hidden /> 로그아웃
            </button>
          </div>
        </Modal>
      )}
      {rules && <RulesDialog settings={view.settings} onClose={() => setRules(false)} />}
      {asking === 'end' && (
        <Confirm title="게임 끝내기" yes="끝내고 투표하기" danger onClose={() => setAsking(null)} onYes={() => void send({ type: 'endGame' })}>
          {view.round}라운드에서 게임을 끝내고 바로 부패 경찰 투표로 넘어갑니다. 되돌릴 수 없습니다.
        </Confirm>
      )}
      {asking === 'logout' && (
        <Confirm title="로그아웃" yes="로그아웃" onClose={() => setAsking(null)} onYes={onLogout}>
          로그아웃하면 게임이 멈춥니다. 다시 들어와 이 방을 열면 이어서 할 수 있습니다.
        </Confirm>
      )}
      {asking === 'new' && (
        <Confirm title="새 게임 준비하기" yes="새 게임 준비" danger onClose={() => setAsking(null)} onYes={() => void send({ type: 'newGame' })}>
          지금 게임의 신분, 위치, 기록을 모두 지우고 대기 화면으로 돌아갑니다. 학생들은 다시 들어오지 않아도 됩니다.
        </Confirm>
      )}
    </header>
  );
}

/** 비밀 정보를 펼치기 전에 거치는 덮개 */
function SecretCover({ shown, onToggle, children }: { shown: boolean; onToggle: () => void; children: ReactNode }) {
  if (!shown) {
    return (
      <div className="rounded-xl bg-white p-5 text-center">
        <EyeOff size={36} className="mx-auto text-soft" aria-hidden />
        <p className="mt-2 leading-relaxed">
          신분, 도둑의 위치, 피스의 위치가 나옵니다. <b>이 화면이 TV에 나가고 있으면 열지 마세요.</b>
        </p>
        <button type="button" className="btn btn-dark mt-4" onClick={onToggle}>
          <Eye size={20} aria-hidden /> 비밀 정보 보기
        </button>
      </div>
    );
  }
  return (
    <div>
      <button type="button" className="btn btn-dark mb-4 w-full" onClick={onToggle}>
        <EyeOff size={20} aria-hidden /> 비밀 정보 가리기
      </button>
      {children}
    </div>
  );
}

// ───────────────────────── 신분 추첨 ─────────────────────────

function DrawConsole({
  view,
  online,
  send,
  onPick,
}: {
  view: TeacherView;
  online: readonly string[];
  send: Send;
  onPick: (id: string) => void;
}) {
  const [shown, setShown] = useState(false);
  const [redraw, setRedraw] = useState(false);
  const [first, setFirst] = useState<string | null>(null);
  const seen = view.players.filter((p) => p.done).length;
  const { roles, teams } = view.secret;

  const swap = async (id: string) => {
    if (!first) return setFirst(id);
    if (first !== id) await send({ type: 'swap', a: first, b: id });
    setFirst(null);
  };
  const chip = (id: string) => (
    <button
      key={id}
      type="button"
      aria-pressed={first === id}
      onClick={() => void swap(id)}
      className={`inline-flex min-h-11 items-center gap-2 rounded-lg border-2 px-3 font-bold ${first === id ? 'border-ink bg-exit' : 'border-edge bg-white hover:border-ink/50'}`}
    >
      {nameOf(view, id)} <RoleChip role={roles[id]} />
    </button>
  );

  return (
    <div className="min-h-0 overflow-y-auto">
      <div className="mx-auto grid max-w-[1200px] items-start gap-5 p-4 sm:p-6 lg:grid-cols-[1fr_400px]">
        <section className="board-card p-6">
          <h2 className="font-sign text-[28px] leading-tight">
            신분을 확인한 학생 {seen} / {view.players.length}
          </h2>
          <p className="mt-1.5 text-[16.5px]">각자 자기 기기에서 카드를 꾹 눌러 신분을 확인합니다. 서로 보여 주지 않게 해 주세요.</p>
          <div className="mt-4">
            <StudentTable view={view} online={online} onPick={onPick} className="-mx-3 grid sm:grid-cols-2" />
          </div>
        </section>
        <div className="space-y-5">
          <section className="board-card p-5">
            <NextStepButton view={view} send={send}>
              <p className="mt-2 text-[15.5px] text-soft">누르면 도둑이 누구인지 모두에게 공개되고, 경찰이 말을 놓기 시작합니다.</p>
            </NextStepButton>
            <button type="button" className="btn btn-line mt-4 w-full" onClick={() => setRedraw(true)}>
              <Shuffle size={20} aria-hidden /> 다시 추첨하기
            </button>
          </section>
          <SecretCover
            shown={shown}
            onToggle={() => {
              setShown(!shown);
              setFirst(null);
            }}
          >
            <div className="space-y-4">
              <p className="text-[15.5px]">두 학생을 차례로 누르면 신분과 팀을 서로 맞바꿉니다.</p>
              <div>
                <h3 className="mb-1.5 font-bold">도둑</h3>
                <div className="flex flex-wrap gap-2">{view.players.filter((p) => roles[p.id] === 'thief').map((p) => chip(p.id))}</div>
              </div>
              {TEAMS.slice(0, view.settings.teams).map((t) => (
                <div key={t.id}>
                  <h3 className="mb-1.5">
                    <TeamChip team={t.id} />
                  </h3>
                  <div className="flex flex-wrap gap-2">{view.players.filter((p) => teams[p.id] === t.id).map((p) => chip(p.id))}</div>
                </div>
              ))}
            </div>
          </SecretCover>
        </div>
      </div>
      {redraw && (
        <Confirm title="다시 추첨하기" yes="다시 추첨" onClose={() => setRedraw(false)} onYes={() => void send({ type: 'redraw' })}>
          신분과 팀을 처음부터 다시 뽑습니다. 이미 확인한 학생도 다시 확인해야 합니다.
        </Confirm>
      )}
    </div>
  );
}

// ───────────────────────── 게임 진행 ─────────────────────────

type Tab = 'students' | 'feed' | 'secret';

function GameConsole({
  view,
  online,
  send,
  onPick,
}: {
  view: TeacherView;
  online: readonly string[];
  send: Send;
  onPick: (id: string) => void;
}) {
  const [tab, setTab] = useState<Tab>('students');
  const [secret, setSecret] = useState(false);
  const [wideMap, setWideMap] = useState(false);
  const shown = secret && tab === 'secret';

  const tokens = useMemo<Token[]>(() => {
    const list = copTokens(view.players);
    if (!shown) return list;
    for (const t of list) if (view.secret.roles[t.id] === 'corrupt') t.corrupt = true;
    if (view.phase === 'placeCops') {
      for (const p of view.players) {
        const at = view.secret.positions[p.id];
        if (p.team && at) list.push({ id: p.id, name: p.name, station: at, team: p.team, faint: !p.done });
      }
    }
    for (const t of view.secret.thieves) if (t.pos) list.push({ id: t.id, name: nameOf(view, t.id), station: t.pos, team: null });
    return list;
  }, [view, shown]);
  const clues = useMemo(() => clueMarks([], view.feed), [view.feed]);
  const failed = useMemo(() => failedArrests(view), [view]);

  return (
    <div className={`stage ${wideMap ? 'wide-map' : ''}`}>
      <div className="min-h-0">
        <Board
          tokens={tokens}
          clues={clues}
          failed={failed}
          pieces={shown ? view.secret.pieces : undefined}
          visited={shown ? view.secret.visited : undefined}
        />
      </div>
      <aside className="panel" aria-label="진행">
        <SilenceTape view={view} className="text-[16px]" />
        <div className="shrink-0 space-y-3 border-b-2 border-edge bg-white p-4">
          {view.over && <p className="rounded-lg bg-ink px-4 py-2.5 font-bold text-white">{overText(view, view.over.reason)}</p>}
          {view.phase === 'cops' && <TurnOrder view={view} />}
          {view.phase === 'vote' && <VoteProgressList view={view} />}
          <NextStepButton view={view} send={send} />
          {view.phase === 'roundEnd' && view.lastReport?.round === view.round && (
            <p className="rounded-lg bg-ink px-4 py-2.5 text-white">
              지금까지 도둑이 모은 피스 <b className="text-exit">{view.lastReport.total}개</b>를 모두에게 공개했습니다.
            </p>
          )}
        </div>
        <div className="flex shrink-0 border-b-2 border-edge bg-white">
          <div role="tablist" className="flex min-w-0 flex-1">
            {(
              [
                ['students', '학생'],
                ['feed', '전체 소식'],
                ['secret', '비밀 정보'],
              ] as [Tab, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                onClick={() => {
                  setTab(key);
                  setWideMap(false);
                }}
                className={`min-h-12 flex-1 px-1 text-[16px] font-bold ${tab === key ? 'shadow-[inset_0_-4px_0_var(--color-ink)]' : 'text-soft hover:text-ink'}`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setWideMap(!wideMap)}
            aria-label={wideMap ? '아래 칸 펼치기' : '노선도 크게 보기'}
            className="grid w-12 shrink-0 place-items-center border-l-2 border-edge text-soft side:hidden"
          >
            {wideMap ? <ChevronUp /> : <ChevronDown />}
          </button>
        </div>
        {!wideMap && (
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
            {tab === 'students' && <StudentTable view={view} online={online} onPick={onPick} />}
            {tab === 'feed' && <FeedList view={view} />}
            {tab === 'secret' && (
              <SecretCover shown={secret} onToggle={() => setSecret(!secret)}>
                <SecretInfo view={view} />
              </SecretCover>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}

function VoteProgressList({ view }: { view: TeacherView }) {
  return (
    <ul className="space-y-1.5">
      {view.votes.map((v) => (
        <li key={v.team} className="flex items-center gap-2">
          <TeamChip team={v.team} />
          <span className="font-bold">
            {v.counted ? '투표 끝' : `${v.total}명 중 ${v.voted}명 투표`}
            {v.runoff && !v.counted && ' (동점이라 다시 투표)'}
          </span>
        </li>
      ))}
    </ul>
  );
}

function SecretInfo({ view }: { view: TeacherView }) {
  const { roles, thieves, total, investigations } = view.secret;
  return (
    <div className="space-y-5 text-[15.5px]">
      <section>
        <h3 className="mb-1.5 font-bold">
          도둑이 모은 피스 {total} / {view.settings.target}
        </h3>
        <ul className="space-y-1.5">
          {thieves.map((t) => (
            <li key={t.id} className="flex items-center gap-2 rounded-lg bg-ink px-3 py-2 text-white">
              <b className="text-exit">{nameOf(view, t.id)}</b> {t.pos ?? (view.players.find((p) => p.id === t.id)?.arrested ? '체포됨' : '아직 놓지 않음')}
              <span className="ml-auto">{t.pieces}개</span>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h3 className="mb-1.5 font-bold">부패 경찰</h3>
        <ul className="space-y-1.5">
          {TEAMS.slice(0, view.settings.teams).map((t) => {
            const spy = membersOf(view, t.id).find((p) => roles[p.id] === 'corrupt');
            return (
              <li key={t.id} className="flex items-center gap-2">
                <TeamChip team={t.id} /> {spy ? <b>{spy.name}</b> : <span className="text-soft">없음</span>}
              </li>
            );
          })}
        </ul>
      </section>
      <section>
        <h3 className="mb-1.5 font-bold">조사 결과와 학생이 말한 내용</h3>
        {!investigations.length && <p className="text-soft">아직 조사가 없습니다.</p>}
        <ul className="space-y-1.5">
          {[...investigations].reverse().map((x) => {
            const lie = x.claim !== null && x.claim !== x.found;
            return (
              <li key={x.id} className={`rounded-lg px-3 py-2 leading-snug ${lie ? 'bg-alert/10' : 'bg-white'}`}>
                {x.round}라운드 <b>{nameOf(view, x.by)}</b>, {x.station}: 실제로는 {x.found ? '있음' : '없음'}
                {x.claim === null ? ', 아직 알리지 않음' : `, 팀에는 ${x.claim ? '있음' : '없음'}이라고 말함`}
                {lie && <b className="text-alert"> (거짓말)</b>}
                {x.shared && ', 모든 팀에 공지'}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

// ───────────────────────── 결과 ─────────────────────────

function ResultConsole({ view, send }: { view: TeacherView; send: Send }) {
  const { verdicts, final, step, steps } = view.result!;
  const [again, setAgain] = useState(false);
  return (
    <div className="min-h-0 overflow-y-auto">
      <div className="mx-auto max-w-[1200px] space-y-5 p-4 pb-12 sm:p-6">
        <OverBanner view={view} />
        {!final && (
          <section className="board-card mx-auto max-w-xl p-5">
            <NextStepButton view={view} send={send} />
            <button type="button" className="mx-auto mt-2 block min-h-11 text-[15.5px] text-soft underline underline-offset-4" onClick={() => void send({ type: 'revealAll' })}>
              남은 결과 한꺼번에 공개하기 ({step} / {steps})
            </button>
          </section>
        )}
        {final && (
          <section>
            <PieceSummary view={view} final={final} />
            <ScoreList view={view} final={final} className="mt-3 rounded-xl bg-white shadow-sign md:columns-2 md:gap-0 md:[column-rule:1px_solid_var(--color-edge)]" />
          </section>
        )}
        {verdicts.length > 0 && (
          <div className="grid items-start gap-4 md:grid-cols-2">
            {verdicts.map((v) => (
              <VerdictCard key={v.team} view={view} verdict={v} />
            ))}
          </div>
        )}
        {final && (
          <>
            <section>
              <h2 className="font-sign mb-2 text-[24px]">도둑의 이동 경로</h2>
              <div className="h-[min(76dvh,720px)] overflow-hidden rounded-xl shadow-sign">
                <Replay view={view} final={final} />
              </div>
            </section>
            <section>
              <h2 className="font-sign mb-2 text-[24px]">거짓 보고</h2>
              <LieList view={view} final={final} />
            </section>
            <button type="button" className="btn btn-go h-16 w-full text-[20px]" onClick={() => setAgain(true)}>
              <RotateCcw size={22} aria-hidden /> 같은 학생들로 새 게임 준비하기
            </button>
          </>
        )}
      </div>
      {again && (
        <Confirm title="새 게임 준비하기" yes="새 게임 준비" onClose={() => setAgain(false)} onYes={() => void send({ type: 'newGame' })}>
          결과 화면을 닫고 대기 화면으로 돌아갑니다. 이번 결과는 다시 볼 수 없습니다.
        </Confirm>
      )}
    </div>
  );
}

