import type { LinkStatus } from '../../net/device.ts';

/** 게임 중에 연결이 끊겼을 때 화면 위에 띄우는 말 */
export const BROKEN: Partial<Record<LinkStatus, string>> = {
  noHost: '선생님 화면과 연결이 끊겼습니다. 저절로 다시 연결하고 있습니다.',
  noRelay: '인터넷 연결이 끊겼습니다. 저절로 다시 연결하고 있습니다.',
  closed: '선생님이 방을 닫았습니다.',
  outdated: '화면이 예전 것입니다. 새로 고쳐 주세요.',
};

/** 선생님이 화면을 새로 고칠 때처럼 잠깐 끊긴 것은 알리지 않는다 */
export const BROKEN_MS = 2000;
