/**
 * 교사용 메뉴의 비밀번호.
 *
 * 화면을 가리는 문일 뿐이다. 게임의 비밀(신분, 위치)은 방을 만든 선생님의 브라우저에만 있으므로,
 * 누가 이 문을 지나더라도 다른 선생님이 진행하는 게임은 볼 수 없다.
 */
import { fromBase64, toBase64 } from '../../net/crypto.ts';
import { tab } from '../lib/storage.ts';
import { PASSWORD } from './password.ts';

const KEY = 'corrupt-police.teacher';

export async function checkPassword(text: string): Promise<boolean> {
  const raw = new TextEncoder().encode(text.trim());
  const key = await crypto.subtle.importKey('raw', raw, 'PBKDF2', false, ['deriveBits']);
  const how = { name: 'PBKDF2', hash: 'SHA-256', salt: fromBase64(PASSWORD.salt), iterations: PASSWORD.iterations };
  return toBase64(new Uint8Array(await crypto.subtle.deriveBits(how, key, 256))) === PASSWORD.hash;
}

/** 로그인은 이 탭에서만 유지된다. 탭을 닫거나 비밀번호가 바뀌면 다시 넣어야 한다. */
export const isLoggedIn = (): boolean => tab.get(KEY) === PASSWORD.hash;
export const login = (): void => void tab.set(KEY, PASSWORD.hash);
export const logout = (): void => tab.remove(KEY);
