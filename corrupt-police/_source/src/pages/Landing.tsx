import { BookOpen } from 'lucide-react';
import { useState } from 'react';
import { ORIGINAL_SETTINGS } from '../../shared/rules.ts';
import { Board, type Token } from '../board/Board.tsx';
import { playLink, teacherLink } from '../lib/route.ts';
import { RulesDialog } from '../ui/Rules.tsx';

/** 첫 화면 그림에 놓는 말 */
const SCENE: Token[] = [
  { id: '1', name: '도둑?', station: '이태원', team: null },
  { id: '2', name: '레드팀', station: '약수', team: 'red' },
  { id: '3', name: '블루팀', station: '용산', team: 'blue' },
  { id: '4', name: '그린팀', station: '고속터미널', team: 'green' },
  { id: '5', name: '퍼플팀', station: '을지로3가', team: 'purple' },
];

function Exit({ number, href, title, children }: { number: number; href: string; title: string; children: string }) {
  return (
    <a
      href={href}
      className="group flex items-stretch overflow-hidden rounded-xl bg-white shadow-sign transition-transform hover:-translate-y-0.5"
    >
      <span className="font-sign grid w-[76px] shrink-0 place-items-center bg-exit text-[52px] leading-none sm:w-[92px] sm:text-[62px]">
        {number}
      </span>
      <span className="flex min-w-0 flex-col justify-center px-5 py-4">
        <span className="font-sign text-[27px] leading-tight sm:text-[31px]">{title}</span>
        <span className="mt-0.5 text-[16px] text-soft">{children}</span>
      </span>
      <span className="ml-auto grid place-items-center pr-5 text-[28px] font-bold transition-transform group-hover:translate-x-1" aria-hidden>
        →
      </span>
    </a>
  );
}

export function Landing() {
  const [rules, setRules] = useState(false);
  return (
    <main className="landing">
      <div className="tape-edge h-3 shrink-0" aria-hidden />

      <div className="landing-picture" aria-hidden inert>
        <div className="landing-map">
          <Board tokens={SCENE} routes={[{ id: 'r', stations: ['신용산', '삼각지', '녹사평', '이태원'], dashed: true }]} still tokenSize={15} />
        </div>
      </div>

      <div className="flex flex-col justify-center px-5 pt-2 pb-8 sm:px-10 lg:flex-1 lg:px-16 lg:pt-8">
        <div className="w-full max-w-[470px]">
          <h1 className="font-sign text-[clamp(60px,15vw,112px)] leading-[0.95]">
            부패 <br className="max-lg:hidden" />
            경찰
          </h1>
          <p className="mt-4 max-w-[24em] text-[17px] sm:text-[18px] leading-relaxed font-medium">
            지하철 노선도 위에서 도둑을 쫓는 추리 게임. 그런데 우리 팀 경찰 중에 도둑과 한패가 있을지도 모릅니다.
          </p>
          <nav className="mt-6 flex flex-col gap-3" aria-label="들어가기">
            <Exit number={1} href={playLink()} title="학생용">
              방 번호와 이름으로 입장
            </Exit>
            <Exit number={2} href={teacherLink()} title="교사용 (관리자)">
              방 만들기, 게임 진행
            </Exit>
          </nav>
          <button type="button" onClick={() => setRules(true)} className="btn btn-dark mt-5">
            <BookOpen size={20} aria-hidden /> 게임 규칙
          </button>
        </div>
      </div>

      <div className="tape shrink-0 py-2 text-[19px]" aria-hidden>
        <div className="flex gap-10 pl-6">
          {Array.from({ length: 32 }, (_, i) => (
            <span key={i}>{i % 2 ? '출입금지' : '수사 중'}</span>
          ))}
        </div>
      </div>

      {rules && <RulesDialog settings={ORIGINAL_SETTINGS} onClose={() => setRules(false)} />}
    </main>
  );
}
