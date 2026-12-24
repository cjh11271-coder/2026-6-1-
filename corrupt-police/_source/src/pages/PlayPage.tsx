import { PauseCircle, WifiOff } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import type { LinkStatus } from '../../net/device.ts';
import type { PlayerView } from '../../shared/types.ts';
import { useDevice, type Link } from '../lib/device.ts';
import { useLasting, useWakeLock } from '../lib/hooks.ts';
import { go, playLink, type Route } from '../lib/route.ts';
import { clearSeat, loadSeat, saveSeat, type Seat } from '../lib/seat.ts';
import { BROKEN, BROKEN_MS } from '../play/broken.ts';
import { JoinForm } from '../play/JoinForm.tsx';
import { MapScreen } from '../play/MapScreen.tsx';
import { ResultScreen } from '../play/ResultScreen.tsx';
import { DrawScreen } from '../play/Secret.tsx';
import { TopBar } from '../play/TopBar.tsx';
import { CenterPage, Spinner, TeamChip } from '../ui/kit.tsx';
import { RulesBody, RulesDialog } from '../ui/Rules.tsx';

export function PlayPage({ route }: { route: Route }) {
  const [seat, setSeat] = useState<Seat | null>(() => loadSeat(route));
  const [code, setCode] = useState(seat?.code ?? route.room);
  const link = useDevice<PlayerView>(code, { seat: seat?.token });

  // 입장한 뒤에는 주소에 남은 방 번호나 자리를 지운다
  useEffect(() => {
    if (seat && (route.room || route.seat)) go(playLink(), { replace: true });
  }, [seat, route]);

  if (!seat) {
    return (
      <JoinForm
        code={code}
        onCode={setCode}
        status={link.status}
        onJoin={async (name) => setSeat(saveSeat(code, await link.join(name)))}
      />
    );
  }
  return (
    <Game
      link={link}
      code={seat.code}
      onLeave={(keepRoom) => {
        clearSeat();
        link.forget();
        if (!keepRoom) setCode('');
        setSeat(null);
      }}
    />
  );
}

/** 아직 게임 화면을 받지 못했을 때 */
const EMPTY: Record<LinkStatus, (code: string) => { title: string; text: string } | null> = {
  connecting: () => null,
  ok: () => null,
  denied: () => null,
  noHost: (code) => ({
    title: `${code}번 방과 연결되지 않습니다`,
    text: '선생님 화면이 열려 있지 않거나 끝난 게임입니다. 선생님이 방을 다시 열면 저절로 이어집니다.',
  }),
  noRelay: () => ({ title: '인터넷에 연결되지 않았습니다', text: '와이파이를 확인하세요. 인터넷이 되면 저절로 이어집니다.' }),
  closed: (code) => ({ title: `${code}번 방이 닫혔습니다`, text: '선생님이 방을 지웠습니다.' }),
  outdated: () => ({ title: '화면이 예전 것입니다', text: '아래 단추를 눌러 새로 고치면 하던 게임이 이어집니다.' }),
};

function Game({ link, code, onLeave }: { link: Link<PlayerView>; code: string; onLeave: (keepRoom: boolean) => void }) {
  const { view, status, offset, slow, send } = link;
  const [rules, setRules] = useState(false);
  const broken = useLasting(status in BROKEN, BROKEN_MS);
  useWakeLock(status === 'ok');

  if (status === 'denied') {
    return (
      <CenterPage>
        <div className="board-card p-7 text-center">
          <h1 className="font-sign text-[28px] leading-tight">접속이 끊겼습니다</h1>
          <p className="mt-3 text-[17px] leading-relaxed">다른 기기에서 같은 이름으로 들어왔거나, 선생님이 대기 명단에서 뺐습니다.</p>
          <button type="button" className="btn btn-go mt-6 w-full" onClick={() => onLeave(true)}>
            다시 입장하기
          </button>
        </div>
      </CenterPage>
    );
  }

  if (!view) {
    const problem = EMPTY[status](code);
    return (
      <CenterPage>
        <div className="board-card p-7 text-center">
          {problem ? (
            <div role="status">
              <h1 className="font-sign text-[28px] leading-tight">{problem.title}</h1>
              <p className="mt-3 text-[17px] leading-relaxed">{problem.text}</p>
            </div>
          ) : (
            <Spinner label={`${code}번 방에 연결하고 있습니다.`} />
          )}
          {status === 'outdated' && (
            <button type="button" className="btn btn-go mt-5 w-full" onClick={() => location.reload()}>
              새로 고침
            </button>
          )}
          <button type="button" className="btn btn-line mt-5 w-full" onClick={() => onLeave(false)}>
            다른 방에 입장하기
          </button>
        </div>
      </CenterPage>
    );
  }

  const { me, phase } = view;
  const who = (
    <>
      <b className="truncate">{me.name}</b>
      {phase !== 'draw' && me.team && <TeamChip team={me.team} />}
      {phase !== 'draw' && me.role === 'thief' && <span className="rounded-md bg-exit px-2 py-0.5 text-[0.86em] font-bold text-ink">도둑</span>}
    </>
  );

  return (
    <div className="game">
      <TopBar
        view={view}
        offset={offset}
        who={who}
        myTurn={phase === 'cops' && view.activeTeams.some((t) => t === me.team)}
        onRules={() => setRules(true)}
      />
      <div className="relative flex min-h-0 flex-col">
        {broken && (
          <Banner>
            <WifiOff size={20} className="shrink-0" aria-hidden /> {BROKEN[status]}
            {status === 'outdated' && (
              <button type="button" className="underline underline-offset-4" onClick={() => location.reload()}>
                새로 고침
              </button>
            )}
          </Banner>
        )}
        {slow && status === 'ok' && (
          <p role="status" className="pop-in pointer-events-none absolute top-2 left-1/2 z-20 -translate-x-1/2 rounded-full bg-ink/90 px-4 py-1.5 text-[15px] font-bold whitespace-nowrap text-white">
            선생님 화면에 전하고 있습니다
          </p>
        )}
        {phase === 'lobby' && (
          <Lobby
            view={view}
            onLeave={async () => {
              if (await send({ type: 'leave' })) onLeave(true);
            }}
          />
        )}
        {phase === 'draw' && <DrawScreen view={view} send={send} />}
        {phase === 'result' && <ResultScreen view={view} />}
        {!['lobby', 'draw', 'result'].includes(phase) && (
          <div className="min-h-0 flex-1 [&>.stage]:h-full">
            <MapScreen view={view} send={send} />
          </div>
        )}
        {view.paused && (
          <div className="absolute inset-0 z-30 grid place-items-center bg-ink/75 p-6 text-center text-white" role="alert">
            <div>
              <PauseCircle size={72} className="mx-auto text-exit" aria-hidden />
              <p className="font-sign mt-3 text-[38px] leading-tight">잠시 멈춤</p>
              <p className="mt-2 text-[18px]">선생님을 봐 주세요.</p>
            </div>
          </div>
        )}
      </div>
      {rules && <RulesDialog settings={view.settings} onClose={() => setRules(false)} />}
    </div>
  );
}

const Banner = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="flex items-center justify-center gap-2 bg-alert px-4 py-2 text-center font-bold text-white">
    {children}
  </p>
);

function Lobby({ view, onLeave }: { view: PlayerView; onLeave: () => void }) {
  return (
    <main className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-3xl space-y-5 p-4 pb-10 sm:p-6">
        <section className="rounded-xl bg-exit px-6 py-6 text-center shadow-sign">
          <h2 className="font-sign text-[32px] leading-tight">{view.me.name}, 입장했습니다</h2>
          <p className="mt-2 text-[17px]">선생님이 신분을 추첨하면 화면이 저절로 바뀝니다.</p>
        </section>
        <section className="board-card p-5">
          <h2 className="font-sign text-[22px]">들어온 사람 {view.players.length}명</h2>
          <ul className="mt-3 flex flex-wrap gap-1.5">
            {view.players.map((p) => (
              <li key={p.id} className={`rounded-md px-2.5 py-1 font-bold ${p.id === view.me.id ? 'bg-ink text-white' : 'bg-tile'}`}>
                {p.name}
              </li>
            ))}
          </ul>
          <button type="button" className="mt-4 min-h-11 text-[15px] font-medium text-soft underline underline-offset-4" onClick={onLeave}>
            이름을 잘못 적었으면 나갔다가 다시 입장하기
          </button>
        </section>
        <section className="board-card p-5 sm:p-6">
          <h2 className="font-sign mb-4 text-[26px]">기다리는 동안 규칙 읽기</h2>
          <RulesBody settings={view.settings} />
        </section>
      </div>
    </main>
  );
}
