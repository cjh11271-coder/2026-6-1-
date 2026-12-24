import { ArrowLeft, DoorOpen, History, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Phase } from '../../shared/types.ts';
import { api, ApiError, messageOf } from '../lib/api.ts';
import { Console } from '../teacher/Console.tsx';
import { clearLogin, dropBackup, listBackups, loadLogin, restore, saveLogin, type BackupInfo } from '../teacher/session.ts';
import { Confirm, Spinner } from '../ui/kit.tsx';
import { useToast } from '../ui/toast.tsx';

export function TeacherPage() {
  const [token, setToken] = useState(loadLogin);
  const [code, setCode] = useState(() => new URLSearchParams(location.search).get('room'));

  const open = (next: string | null) => {
    history.replaceState(null, '', next ? `/teacher?room=${next}` : '/teacher');
    setCode(next);
  };
  const logout = useCallback(() => {
    clearLogin();
    setToken(null);
  }, []);

  if (!token) {
    return (
      <Login
        onLogin={(t) => {
          saveLogin(t);
          setToken(t);
        }}
      />
    );
  }
  if (code) return <Console key={code} token={token} code={code} onExit={() => open(null)} onLogout={logout} />;
  return <Rooms token={token} onOpen={open} onLogout={logout} />;
}

function Login({ onLogin }: { onLogin: (token: string) => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      // 무료 서버는 쉬고 있다가 깨어나는 데 1분쯤 걸릴 수 있다
      onLogin((await api<{ token: string }>('/login', { body: { password }, timeoutMs: 90_000 })).token);
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
      if (err instanceof ApiError) setPassword('');
    }
  };

  return (
    <main className="grid min-h-full place-items-center bg-tile p-5">
      <div className="w-full max-w-[400px]">
        <a href="/" className="mb-4 inline-flex min-h-11 items-center gap-1.5 font-bold text-soft hover:text-ink">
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

interface RoomInfo {
  code: string;
  phase: Phase;
  round: number;
  players: number;
  createdAt: number;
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

function Rooms({ token, onOpen, onLogout }: { token: string; onOpen: (code: string) => void; onLogout: () => void }) {
  const toast = useToast();
  const [rooms, setRooms] = useState<RoomInfo[] | null>(null);
  const [backups, setBackups] = useState<BackupInfo[]>(listBackups);
  const [removing, setRemoving] = useState<RoomInfo | null>(null);
  const [busy, setBusy] = useState(false);

  const fail = useCallback(
    (e: unknown) => {
      if (e instanceof ApiError && e.code === 'NO_LOGIN') onLogout();
      else toast(messageOf(e), 'bad');
    },
    [onLogout, toast],
  );
  const load = useCallback(
    () => api<RoomInfo[]>('/teacher/rooms', { token, timeoutMs: 90_000 }).then(setRooms).catch(fail),
    [token, fail],
  );
  useEffect(() => void load(), [load]);

  const create = async () => {
    setBusy(true);
    try {
      onOpen((await api<{ code: string }>('/teacher/rooms', { token, body: {} })).code);
    } catch (e) {
      fail(e);
      setBusy(false);
    }
  };
  const revive = async (code: string) => {
    try {
      await restore(token, code);
      onOpen(code);
    } catch (e) {
      fail(e);
    }
  };
  const remove = async (code: string) => {
    try {
      await api(`/teacher/rooms/${code}`, { token, method: 'DELETE' });
      dropBackup(code);
      setBackups(listBackups());
    } catch (e) {
      fail(e);
    }
    void load();
  };

  const lost = backups.filter((b) => rooms && !rooms.some((r) => r.code === b.code));

  return (
    <main className="mx-auto min-h-full max-w-3xl p-5 sm:py-10">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-sign text-[34px] leading-tight">게임 방</h1>
        <div className="flex gap-2">
          <a href="/" className="btn btn-line btn-small">
            처음으로
          </a>
          <button
            type="button"
            className="btn btn-line btn-small"
            onClick={() => {
              void api('/teacher/logout', { token, body: {} }).catch(() => undefined);
              onLogout();
            }}
          >
            로그아웃
          </button>
        </div>
      </div>

      <button type="button" className="btn btn-go h-[76px] w-full text-[24px]" onClick={create} disabled={busy}>
        <Plus size={28} aria-hidden /> 새 방 만들기
      </button>

      {!rooms && <Spinner label="방을 불러오고 있습니다. 서버가 쉬고 있었다면 1분쯤 걸릴 수 있습니다." />}

      {rooms && rooms.length > 0 && (
        <ul className="mt-6 space-y-2.5">
          {rooms.map((r) => (
            <li key={r.code} className="board-card flex flex-wrap items-center gap-x-4 gap-y-2 p-3 pl-5">
              <span className="font-sign text-[30px] tabular-nums">{r.code}</span>
              <span className="min-w-0 flex-1">
                <b>
                  {PHASE_NAME[r.phase]}
                  {r.round > 0 && ` · ${r.round}라운드`}
                </b>
                <span className="block text-[15px] text-soft">
                  {r.players}명, {when(r.createdAt)}에 만듦
                </span>
              </span>
              <button type="button" className="btn btn-dark" onClick={() => onOpen(r.code)}>
                <DoorOpen size={20} aria-hidden /> 열기
              </button>
              <button
                type="button"
                className="grid size-12 place-items-center rounded-lg text-soft hover:bg-tile hover:text-alert"
                aria-label={`${r.code}번 방 지우기`}
                onClick={() => setRemoving(r)}
              >
                <Trash2 size={21} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {rooms?.length === 0 && !lost.length && (
        <p className="mt-6 rounded-xl bg-white/60 px-5 py-8 text-center text-[17px] text-soft">
          열려 있는 방이 없습니다. 새 방을 만들면 학생들이 입장할 방 번호가 나옵니다.
        </p>
      )}

      {lost.length > 0 && (
        <section className="mt-8">
          <h2 className="font-sign text-[22px]">이 컴퓨터에 남아 있는 게임</h2>
          <p className="mt-1 text-soft">서버가 꺼져서 사라진 게임을 마지막으로 저장된 때부터 이어서 할 수 있습니다.</p>
          <ul className="mt-3 space-y-2.5">
            {lost.map((b) => (
              <li key={b.code} className="board-card flex flex-wrap items-center gap-x-4 gap-y-2 p-3 pl-5">
                <span className="font-sign text-[26px] tabular-nums">{b.code}</span>
                <span className="min-w-0 flex-1 text-[15.5px]">
                  {b.round > 0 ? `${b.round}라운드, ` : ''}
                  {b.players}명
                  <span className="block text-soft">{when(b.savedAt)}에 저장</span>
                </span>
                <button type="button" className="btn btn-line" onClick={() => void revive(b.code)}>
                  <History size={20} aria-hidden /> 되살리기
                </button>
                <button
                  type="button"
                  className="grid size-12 place-items-center rounded-lg text-soft hover:bg-tile hover:text-alert"
                  aria-label={`저장된 ${b.code}번 게임 지우기`}
                  onClick={() => {
                    dropBackup(b.code);
                    setBackups(listBackups());
                  }}
                >
                  <Trash2 size={21} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {removing && (
        <Confirm title={`${removing.code}번 방 지우기`} yes="지우기" danger onClose={() => setRemoving(null)} onYes={() => void remove(removing.code)}>
          학생 {removing.players}명이 들어 있는 방입니다. 지우면 게임을 이어 할 수 없습니다.
        </Confirm>
      )}
    </main>
  );
}
