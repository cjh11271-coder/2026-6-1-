import { PauseCircle, WifiOff } from 'lucide-react';
import { useState } from 'react';
import { ORIGINAL_SETTINGS } from '../../shared/rules.ts';
import type { PlayerAction, PlayerView } from '../../shared/types.ts';
import { useWakeLock } from '../lib/hooks.ts';
import { useLive } from '../lib/live.ts';
import { clearSeat, loadSeat, type Seat } from '../lib/seat.ts';
import { JoinForm } from '../play/JoinForm.tsx';
import { MapScreen } from '../play/MapScreen.tsx';
import { ResultScreen } from '../play/ResultScreen.tsx';
import { DrawScreen } from '../play/Secret.tsx';
import { TopBar } from '../play/TopBar.tsx';
import { CenterPage, Spinner, TeamChip } from '../ui/kit.tsx';
import { RulesBody, RulesDialog } from '../ui/Rules.tsx';

export function PlayPage() {
  const [seat, setSeat] = useState<Seat | null>(loadSeat);
  if (!seat) return <JoinForm onJoin={setSeat} />;
  return (
    <Game
      key={seat.token}
      seat={seat}
      onLeave={() => {
        clearSeat();
        history.replaceState(null, '', `/play?code=${seat.code}`);
        setSeat(null);
      }}
    />
  );
}

function Game({ seat, onLeave }: { seat: Seat; onLeave: () => void }) {
  const { view, status, offset, send } = useLive<PlayerView, PlayerAction>('/play', seat.token);
  const [rules, setRules] = useState(false);
  useWakeLock(status === 'ok');

  if (status === 'denied') {
    return (
      <CenterPage>
        <div className="board-card p-7 text-center">
          <h1 className="font-sign text-[28px] leading-tight">접속이 끊겼습니다</h1>
          <p className="mt-3 text-[17px] leading-relaxed">다른 기기에서 같은 이름으로 들어왔거나, 선생님이 대기 명단에서 뺐습니다.</p>
          <button type="button" className="btn btn-go mt-6 w-full" onClick={onLeave}>
            다시 입장하기
          </button>
        </div>
      </CenterPage>
    );
  }

  if (!view) {
    return (
      <CenterPage>
        <div className="board-card p-7 text-center">
          {status === 'noRoom' ? (
            <>
              <h1 className="font-sign text-[28px] leading-tight">{seat.code}번 방이 없습니다</h1>
              <p className="mt-3 text-[17px] leading-relaxed">
                끝난 게임이거나 방이 닫혔습니다. 선생님이 게임을 되살리면 저절로 다시 연결됩니다.
              </p>
            </>
          ) : (
            <Spinner label={status === 'offline' ? '서버를 깨우고 있습니다. 1분쯤 걸릴 수 있습니다.' : '게임을 불러오고 있습니다.'} />
          )}
          <button type="button" className="btn btn-line mt-5 w-full" onClick={onLeave}>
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
        {status !== 'ok' && (
          <p role="alert" className="flex items-center justify-center gap-2 bg-alert px-4 py-2 text-center font-bold text-white">
            <WifiOff size={20} className="shrink-0" aria-hidden />
            {status === 'noRoom'
              ? '방이 닫혔습니다. 선생님이 게임을 되살리면 저절로 이어집니다.'
              : '연결이 끊겼습니다. 저절로 다시 연결하고 있습니다.'}
          </p>
        )}
        {phase === 'lobby' && (
          <Lobby
            view={view}
            onLeave={async () => {
              if (await send({ type: 'leave' })) onLeave();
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
      {rules && <RulesDialog settings={view.settings ?? ORIGINAL_SETTINGS} onClose={() => setRules(false)} />}
    </div>
  );
}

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
