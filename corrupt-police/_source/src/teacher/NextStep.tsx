import { ArrowRight } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { composition, teamName } from '../../shared/rules.ts';
import type { PublicPlayer, TeacherAction, TeacherView } from '../../shared/types.ts';
import { Confirm } from '../ui/kit.tsx';

export interface Step {
  label: string;
  /** 아직 할 일을 마치지 않은 학생. 있으면 넘어가기 전에 한 번 더 묻는다 */
  waiting: PublicPlayer[];
  /** 그 학생들이 어떻게 처리되는지 */
  effect: string;
  blocked?: string | null;
}

/** 지금 단계에서 다음으로 넘어가는 단추에 쓸 내용 */
export function nextStep(view: TeacherView): Step | null {
  const { players, phase, settings, secret } = view;
  const isCop = (p: PublicPlayer) => secret.roles[p.id] !== 'thief';
  switch (phase) {
    case 'lobby':
      return { label: '신분 추첨하기', waiting: [], effect: '', blocked: composition(players.length, settings).error };
    case 'draw':
      return {
        label: '도둑을 공개하고 시작하기',
        waiting: players.filter((p) => !p.done),
        effect: '신분은 게임 중에도 볼 수 있으니 넘어가도 괜찮습니다.',
      };
    case 'placeCops':
      return {
        label: '경찰 말 배치 끝내기',
        waiting: players.filter((p) => isCop(p) && !p.done),
        effect: '골라 둔 역이 있으면 그 역에, 없으면 무작위로 놓입니다.',
      };
    case 'placeThieves':
      return {
        label: '도둑 말 배치 끝내기',
        waiting: players.filter((p) => !isCop(p) && !p.done),
        effect: '골라 둔 역이 있으면 그 역에, 없으면 무작위로 놓입니다.',
      };
    case 'thieves':
      return {
        label: '도둑 이동 끝내기',
        waiting: players.filter((p) => !isCop(p) && !p.arrested && !p.done),
        effect: '골라 둔 길이 있으면 그 길로 움직이고, 없으면 제자리에 있습니다.',
      };
    case 'cops':
      return {
        label: view.activeTeams.length === 1 ? `${teamName(view.activeTeams[0])} 행동 끝내기` : '경찰 행동 끝내기',
        waiting: players.filter((p) => p.team && view.activeTeams.includes(p.team) && !p.done),
        effect: '남은 행동은 사라집니다.',
      };
    case 'roundEnd':
      return { label: `${view.round + 1}라운드 시작하기`, waiting: [], effect: '' };
    case 'vote':
      return {
        label: '투표 마감하기',
        waiting: players.filter((p) => isCop(p) && !p.done),
        effect: '투표하지 않은 표는 세지 않습니다.',
      };
    case 'result': {
      const { step, steps } = view.result!;
      if (step >= steps) return null;
      const teams = steps - 1;
      return { label: step < teams ? `${teamName(TEAM_ORDER[step])} 결과 공개하기` : '피스 정산 공개하기', waiting: [], effect: '' };
    }
  }
}
const TEAM_ORDER = ['red', 'blue', 'green', 'purple'] as const;

export function NextStepButton({
  view,
  send,
  children,
}: {
  view: TeacherView;
  send: (a: TeacherAction) => Promise<boolean>;
  children?: ReactNode;
}) {
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const step = nextStep(view);
  if (!step) return null;

  const go = async () => {
    setBusy(true);
    await send({ type: 'advance', key: view.phaseKey });
    setBusy(false);
  };
  const names = step.waiting.map((p) => p.name).join(', ');

  return (
    <div>
      <button
        type="button"
        className="btn btn-go h-16 w-full text-[20px]"
        disabled={busy || Boolean(step.blocked)}
        onClick={() => (step.waiting.length ? setAsking(view.phaseKey) : void go())}
      >
        {step.label} <ArrowRight size={24} aria-hidden />
      </button>
      {step.blocked && <p className="mt-2 font-bold text-alert">{step.blocked}</p>}
      {step.waiting.length > 0 && (
        <p className="mt-2 text-[15.5px] leading-snug">
          <b>기다리는 학생 {step.waiting.length}명:</b> {names}
        </p>
      )}
      {children}
      {asking === view.phaseKey && (
        <Confirm title={step.label} yes="넘어가기" onClose={() => setAsking(null)} onYes={() => void go()}>
          {step.waiting.length ? (
            <>
              <p>
                아직 {step.waiting.length}명이 끝내지 않았습니다: <b>{names}</b>
              </p>
              <p className="mt-2">{step.effect}</p>
            </>
          ) : (
            <p>이제 모두 끝냈습니다.</p>
          )}
        </Confirm>
      )}
    </div>
  );
}
