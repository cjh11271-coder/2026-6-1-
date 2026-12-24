import type { ReactNode } from 'react';
import { ClueShape, PieceShape } from '../board/Board.tsx';

const Shape = ({ children }: { children: ReactNode }) => (
  <svg width={34} height={34} viewBox="-17 -17 34 34" className="shrink-0" aria-hidden>
    {children}
  </svg>
);

/** 노선도에 나오는 표시 설명 */
export function Legend({ side }: { side: 'cop' | 'thief' | 'all' }) {
  const rows: [ReactNode, string][] = [];
  if (side !== 'cop') {
    rows.push(
      [<PieceShape taken={false} />, '숨겨진 피스'],
      [<PieceShape taken />, '이미 가져간 피스'],
      [
        <>
          <circle r={9} fill="#fff" stroke="#16181d" strokeWidth={3.5} />
          <circle r={4.5} fill="#16181d" />
        </>,
        '도둑이 지나간 역 (조사하면 단서가 나옴)',
      ],
    );
  }
  if (side !== 'thief') {
    rows.push(
      [<ClueShape mark={{ state: 'yes', round: 3, shared: false }} />, '단서 있음. 숫자는 처음 나온 라운드'],
      [<ClueShape mark={{ state: 'no', round: 3, shared: false }} />, '단서 없음. 숫자는 마지막으로 조사한 라운드'],
      [<ClueShape mark={{ state: 'conflict', round: 3, shared: false }} />, '있음과 없음이 엇갈림'],
    );
  }
  rows.push(
    [<ClueShape mark={{ state: 'yes', round: 3, shared: true }} />, '모든 팀에 공지된 단서'],
    [
      <path d="M-8-8L8 8M8-8L-8 8" stroke="var(--color-alert)" strokeWidth={4.5} strokeLinecap="round" />,
      '이번 라운드에 체포에 실패한 역',
    ],
  );
  return (
    <ul className="space-y-1">
      {rows.map(([shape, text]) => (
        <li key={text} className="flex items-center gap-2.5 text-[15.5px] leading-snug">
          <Shape>{shape}</Shape>
          {text}
        </li>
      ))}
    </ul>
  );
}
