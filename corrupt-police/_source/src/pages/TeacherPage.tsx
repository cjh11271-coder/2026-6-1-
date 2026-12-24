import { ArrowLeft, DoorOpen, FolderOpen, Plus, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { closeRoom, createNewRoom, currentCode, deleteRoom, getDesk, importRoom, isBusy, listRooms, subscribeDesk } from '../../host/desk.ts';
import { loadRoom, type RoomInfo, type Saved } from '../../host/saved.ts';
import type { Phase } from '../../shared/types.ts';
import { messageOf } from '../lib/message.ts';
import { go, homeLink, teacherLink, type Route } from '../lib/route.ts';
import { Console } from '../teacher/Console.tsx';
import { readSaved } from '../teacher/file.ts';
import { checkPassword, isLoggedIn, login, logout } from '../teacher/login.ts';
import { Confirm } from '../ui/kit.tsx';
import { useToast } from '../ui/toast.tsx';

export function TeacherPage({ route: { room } }: { route: Route }) {
  const [inside, setInside] = useState(isLoggedIn);
  if (!inside) {
    return (
      <Login
        onLogin={() => {
          login();
          setInside(true);
        }}
      />
    );
  }
  const leave = () => {
    closeRoom();
    logout();
    go(teacherLink(), { replace: true });
    setInside(false);
  };
  if (room.length === 4) return <Console key={room} code={room} onExit={() => go(teacherLink())} onLogout={leave} />;
  return <Rooms onLogout={leave} />;
}

function Login({ onLogin }: { onLogin: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (await checkPassword(password)) return onLogin();
      await new Promise((r) => setTimeout(r, 1000)); // 여러 번 찍어 보기 어렵게 한다
      setError('비밀번호가 맞지 않습니다.');
      setPassword('');
    } catch (err) {
      setError(messageOf(err));
    }
    setBusy(false);
  };

  return (
    <main className="grid min-h-full place-items-center bg-tile p-5">
      <div className="w-full max-w-[400px]">
        <a href={homeLink()} className="mb-4 inline-flex min-h-11 items-center gap-1.5 font-bold text-soft hover:text-ink">
          <ArrowLeft size={20} aria-hidden /> 처음으로
        </a>
        <form onSubmit={submit} className="board-card overflow-hidden">
          <div className="tape-edge h-3" aria-hidden />
          <div className="space-y-4 p-6">
            <h1 className="font-sign text-[30px] leading-tight">교사용 (관리자)</h1>
            <div>
              <label htmlFor="teacher-password" className="mb-1.5 block font-bold">
                비밀번호
              </label>
              <input
                id="teacher-password"
                type="password"
                className="field h-14 text-center text-[24px] tracking-[0.2em]"
                autoComplete="current-password"
                required
                autoFocus
                value={password}
                readOnly={busy}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            {error && (
              <p role="alert" className="rounded-lg bg-alert/10 px-3 py-2.5 font-bold text-alert">
                {error}
              </p>
            )}
            <button type="submit" className="btn btn-go h-14 w-full text-[19px]" disabled={busy}>
              {busy ? '확인하는 중' : '들어가기'}
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}

const PHASE_NAME: Record<Phase, string> = {
  lobby: '입장 대기',
  draw: '신분 추첨',
  placeCops: '경찰 말 배치',
  placeThieves: '도둑 말 배치',
  thieves: '도둑 이동',
  cops: '경찰 행동',
  roundEnd: '라운드 끝',
  vote: '투표',
  result: '결과 발표',
};

const when = (t: number) =>
  new Date(t).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** 이 브라우저에 저장된 방 목록. 다른 창에서 진행 중인 방도 있으므로 가끔 다시 읽는다. */
function useRooms(): [RoomInfo[], () => void] {
  const [rooms, setRooms] = useState(listRooms);
  useEffect(() => {
    const t = setInterval(() => setRooms(listRooms()), 3000);
    return () => clearInterval(t);
  }, []);
  return [rooms, () => setRooms(listRooms())];
}

type Asking = { kind: 'remove'; room: RoomInfo } | { kind: 'replace'; saved: Saved } | { kind: 'switch'; then: () => void };

function Rooms({ onLogout }: { onLogout: () => void }) {
  const toast = useToast();
  const desk = useSyncExternalStore(subscribeDesk, getDesk);
  const running = desk.kind === 'open' ? desk.code : null;
  const [rooms, refresh] = useRooms();
  const [asking, setAsking] = useState<Asking | null>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const open = (code: string) => go(teacherLink(code));
  /** 진행 중인 게임이 있으면 멈춰도 되는지 먼저 묻는다 */
  const leaving = (code: string | null, then: () => void) => {
    if (isBusy() && currentCode() !== code) setAsking({ kind: 'switch', then });
    else then();
  };
  const create = async () => {
    setBusy(true);
    try {
      open(await createNewRoom());
    } catch (e) {
      toast(messageOf(e), 'bad');
      setBusy(false);
    }
  };
  const resume = (saved: Saved) => {
    importRoom(saved);
    open(saved.room.code);
  };
  const pickFile = async (picked: File | undefined) => {
    if (!picked) return;
    try {
      const saved = await readSaved(picked);
      leaving(null, () => (loadRoom(saved.room.code) ? setAsking({ kind: 'replace', saved }) : resume(saved)));
    } catch (e) {
      toast(messageOf(e), 'bad');
    }
  };

  return (
    <main className="mx-auto min-h-full max-w-3xl p-5 sm:py-10">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-sign text-[34px] leading-tight">게임 방</h1>
        <div className="flex gap-2">
          <a href={homeLink()} className="btn btn-line btn-small">
            처음으로
          </a>
          <button type="button" className="btn btn-line btn-small" onClick={() => leaving(null, onLogout)}>
            로그아웃
          </button>
        </div>
      </div>

      <button type="button" className="btn btn-go h-[76px] w-full text-[24px]" onClick={() => leaving(null, () => void create())} disabled={busy}>
        <Plus size={28} aria-hidden /> 새 방 만들기
      </button>

      {rooms.length > 0 ? (
        <ul className="mt-6 space-y-2.5">
          {rooms.map((r) => (
            <li key={r.code} className="board-card flex flex-wrap items-center gap-x-4 gap-y-2 p-3 pl-5">
              <span className="font-sign text-[30px] tabular-nums">{r.code}</span>
              <span className="min-w-0 flex-1 basis-[190px]">
                <b className="flex flex-wrap items-center gap-2">
                  {PHASE_NAME[r.phase]}
                  {r.round > 0 && ` · ${r.round}라운드`}
                  {running === r.code && <span className="rounded-md bg-ok px-2 py-0.5 text-[13.5px] text-white">진행 중</span>}
                </b>
                <span className="block text-[15px] text-soft">
                  {r.players}명, {when(r.savedAt)}에 저장
                </span>
              </span>
              <button type="button" className="btn btn-dark ml-auto" onClick={() => leaving(r.code, () => open(r.code))}>
                <DoorOpen size={20} aria-hidden /> {running === r.code ? '돌아가기' : r.phase === 'lobby' ? '열기' : '이어서 하기'}
              </button>
              <button
                type="button"
                className="grid size-12 place-items-center rounded-lg text-soft hover:bg-tile hover:text-alert"
                aria-label={`${r.code}번 방 지우기`}
                onClick={() => setAsking({ kind: 'remove', room: r })}
              >
                <Trash2 size={21} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-6 rounded-xl bg-white/60 px-5 py-8 text-center text-[17px] text-soft">
          열려 있는 방이 없습니다. 새 방을 만들면 학생들이 입장할 방 번호가 나옵니다.
        </p>
      )}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="min-w-0 flex-1 basis-[300px] text-[15.5px] leading-snug text-soft">
          방은 이 컴퓨터의 이 브라우저에 7일 동안 저장됩니다. 다른 컴퓨터에서 이어 하려면 저장 파일을 옮겨 여세요.
        </p>
        <input
          ref={file}
          type="file"
          accept=".json,application/json"
          className="sr-only"
          tabIndex={-1}
          aria-label="저장 파일"
          onChange={(e) => {
            void pickFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <button type="button" className="btn btn-line btn-small" onClick={() => file.current?.click()}>
          <FolderOpen size={19} aria-hidden /> 저장 파일 열기
        </button>
      </div>

      {asking?.kind === 'remove' && (
        <Confirm
          title={`${asking.room.code}번 방 지우기`}
          yes="지우기"
          danger
          onClose={() => setAsking(null)}
          onYes={() => {
            deleteRoom(asking.room.code);
            refresh();
          }}
        >
          학생 {asking.room.players}명이 들어 있는 방입니다. 지우면 게임을 이어 할 수 없습니다.
        </Confirm>
      )}
      {asking?.kind === 'replace' && (
        <Confirm title="저장 파일 열기" yes="파일의 게임으로 바꾸기" danger onClose={() => setAsking(null)} onYes={() => resume(asking.saved)}>
          {asking.saved.room.code}번 방이 이 브라우저에 이미 있습니다. {when(asking.saved.savedAt)}에 저장한 파일의 내용으로 바꿉니다.
        </Confirm>
      )}
      {asking?.kind === 'switch' && (
        <Confirm title={`${running ?? ''}번 방이 진행 중입니다`} yes="멈추고 계속하기" onClose={() => setAsking(null)} onYes={asking.then}>
          계속하면 {running}번 방의 게임이 멈춥니다. 나중에 이 목록에서 다시 열면 이어서 할 수 있습니다.
        </Confirm>
      )}
    </main>
  );
}
