import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { teamName } from '../../shared/rules.ts';
import type { PublicView, TeamId } from '../../shared/types.ts';
import { clock } from '../lib/derive.ts';
import { useNow } from '../lib/hooks.ts';

const TEAM_BG: Record<TeamId, string> = {
  red: 'bg-team-red',
  blue: 'bg-team-blue',
  green: 'bg-team-green',
  purple: 'bg-team-purple',
};
export const teamBg = (team: TeamId): string => TEAM_BG[team];

export function TeamChip({ team, className = '' }: { team: TeamId; className?: string }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-[0.86em] font-bold text-white ${TEAM_BG[team]} ${className}`}
    >
      {teamName(team)}
    </span>
  );
}

/** 남은 시간(밀리초). 제한 시간이 없는 단계면 null */
export function useTimeLeft(view: PublicView, offset: number): number | null {
  const now = useNow(view.endsAt !== null);
  if (view.pausedLeft !== null) return view.pausedLeft;
  if (view.endsAt === null) return null;
  return Math.max(0, view.endsAt - (now + offset));
}

export function Timer({ view, offset, className = '' }: { view: PublicView; offset: number; className?: string }) {
  const left = useTimeLeft(view, offset);
  if (left === null) return null;
  const hurry = left <= 10_000 && !view.paused;
  return (
    <span
      role="timer"
      aria-label={`남은 시간 ${clock(left)}`}
      className={`font-sign shrink-0 rounded-md px-2.5 leading-none whitespace-nowrap tabular-nums ${hurry ? 'bg-alert text-white' : 'text-exit'} ${className}`}
    >
      {clock(left)}
    </span>
  );
}

/** 화면 위에 뜨는 창 */
export function Modal({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className={`m-auto max-h-[min(92dvh,900px)] w-[calc(100vw-24px)] overflow-hidden rounded-xl bg-paper p-0 text-ink shadow-sign backdrop:bg-ink/60 ${
        wide ? 'max-w-3xl' : 'max-w-lg'
      }`}
    >
      <div className="flex max-h-[min(92dvh,900px)] flex-col">
        <header className="flex items-center justify-between gap-3 bg-ink py-2 pr-2 pl-5 text-white">
          <h2 className="font-sign text-[22px]">{title}</h2>
          <button type="button" onClick={onClose} aria-label="닫기" className="grid size-11 place-items-center rounded-lg hover:bg-white/15">
            <X />
          </button>
        </header>
        <div className="min-h-0 overflow-y-auto overscroll-contain p-5">{children}</div>
      </div>
    </dialog>
  );
}

/** 되돌릴 수 없는 일을 하기 전에 한 번 더 묻는 창 */
export function Confirm({
  title,
  children,
  yes,
  onYes,
  onClose,
  danger = false,
}: {
  title: string;
  children: ReactNode;
  yes: string;
  onYes: () => void;
  onClose: () => void;
  danger?: boolean;
}) {
  return (
    <Modal title={title} onClose={onClose}>
      <div className="text-[17px] leading-relaxed">{children}</div>
      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <button type="button" className="btn btn-line" onClick={onClose}>
          취소
        </button>
        <button
          type="button"
          className={`btn ${danger ? 'btn-alert' : 'btn-go'}`}
          onClick={() => {
            onClose();
            onYes();
          }}
        >
          {yes}
        </button>
      </div>
    </Modal>
  );
}

/** 가운데에 한 장만 놓는 화면 */
export function CenterPage({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-full place-items-center p-5">
      <div className="w-full max-w-md">{children}</div>
    </main>
  );
}

export function Spinner({ label }: { label: string }) {
  return (
    <div className="flex flex-col items-center gap-4 py-10 text-center" role="status">
      <span className="size-10 animate-spin rounded-full border-[5px] border-edge border-t-ink" aria-hidden />
      <p className="text-[17px] font-medium text-soft">{label}</p>
    </div>
  );
}
