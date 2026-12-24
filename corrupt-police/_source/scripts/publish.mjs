/**
 * 만든 화면(dist)을 한 단계 위 corrupt-police 폴더로 옮긴다. GitHub Pages 가 그 폴더를 그대로 보여 준다.
 * 이 스크립트가 만든 것만 지우고 바꾸므로, 그 폴더에 있는 다른 파일은 그대로 남는다.
 */
import { cpSync, readdirSync, rmSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

const here = resolve(import.meta.dirname, '..');
const dist = join(here, 'dist');
const site = resolve(here, '..');
const MADE = ['assets', 'fonts', 'icon.svg', 'index.html'];

if (basename(here) !== '_source') throw new Error(`예상하지 못한 폴더입니다: ${here}`);

const names = readdirSync(dist).sort();
if (names.join() !== MADE.join()) throw new Error(`예상하지 못한 파일이 만들어졌습니다: ${names.join(', ')}`);

const files = readdirSync(dist, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
// GitHub Pages 는 _ 나 . 으로 시작하는 파일을 보여 주지 않는다
const hidden = files.filter((f) => /^[_.]/.test(f.name));
if (hidden.length) throw new Error(`GitHub Pages 에서 열리지 않는 이름입니다: ${hidden.map((f) => f.name).join(', ')}`);

for (const name of MADE) {
  rmSync(join(site, name), { recursive: true, force: true });
  cpSync(join(dist, name), join(site, name), { recursive: true });
}
console.log(`${site} 에 파일 ${files.length}개를 넣었습니다.`);
