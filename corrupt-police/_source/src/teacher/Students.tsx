import { Check, ExternalLink, KeyRound, Pencil, SkipForward, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { NAME_MAX } from '../../shared/rules.ts';
import type { PublicPlayer, TeacherAction, TeacherView } from '../../shared/types.ts';
import { api, messageOf } from '../lib/api.ts';
import { ActionsLeft } from '../play/panes.tsx';
import { Modal, TeamChip } from '../ui/kit.tsx';
import { useToast } from '../ui/toast.tsx';
import { nextStep } from './NextStep.tsx';

type Send = (a: TeacherAction) => Promise<boolean>;

export function OnlineDot({ on }: { on: boolean }) {
  return (
    <span
      className={`size-3 shrink-0 rounded-full ${on ? 'bg-ok' : 'border-2 border-alert bg-white'}`}
      title={on ? '접속 중' : '접속 끊김'}
      role="img"
      aria-label={on ? '접속 중' : '접속 끊김'}
    />
  );
}

/** 학생 한 명을 눌렀을 때 뜨는 관리 창 */
export function StudentDialog({
  view,
  player: p,
  online,
  token,
  send,
  onClose,
}: {
  view: TeacherView;
  player: PublicPlayer;
  online: boolean;
  token: string;
  send: Send;
  onClose: () => void;
}) {
  const toast = useToast();
  const [name, setName] = useState(p.name);
  const canSkip = nextStep(view)?.waiting.some((x) => x.id === p.id) && ['placeCops', 'placeThieves', 'thieves', 'cops'].includes(view.phase);
  const open = Boolean(view.rejoinOpen[p.id]);

  const rename = async (e: FormEvent) => {
    e.preventDefault();
    if (await send({ type: 'rename', id: p.id, name })) toast('이름을 바꿨습니다.');
  };
  const openScreen = async () => {
    // 누른 순간에 창을 열어 두어야 팝업 차단에 걸리지 않는다
    const w = window.open('about:blank', '_blank');
    try {
      const { token: seat } = await api<{ token: string }>(`/teacher/rooms/${view.code}/seat`, { token, body: { id: p.id } });
      if (w) w.location.href = `/play#seat=${seat}`;
      else toast('새 창이 막혀 있습니다. 브라우저에서 팝업을 허용해 주세요.', 'bad');
    } catch (e) {
      w?.close();
      toast(messageOf(e), 'bad');
    }
  };

  return (
    <Modal title={p.name} onClose={onClose}>
      <p className="flex flex-wrap items-center gap-2 text-[16.5px]">
        <OnlineDot on={online} /> {p.bot ? '연습용 봇' : online ? '접속 중' : '접속이 끊겨 있음'}
        {p.team && <TeamChip team={p.team} />}
        {p.isThief && <span className="rounded-md bg-ink px-2 py-0.5 text-[14px] font-bold text-exit">도둑</span>}
      </p>

      <div className="mt-5 grid gap-2.5">
        {canSkip && (
          <button
            type="button"
            className="btn btn-dark w-full justify-start"
            onClick={() => {
              void send({ type: 'skip', id: p.id });
              onClose();
            }}
          >
            <SkipForward size={20} aria-hidden /> 이 학생 차례 넘기기
          </button>
        )}
        <button type="button" className="btn btn-line w-full justify-start" onClick={() => void openScreen()}>
          <ExternalLink size={20} aria-hidden /> 새 창에서 이 학생 화면 열기
        </button>
        {p.isThief && !p.arrested && (
          <p className="-mt-1 text-[15px] leading-snug text-soft">
            도둑의 화면에는 피스의 위치가 나옵니다. 지금 화면이 TV에 나가고 있으면 열지 마세요.
          </p>
        )}
        {!p.bot && (
          <div>
            <button
              type="button"
              aria-pressed={open}
              className={`btn w-full justify-start ${open ? 'btn-go' : 'btn-line'}`}
              onClick={() => void send({ type: 'allowRejoin', id: p.id })}
            >
              <KeyRound size={20} aria-hidden /> {open ? '재입장을 기다리는 중 (누르면 취소)' : '다른 기기로 재입장 허용'}
            </button>
            <p className="mt-1.5 text-[15px] leading-snug text-soft">
              허용하면 새 기기에서 방 번호와 ‘{p.name}’을 적고 들어와 하던 게임을 이어서 합니다.
            </p>
          </div>
        )}
        {view.phase === 'lobby' && (
          <button
            type="button"
            className="btn btn-line w-full justify-start text-alert"
            onClick={() => {
              void send({ type: 'kick', id: p.id });
              onClose();
            }}
          >
            <Trash2 size={20} aria-hidden /> 명단에서 빼기
          </button>
        )}
      </div>

      <form onSubmit={rename} className="mt-5 border-t border-edge pt-4">
        <label htmlFor="student-name" className="mb-1.5 block font-bold">
          이름 바꾸기
        </label>
        <div className="flex gap-2">
          <input id="student-name" className="field" maxLength={NAME_MAX} value={name} onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="btn btn-line shrink-0" disabled={!name.trim() || name.trim() === p.name}>
            <Pencil size={18} aria-hidden /> 저장
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** 게임 중 학생 목록. 누르면 관리 창이 뜬다. */
export function StudentTable({
  view,
  online,
  onPick,
  className = 'space-y-1.5',
}: {
  view: TeacherView;
  online: readonly string[];
  onPick: (id: string) => void;
  className?: string;
}) {
  const waiting = new Set(nextStep(view)?.waiting.map((p) => p.id));
  /** 이 단계에서 할 일이 있는 학생인지 */
  const hasTask = (p: PublicPlayer) => {
    if (view.phase === 'draw') return true;
    if (view.phase === 'placeCops' || view.phase === 'vote') return !p.isThief;
    return (view.phase === 'placeThieves' || view.phase === 'thieves') && p.isThief && !p.arrested;
  };
  const order = (p: PublicPlayer) => (p.isThief ? -1 : ['red', 'blue', 'green', 'purple'].indexOf(p.team ?? ''));
  const players = [...view.players].sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name, 'ko'));
  return (
    <ul className={className}>
      {players.map((p) => (
        <li key={p.id}>
          <button
            type="button"
            onClick={() => onPick(p.id)}
            className="flex min-h-11 w-full items-center gap-2 rounded-lg bg-white px-3 text-left text-[15.5px] hover:bg-exit/25"
          >
            <OnlineDot on={online.includes(p.id)} />
            <b>{p.name}</b>
            {p.team && <TeamChip team={p.team} />}
            {p.isThief && (
              <span className="rounded-md bg-ink px-2 py-0.5 text-[13.5px] font-bold text-exit">{p.arrested ? '체포됨' : '도둑'}</span>
            )}
            <span className="ml-auto flex items-center gap-2 text-soft">
              {p.pos}
              {view.phase === 'cops' && p.team && <ActionsLeft left={p.actionsLeft} total={view.settings.actionsPerCop} />}
              {hasTask(p) &&
                (waiting.has(p.id) ? (
                  <span className="font-bold text-alert">아직</span>
                ) : (
                  <Check size={18} className="text-ok" aria-label="마침" />
                ))}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
