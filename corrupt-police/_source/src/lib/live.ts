import { useCallback, useEffect, useRef, useState } from 'react';
import type { Snapshot } from '../../shared/types.ts';
import { api, ApiError, messageOf } from './api.ts';
import { useToast } from '../ui/toast.tsx';

/**
 * connecting: 첫 응답을 기다리는 중
 * ok: 정상
 * offline: 서버에 닿지 않음 (자동으로 다시 시도)
 * noRoom: 방이 없음 (선생님이 되살릴 수 있으므로 계속 확인)
 * denied: 접속 정보가 더 이상 맞지 않음
 */
export type LiveStatus = 'connecting' | 'ok' | 'offline' | 'noRoom' | 'denied';

export interface Live<V, A> {
  view: V | null;
  online: readonly string[];
  status: LiveStatus;
  /** 서버 시각 - 내 시각 (밀리초) */
  offset: number;
  /** 행동을 보낸다. 성공하면 true, 실패하면 이유를 알림으로 띄우고 false */
  send(action: A): Promise<boolean>;
}

const POLL_MS = 1000;

/** 1초마다 서버에 바뀐 것이 있는지 물어 화면을 최신으로 유지한다 */
export function useLive<V, A = never>(path: string, token?: string): Live<V, A> {
  const toast = useToast();
  const [view, setView] = useState<V | null>(null);
  const [online, setOnline] = useState<readonly string[]>([]);
  const [status, setStatus] = useState<LiveStatus>('connecting');
  const [offset, setOffset] = useState(0);
  const version = useRef(-1);
  const bestTrip = useRef(Infinity);

  const receive = useCallback((snap: Snapshot<V>, sentAt: number) => {
    const got = Date.now();
    // 가장 빨리 다녀온 응답으로 시계를 맞춘다
    const trip = got - sentAt;
    if (trip <= bestTrip.current) {
      bestTrip.current = trip;
      setOffset(snap.now - (sentAt + trip / 2));
    }
    if (snap.online) setOnline((prev) => (prev.join() === snap.online!.join() ? prev : snap.online!));
    // 늦게 도착한 옛 응답은 버린다
    if (snap.view && snap.version > version.current) {
      version.current = snap.version;
      setView(snap.view);
    }
    setStatus('ok');
  }, []);

  useEffect(() => {
    version.current = -1;
    bestTrip.current = Infinity;
    setView(null);
    setStatus('connecting');

    let stopped = false;
    let busy = false;
    let fails = 0;
    let timer: ReturnType<typeof setTimeout>;

    const poll = async () => {
      if (stopped || busy) return;
      busy = true;
      clearTimeout(timer);
      const sentAt = Date.now();
      try {
        const snap = await api<Snapshot<V>>(`${path}?v=${version.current}`, { token });
        if (stopped) return;
        receive(snap, sentAt);
        fails = 0;
      } catch (e) {
        if (stopped) return;
        fails++;
        const code = e instanceof ApiError ? e.code : undefined;
        if (code === 'NO_SEAT' || code === 'NO_LOGIN') {
          setStatus('denied');
          stopped = true;
          return;
        }
        if (code === 'NO_ROOM') setStatus('noRoom');
        else if (fails >= 2) setStatus('offline');
      } finally {
        busy = false;
      }
      timer = setTimeout(poll, document.hidden ? 4000 : fails ? 2000 : POLL_MS);
    };

    void poll();
    const wake = () => {
      if (!document.hidden) void poll();
    };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
    };
  }, [path, token, receive]);

  const send = useCallback(
    async (action: A) => {
      const sentAt = Date.now();
      try {
        receive(await api<Snapshot<V>>(path, { token, body: action }), sentAt);
        return true;
      } catch (e) {
        toast(messageOf(e), 'bad');
        return false;
      }
    },
    [path, token, receive, toast],
  );

  return { view, online, status, offset, send };
}
