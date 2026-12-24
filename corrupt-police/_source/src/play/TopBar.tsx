import { BookOpen } from 'lucide-react';
import type { PublicView } from '../../shared/types.ts';
import { phaseTitle } from '../lib/derive.ts';
import { Timer } from '../ui/kit.tsx';

/** 역 안내판처럼 검은 띠로 된 위쪽 막대 */
export function TopBar({
  view,
  offset,
  who,
  myTurn,
  onRules,
}: {
  view: PublicView;
  offset: number;
  who: React.ReactNode;
  /** 우리 팀이 행동할 차례인지 */
  myTurn: boolean;
  onRules: () => void;
}) {
  return (
    <header className="flex min-h-[58px] items-center gap-2 bg-ink px-2 text-white min-[420px]:gap-3 min-[420px]:px-4">
      {view.round > 0 && (
        <span className="font-sign grid shrink-0 place-items-center rounded-md bg-exit px-2 py-1 text-[17px] leading-tight text-ink tabular-nums min-[420px]:px-2.5 min-[420px]:text-[20px]">
          <span className="sr-only">라운드 </span>
          {view.round}/{view.settings.rounds}
        </span>
      )}
      <div className="min-w-0 flex-1 leading-tight">
        <h1 className={`font-sign truncate text-[20px] ${myTurn ? 'text-exit' : ''}`}>{myTurn ? '우리 팀 차례' : phaseTitle(view)}</h1>
        <p className="mt-0.5 flex items-center gap-1.5 truncate text-[14px]">{who}</p>
      </div>
      <Timer view={view} offset={offset} className="px-1.5 py-1.5 text-[24px] min-[420px]:px-2.5 min-[420px]:text-[30px]" />
      <button type="button" onClick={onRules} aria-label="게임 규칙" title="게임 규칙" className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-white/15">
        <BookOpen size={23} />
      </button>
    </header>
  );
}
