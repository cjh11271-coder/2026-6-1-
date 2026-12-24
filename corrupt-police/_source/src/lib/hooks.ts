import { useEffect, useState } from 'react';

/** 일정 간격으로 바뀌는 현재 시각 */
export function useNow(active: boolean, everyMs = 250): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(t);
  }, [active, everyMs]);
  return now;
}

/** ms 넘게 계속될 때만 true. 잠깐 그런 것은 알리지 않으려고 쓴다. */
export function useLasting(on: boolean, ms: number): boolean {
  const [lasting, setLasting] = useState(false);
  useEffect(() => {
    if (!on) return;
    const t = setTimeout(() => setLasting(true), ms);
    return () => {
      clearTimeout(t);
      setLasting(false);
    };
  }, [on, ms]);
  return on && lasting;
}

/** 답이 올 때까지 단추를 잠가 두 번 눌리지 않게 한다 */
export function useBusy(): [boolean, (work: Promise<unknown>) => Promise<void>] {
  const [busy, setBusy] = useState(false);
  const run = async (work: Promise<unknown>) => {
    setBusy(true);
    try {
      await work;
    } finally {
      setBusy(false);
    }
  };
  return [busy, run];
}

/** 게임 중에 화면이 꺼지지 않게 한다 (지원하는 기기에서만) */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let done = false;
    const request = async () => {
      if (document.hidden || done) return;
      try {
        lock = await navigator.wakeLock.request('screen');
        if (done) void lock.release();
      } catch {
        /* 배터리 절약 모드 등에서는 거절될 수 있다 */
      }
    };
    void request();
    document.addEventListener('visibilitychange', request);
    return () => {
      done = true;
      document.removeEventListener('visibilitychange', request);
      void lock?.release().catch(() => undefined);
    };
  }, [active]);
}

/** 누르고 있는 동안만 true. 터치, 마우스, 키보드(스페이스·엔터) 모두 된다. */
export function usePress(): [boolean, React.HTMLAttributes<HTMLElement>] {
  const [pressed, setPressed] = useState(false);
  const up = () => setPressed(false);

  useEffect(() => {
    if (!pressed) return;
    window.addEventListener('blur', up);
    document.addEventListener('visibilitychange', up);
    return () => {
      window.removeEventListener('blur', up);
      document.removeEventListener('visibilitychange', up);
    };
  }, [pressed]);

  return [
    pressed,
    {
      onPointerDown: (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        setPressed(true);
      },
      onPointerUp: up,
      onPointerCancel: up,
      onLostPointerCapture: up,
      onKeyDown: (e) => {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          setPressed(true);
        }
      },
      onKeyUp: up,
      onBlur: up,
      onContextMenu: (e) => e.preventDefault(),
    },
  ];
}
