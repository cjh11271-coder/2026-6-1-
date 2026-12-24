/** 저장소가 막힌 브라우저(시크릿 창 등)에서도 멈추지 않게 감싼 저장 함수 */
function wrap(get: () => Storage) {
  return {
    get<T>(key: string): T | null {
      try {
        const raw = get().getItem(key);
        return raw === null ? null : (JSON.parse(raw) as T);
      } catch {
        return null;
      }
    },
    set(key: string, value: unknown): boolean {
      try {
        get().setItem(key, JSON.stringify(value));
        return true;
      } catch {
        return false;
      }
    },
    remove(key: string): void {
      try {
        get().removeItem(key);
      } catch {
        /* 저장소를 쓸 수 없으면 지울 것도 없다 */
      }
    },
  };
}

/** 브라우저를 닫아도 남는 저장소 */
export const local = wrap(() => localStorage);
/** 탭마다 따로 쓰는 저장소 */
export const tab = wrap(() => sessionStorage);
