import { useEffect, useState } from 'react';
import { api } from './api.ts';
import { local } from './storage.ts';

const KEY = 'corrupt-police.site';
const isLocalhost = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);

/**
 * 학생 기기가 접속할 주소.
 * 선생님 컴퓨터에서 직접 켜서 localhost 로 보고 있으면, 학생은 그 주소로 들어올 수 없으므로
 * 같은 와이파이에서 통하는 주소를 서버에 물어본다. 후보가 여럿이면 고른 것을 기억하고,
 * 다른 창에 띄운 TV 화면도 따라 바뀐다.
 */
export function useSite(): { sites: string[]; site: string; choose: (site: string) => void } {
  const [sites, setSites] = useState<string[]>([location.origin]);
  const [chosen, setChosen] = useState(() => local.get<string>(KEY));

  useEffect(() => {
    if (!isLocalhost) return;
    api<{ lan: string[] }>('/info')
      .then(({ lan }) => lan.length && setSites(lan))
      .catch(() => undefined);
    const follow = () => setChosen(local.get<string>(KEY));
    window.addEventListener('storage', follow);
    return () => window.removeEventListener('storage', follow);
  }, []);

  return {
    sites,
    site: chosen && sites.includes(chosen) ? chosen : sites[0],
    choose(site) {
      local.set(KEY, site);
      setChosen(site);
    },
  };
}

export const joinUrl = (site: string, code: string): string => `${site}/play?code=${code}`;
/** 화면에 적어 줄 때는 http:// 를 뺀다 */
export const plainSite = (site: string): string => site.replace(/^https?:\/\//, '');
