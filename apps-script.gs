/**
 * 인구 카드 저장용 구글 Apps Script
 * 학생이 쓴 내용을 이 스프레드시트의 '인구카드' 시트에 저장하고 불러옵니다.
 * 사용 방법은 '선생님용_저장_설정_안내.md'를 보세요.
 */
const SHEET_NAME = '인구카드';
const HEADER = ['키', '번호', '이름', '나라', '마지막 저장', 'savedAt', '데이터'];
const CHUNK = 40000; // 셀 하나에 5만 자까지 들어가므로 나눠서 저장

function sheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.appendRow(HEADER);
    sh.setFrozenRows(1);
  }
  return sh;
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// 키(번호_이름)로 행 번호 찾기. 없으면 0
function findRow_(sh, key) {
  const last = sh.getLastRow();
  if (last < 2) return 0;
  const keys = sh.getRange(2, 1, last - 1, 1).getValues();
  for (let i = 0; i < keys.length; i++) if (String(keys[i][0]) === key) return i + 2;
  return 0;
}

// 앞에 ' 를 붙이면 '='로 시작해도 수식이 아닌 글자로 저장됨
const text_ = v => "'" + String(v == null ? '' : v);

function doGet(e) {
  try {
    const key = String((e.parameter && e.parameter.key) || '').slice(0, 100);
    if ((e.parameter && e.parameter.action) !== 'load' || !key) return out_({ ok: false, error: 'bad request' });
    const sh = sheet_();
    const row = findRow_(sh, key);
    if (!row) return out_({ ok: true, data: null });
    const lastCol = sh.getLastColumn();
    const vals = sh.getRange(row, 1, 1, lastCol).getValues()[0];
    const json = vals.slice(6).join('');
    return out_({ ok: true, savedAt: Number(vals[5]) || 0, data: json ? JSON.parse(json) : null });
  } catch (err) {
    return out_({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    const b = JSON.parse(e.postData.contents);
    if (b.action !== 'save' || !b.key || !b.data) return out_({ ok: false, error: 'bad request' });
    const key = String(b.key).slice(0, 100);
    const sh = sheet_();
    let row = findRow_(sh, key);
    const savedAt = Number(b.savedAt) || Date.now();
    if (row) {
      const old = Number(sh.getRange(row, 6).getValue()) || 0;
      if (old > savedAt) return out_({ ok: true, skipped: true }); // 더 최근 저장본이 있으면 덮어쓰지 않음
    } else {
      row = sh.getLastRow() + 1;
    }
    const json = JSON.stringify(b.data);
    const chunks = [];
    for (let i = 0; i < json.length; i += CHUNK) chunks.push(text_(json.slice(i, i + CHUNK)));
    const lastCol = sh.getLastColumn();
    if (lastCol > 6) sh.getRange(row, 7, 1, lastCol - 6).clearContent();
    const values = [text_(key), text_(b.num), text_(b.name), text_(b.country), new Date(savedAt), savedAt].concat(chunks);
    sh.getRange(row, 1, 1, values.length).setValues([values]);
    return out_({ ok: true });
  } catch (err) {
    return out_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}
