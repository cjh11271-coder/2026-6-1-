import { parseSaved, type Saved } from '../../host/saved.ts';

/** 게임을 파일로 내려받는다. 다른 컴퓨터에서 이어 하거나 만일에 대비할 때 쓴다. */
export function download(saved: Saved): void {
  const { code, round } = saved.room;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(saved)], { type: 'application/json' }));
  a.download = `부패경찰_${code}${round ? `_${round}라운드` : ''}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

export const readSaved = async (file: File): Promise<Saved> => parseSaved(await file.text());
