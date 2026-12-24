import { formatPieces } from '../../shared/rules.ts';
import type { PlayerView } from '../../shared/types.ts';
import { LieList, OverBanner, PieceSummary, Replay, RoleChip, ScoreList, VerdictCard } from '../ui/Result.tsx';

export function ResultScreen({ view }: { view: PlayerView }) {
  const { verdicts, final, steps } = view.result!;
  const mine = final?.scores.find((s) => s.id === view.me.id);
  return (
    <main className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-5xl space-y-5 p-4 pb-10 sm:p-6">
        <OverBanner view={view} />

        {mine && (
          <section className="rounded-xl bg-exit px-5 py-5 text-center shadow-sign">
            <p className="flex items-center justify-center gap-2 text-[17px] font-bold">
              {view.me.name} <RoleChip role={mine.role} />
            </p>
            <p className="font-sign mt-1 text-[58px] leading-none">피스 {formatPieces(mine.pieces)}개</p>
            <p className="mt-2 text-[16px] text-balance">{mine.notes.length ? mine.notes.join('. ') : '받은 피스가 없습니다'}</p>
          </section>
        )}

        {!final && (
          <p className="text-center text-[18px] font-bold" role="status">
            {verdicts.length === 0
              ? '투표가 모두 끝났습니다. 선생님 화면을 보세요.'
              : verdicts.length === steps - 1
                ? '이제 피스를 나눕니다. 선생님 화면을 보세요.'
                : '다음 팀의 결과를 기다리세요.'}
          </p>
        )}

        {final && (
          <section>
            <h2 className="font-sign mb-2 text-[24px]">모두의 결과</h2>
            <PieceSummary view={view} final={final} />
            <ScoreList view={view} final={final} meId={view.me.id} className="mt-3 rounded-xl bg-white shadow-sign md:columns-2 md:gap-0 md:[column-rule:1px_solid_var(--color-edge)]" />
          </section>
        )}

        {verdicts.length > 0 && (
          <section>
            {final && <h2 className="font-sign mb-2 text-[24px]">팀별 투표</h2>}
            <div className="grid items-start gap-4 md:grid-cols-2">
              {(final ? verdicts : [...verdicts].reverse()).map((v) => (
                <VerdictCard key={v.team} view={view} verdict={v} />
              ))}
            </div>
          </section>
        )}

        {final && (
          <>
            <section>
              <h2 className="font-sign mb-2 text-[24px]">도둑의 이동 경로</h2>
              <div className="h-[min(70dvh,640px)] overflow-hidden rounded-xl shadow-sign">
                <Replay view={view} final={final} />
              </div>
            </section>
            <section>
              <h2 className="font-sign mb-2 text-[24px]">거짓 보고</h2>
              <LieList view={view} final={final} />
            </section>
          </>
        )}
      </div>
    </main>
  );
}
