import { IdCard, Radio } from 'lucide-react';
import { useEffect, useState, type HTMLAttributes } from 'react';
import type { PlayerAction, PlayerView } from '../../shared/types.ts';
import { nameOf } from '../lib/derive.ts';
import { usePress } from '../lib/hooks.ts';
import { TeamChip } from '../ui/kit.tsx';

/** 누르고 있을 때 보이는 신분증 앞면 */
function SecretContent({ view }: { view: PlayerView }) {
  const { me, radio } = view;
  const teamOf = (id: string) => view.players.find((p) => p.id === id)?.team ?? null;
  const partners = me.allies.filter((a) => a.role === 'thief');
  const corrupt = me.allies.filter((a) => a.role === 'corrupt');

  const people = (list: typeof me.allies) =>
    list.map((a) => (
      <span key={a.id} className="mr-3 inline-flex items-center gap-1.5 font-bold">
        {nameOf(view, a.id)}
        {teamOf(a.id) && <TeamChip team={teamOf(a.id)!} />}
      </span>
    ));

  const title = { thief: '도둑', corrupt: '부패 경찰', police: '일반 경찰' }[me.role!];

  return (
    <div className={`min-h-[252px] px-5 py-4 text-white ${me.role === 'thief' ? 'bg-ink' : 'bg-navy'}`}>
      <div className="flex items-center gap-2 text-[15px] font-bold">
        {me.name}
        {me.team && <TeamChip team={me.team} />}
      </div>
      <p className={`font-sign mt-1 text-[40px] leading-tight ${me.role === 'police' ? 'text-white' : 'text-exit'}`}>{title}</p>

      <div className="mt-2 space-y-2 text-[16px] leading-relaxed">
        {me.role === 'police' && (
          <p>도둑을 찾아 체포하세요. 우리 팀에 부패 경찰이 숨어 있을 수도 있습니다. 팀원이 하는 말을 그대로 믿지는 마세요.</p>
        )}

        {me.role === 'corrupt' && (
          <>
            <p>경찰인 척하며 도둑을 도우세요. 내가 체포를 시도하면 언제나 ‘체포 실패’로 나옵니다.</p>
            {corrupt.length > 0 && <p>다른 부패 경찰: {people(corrupt)}</p>}
            {radio ? (
              <div className="rounded-lg bg-white/12 px-3 py-2">
                <p className="flex items-center gap-1.5 font-bold text-exit">
                  <Radio size={18} aria-hidden /> {radio.round}라운드 무전
                </p>
                {radio.spots.map((s) => (
                  <p key={s.id}>
                    {nameOf(view, s.id)}: <b>{s.station}</b>
                  </p>
                ))}
              </div>
            ) : (
              <p>도둑이 움직일 때마다 도둑의 위치가 무전으로 들어옵니다.</p>
            )}
          </>
        )}

        {me.role === 'thief' && (
          <>
            {partners.length > 0 && <p>다른 도둑: {people(partners)}</p>}
            {corrupt.length > 0 && <p>부패 경찰: {people(corrupt)}</p>}
            <p>
              게임이 끝나면 훔친 피스의 절반을 부패 경찰에게 상납합니다. 부패 경찰이 모두 들키면 상납하지 않습니다.
            </p>
          </>
        )}
      </div>
    </div>
  );
}

/** 게임 화면 아래에 늘 있는 신분증. 누르고 있는 동안만 위로 펼쳐진다. */
export function SecretCard({
  view,
  pressed,
  bind,
}: {
  view: PlayerView;
  pressed: boolean;
  bind: HTMLAttributes<HTMLElement>;
}) {
  // 무전을 들으려는 부패 경찰만 누르면 티가 나므로, 경찰이면 누구에게나 라운드마다 똑같이 누르라고 한다
  const [checked, setChecked] = useState(0);
  const copTurn = view.phase === 'cops' && view.me.role !== 'thief';
  useEffect(() => {
    if (pressed && copTurn) setChecked(view.round);
  }, [pressed, copTurn, view.round]);
  const nudge = copTurn && checked < view.round;

  return (
    <div className="relative z-10 shrink-0">
      {pressed && (
        <div className="absolute inset-x-0 bottom-full overflow-hidden rounded-t-xl shadow-sign">
          <SecretContent view={view} />
        </div>
      )}
      <button
        type="button"
        {...bind}
        className={`press flex min-h-[60px] w-full items-center gap-3 px-4 text-left text-white ${pressed ? 'bg-black' : 'bg-ink'}`}
      >
        <IdCard size={26} aria-hidden />
        <span className="font-sign text-[20px]">내 신분</span>
        <span className={`ml-auto text-[14.5px] ${nudge ? 'font-bold text-exit' : 'font-medium text-white/80'}`}>
          {nudge ? '경찰 모두 한 번씩 누르기' : '누르고 있으면 보입니다'}
        </span>
      </button>
    </div>
  );
}

/** 추첨 직후: 신분을 확인하는 화면 */
export function DrawScreen({ view, send }: { view: PlayerView; send: (a: PlayerAction) => Promise<boolean> }) {
  const [pressed, bind] = usePress();
  const { me } = view;

  // 스치듯 눌린 것은 확인한 것으로 치지 않는다
  useEffect(() => {
    if (!pressed || me.sawCard) return;
    const t = setTimeout(() => void send({ type: 'sawCard' }), 500);
    return () => clearTimeout(t);
  }, [pressed, me.sawCard, send]);

  const seen = view.players.filter((p) => p.done).length;

  return (
    <main className="grid min-h-0 flex-1 place-items-center overflow-y-auto p-5">
      <div className="w-full max-w-[420px]">
        <h1 className="font-sign text-center text-[30px] leading-tight">신분을 확인하세요</h1>
        <p className="mt-2 text-center text-[16.5px]">다른 사람이 보지 못하게 가리고, 카드를 꾹 누르세요.</p>
        <button
          type="button"
          {...bind}
          aria-label="신분 카드. 누르고 있으면 보입니다"
          className="press mt-6 block w-full overflow-hidden rounded-xl text-left shadow-sign"
        >
          {pressed ? (
            <div className="grid min-h-[320px] items-stretch [&>div]:pt-7">
              <SecretContent view={view} />
            </div>
          ) : (
            <span className="flex min-h-[320px] flex-col items-center justify-center gap-4 bg-ink text-white">
              <span className="grid size-24 place-items-center rounded-full border-[3px] border-white/40">
                <IdCard size={48} aria-hidden />
              </span>
              <span className="font-sign text-[24px]">꾹 누르고 있기</span>
              <span className="text-[15px] text-white/75">손을 떼면 바로 가려집니다</span>
            </span>
          )}
        </button>
        <p className="mt-5 text-center text-[16.5px] font-bold" role="status">
          {me.sawCard ? '확인했습니다. 선생님이 시작할 때까지 기다리세요.' : '아직 확인하지 않았습니다.'}
        </p>
        <p className="mt-1 text-center text-soft">
          {view.players.length}명 중 {seen}명 확인
        </p>
      </div>
    </main>
  );
}
