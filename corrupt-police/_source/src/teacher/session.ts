import { api } from '../lib/api.ts';
import { local, tab } from '../lib/storage.ts';

const LOGIN_KEY = 'corrupt-police.teacher';
const BACKUP_PREFIX = 'corrupt-police.backup.';
const BACKUP_INDEX = 'corrupt-police.backups';
const KEEP = 3;

/** 로그인은 이 탭에서만 유지된다. 탭을 닫으면 다시 비밀번호를 넣어야 한다. */
export const loadLogin = (): string | null => tab.get<string>(LOGIN_KEY);
export const saveLogin = (token: string): void => void tab.set(LOGIN_KEY, token);
export const clearLogin = (): void => tab.remove(LOGIN_KEY);

export interface BackupInfo {
  code: string;
  round: number;
  players: number;
  savedAt: number;
}

export const listBackups = (): BackupInfo[] => local.get<BackupInfo[]>(BACKUP_INDEX) ?? [];

export function dropBackup(code: string): void {
  local.remove(BACKUP_PREFIX + code);
  local.set(BACKUP_INDEX, listBackups().filter((b) => b.code !== code));
}

/** 서버가 꺼져도 이어 할 수 있도록 지금 게임을 이 브라우저에 맡겨 둔다 */
export async function backup(token: string, code: string): Promise<void> {
  const room = await api<{ round: number; players: unknown[] }>(`/teacher/rooms/${code}/backup`, { token });
  const info: BackupInfo = { code, round: room.round, players: room.players.length, savedAt: Date.now() };
  const others = listBackups().filter((b) => b.code !== code);
  for (const old of others.slice(KEEP - 1)) local.remove(BACKUP_PREFIX + old.code);
  if (local.set(BACKUP_PREFIX + code, room)) local.set(BACKUP_INDEX, [info, ...others.slice(0, KEEP - 1)]);
}

export async function restore(token: string, code: string): Promise<void> {
  const room = local.get(BACKUP_PREFIX + code);
  if (!room) throw new Error('이 브라우저에 저장된 게임이 없습니다.');
  await api('/teacher/restore', { token, body: room });
}
