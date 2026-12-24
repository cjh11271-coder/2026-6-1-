/**
 * 교사용 비밀번호를 바꾼다. 비밀번호는 적어 두지 않고, 되돌릴 수 없는 해시만 src/teacher/password.ts 에 남긴다.
 *
 *   TEACHER_PASSWORD=새비밀번호 npm run password
 *
 * 그다음 npm run build 를 해야 화면에 반영된다.
 */
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const password = process.env.TEACHER_PASSWORD?.trim();
if (!password) {
  console.error('TEACHER_PASSWORD 에 새 비밀번호를 넣어 실행하세요.');
  process.exit(1);
}

const iterations = 600_000;
const salt = randomBytes(16);
const hash = pbkdf2Sync(password, salt, iterations, 32, 'sha256');

writeFileSync(
  new URL('../src/teacher/password.ts', import.meta.url),
  `/** 교사용 비밀번호의 해시. scripts/password.mjs 로 만든다. 저장소가 공개되어 있으므로 비밀번호를 그대로 적지 않는다. */
export const PASSWORD = {
  salt: '${salt.toString('base64')}',
  iterations: ${iterations},
  hash: '${hash.toString('base64')}',
};
`,
);
console.log('비밀번호를 바꿨습니다. npm run build 를 하면 화면에 반영됩니다.');
