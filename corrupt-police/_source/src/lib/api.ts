/** 서버가 이유를 알려 준 실패 */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

/** 서버에 닿지 못한 실패. 잠시 뒤 다시 하면 될 수 있다. */
export class OfflineError extends Error {
  constructor() {
    super('서버에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 해 주세요.');
  }
}

interface Options {
  method?: 'GET' | 'POST' | 'DELETE';
  body?: unknown;
  token?: string;
  timeoutMs?: number;
}

export async function api<T>(path: string, opt: Options = {}): Promise<T> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), opt.timeoutMs ?? 12_000);
  const headers: Record<string, string> = {};
  if (opt.body !== undefined) headers['content-type'] = 'application/json';
  if (opt.token) headers.authorization = `Bearer ${opt.token}`;
  try {
    const res = await fetch(`/api${path}`, {
      method: opt.method ?? (opt.body === undefined ? 'GET' : 'POST'),
      headers,
      body: opt.body === undefined ? undefined : JSON.stringify(opt.body),
      cache: 'no-store',
      signal: stop.signal,
    });
    const data = await res.json();
    if (!res.ok) throw new ApiError(data.error ?? '요청을 처리하지 못했습니다.', res.status, data.code);
    return data as T;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    // 연결 실패, 시간 초과, 서버가 켜지는 중이라 JSON 이 아닌 화면이 온 경우
    throw new OfflineError();
  } finally {
    clearTimeout(timer);
  }
}

export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : '알 수 없는 문제가 생겼습니다.');
