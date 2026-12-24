import { Search } from 'lucide-react';
import { useId, useMemo, useState, type ReactNode } from 'react';
import { LINE_BY_ID, station, STATION_IDS, type StationId } from '../../shared/board.ts';
import { LineDot } from '../board/Board.tsx';
import { arrowTo, linesBetween } from '../board/geometry.ts';

/** 지금 역과 옆 역들을 역명판처럼 늘어놓고 하나를 고르게 한다 */
export function StationOptions({
  from,
  options,
  selected,
  onPick,
  note,
  hereLabel,
}: {
  from: StationId;
  /** 옆 역들 */
  options: readonly StationId[];
  selected: StationId | null;
  onPick: (id: StationId) => void;
  /** 역 이름 옆에 붙일 표시 */
  note?: (id: StationId) => ReactNode;
  /** 지금 역도 고를 수 있으면 그 설명. 없으면 지금 역은 고르지 못한다 */
  hereLabel?: string;
}) {
  return (
    <div className="space-y-2" role="group" aria-label="역 고르기">
      {hereLabel && (
        <button
          type="button"
          aria-pressed={selected === from}
          onClick={() => onPick(from)}
          className={`relative block w-full overflow-hidden rounded-lg border-2 px-3 pt-2 pb-4 text-center ${
            selected === from ? 'border-ink bg-exit' : 'border-edge bg-white hover:border-ink/50'
          }`}
        >
          <span className="block text-[14px] font-bold text-soft">{hereLabel}</span>
          <span className="flex items-center justify-center gap-2">
            {station(from).lines.map((l) => (
              <LineDot key={l} line={l} size={20} />
            ))}
            <span className="font-sign text-[24px] leading-tight">{from}</span>
            {note?.(from)}
          </span>
          <LineBand lines={station(from).lines} />
        </button>
      )}
      <div className="grid grid-cols-2 gap-2">
        {options.map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={selected === id}
            onClick={() => onPick(id)}
            className={`flex min-h-[52px] items-center gap-2 rounded-lg border-2 px-2.5 text-left ${
              selected === id ? 'border-ink bg-exit' : 'border-edge bg-white hover:border-ink/50'
            }`}
          >
            <span className="w-5 shrink-0 text-center text-[19px] font-bold" aria-hidden>
              {arrowTo(from, id)}
            </span>
            <span className="min-w-0 flex-1 text-[16px] leading-tight font-bold">{id}</span>
            {note?.(id)}
            <span className="flex shrink-0 gap-0.5">
              {linesBetween(from, id).map((l) => (
                <LineDot key={l} line={l} size={17} />
              ))}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** 역명판 아래쪽의 노선 색 띠 */
export function LineBand({ lines }: { lines: readonly string[] }) {
  return (
    <span className="absolute inset-x-0 bottom-0 flex h-[7px]" aria-hidden>
      {lines.map((l) => (
        <span key={l} className="flex-1" style={{ background: LINE_BY_ID.get(l)!.color }} />
      ))}
    </span>
  );
}

/** 이름으로 역 찾기 */
export function StationSearch({ onPick }: { onPick: (id: StationId) => void }) {
  const [text, setText] = useState('');
  const id = useId();
  const found = useMemo(() => {
    const q = text.trim().replace(/역$/, '');
    if (!q) return [];
    return STATION_IDS.filter((s) => s.includes(q) || s.includes(text.trim()))
      .sort((a, b) => Number(b.startsWith(q)) - Number(a.startsWith(q)) || a.localeCompare(b, 'ko'))
      .slice(0, 8);
  }, [text]);

  const choose = (s: StationId) => {
    setText('');
    onPick(s);
  };

  return (
    <div>
      <label htmlFor={id} className="sr-only">
        역 이름으로 찾기
      </label>
      <div className="relative">
        <Search size={20} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-soft" aria-hidden />
        <input
          id={id}
          className="field pl-10"
          placeholder="역 이름으로 찾기"
          autoComplete="off"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && found[0]) {
              e.preventDefault();
              choose(found[0]);
            }
          }}
        />
      </div>
      {text.trim() && (
        <div className="mt-2 flex flex-wrap gap-2">
          {found.map((s) => (
            <button key={s} type="button" className="btn btn-line btn-small" onClick={() => choose(s)}>
              {station(s).lines.map((l) => (
                <LineDot key={l} line={l} size={17} />
              ))}
              {s}
            </button>
          ))}
          {!found.length && <p className="py-2 text-soft">이 노선도에는 없는 역입니다.</p>}
        </div>
      )}
    </div>
  );
}
