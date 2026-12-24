/** 화면에 보여 줄 오류 문구 */
export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : '알 수 없는 문제가 생겼습니다.');
