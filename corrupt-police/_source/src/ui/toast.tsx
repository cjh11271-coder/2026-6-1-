import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';

type Tone = 'good' | 'bad';
type ShowToast = (text: string, tone?: Tone) => void;

const ToastContext = createContext<ShowToast>(() => undefined);

export const useToast = (): ShowToast => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<{ id: number; text: string; tone: Tone }[]>([]);
  const nextId = useRef(1);

  const show = useCallback<ShowToast>((text, tone = 'good') => {
    const id = nextId.current++;
    // 같은 알림이 여러 겹 쌓이지 않게 한다
    setItems((list) => [...list.filter((x) => x.text !== text), { id, text, tone }].slice(-3));
    setTimeout(() => setItems((list) => list.filter((x) => x.id !== id)), tone === 'bad' ? 5000 : 3000);
  }, []);

  const value = useMemo(() => show, [show]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        className="pointer-events-none fixed inset-x-0 top-3 z-50 flex flex-col items-center gap-2 px-4"
        role="status"
        aria-live="polite"
      >
        {items.map((x) => (
          <p
            key={x.id}
            className={`pop-in max-w-xl rounded-lg px-4 py-3 text-center text-[16px] font-bold text-white shadow-sign ${
              x.tone === 'bad' ? 'bg-alert' : 'bg-ink'
            }`}
          >
            {x.text}
          </p>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
