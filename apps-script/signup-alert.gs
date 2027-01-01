/**
 * ARK STUDY LAB - 새 가입 알림 메일 (Google Apps Script)
 *
 * 하는 일: 10분마다 새 가입 신청이 있는지 확인해, 있으면 대표에게 메일을 보냅니다.
 * 메일에는 대기 인원수만 담고, 누가 신청했는지는 관리자 화면에서 확인합니다.
 * 메일을 보냈는지는 관리자 화면 "가입 승인 대기"에 표시됩니다.
 *
 * 설치 (한 번만):
 *   1) script.google.com → 새 프로젝트
 *   2) 원래 있던 글을 지우고 이 파일 전체를 붙여넣기 → 저장
 *   3) 위쪽 함수 목록에서 setupSignupAlert 선택 → 실행 → 권한 승인
 *   4) "알림이 켜졌어요" 메일이 오면 끝
 */

const ALERT_TO = 'chose1212@naver.com';   // 알림 받을 주소
const SUPABASE_URL = 'https://ffzwgqqggwnhxigkjsum.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_3qapTyE--7G3G3flR_D9jQ_45eztl_-';   // 홈페이지에 이미 공개된 값
const ADMIN_URL = 'https://arkstudylabceja.github.io/admin.html';

// 처음 한 번 실행: 10분마다 확인하도록 예약하고, 시험 메일을 보냅니다.
function setupSignupAlert() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'checkNewSignups')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('checkNewSignups').timeBased().everyMinutes(10).create();
  fetchSignupInfo_();   // 연결이 안 되면 여기서 오류가 나서 바로 알 수 있어요
  MailApp.sendEmail(ALERT_TO, '[ARK STUDY LAB] 새 가입 알림이 켜졌어요',
    '앞으로 새 가입 신청이 들어오면 10분 안에 이 주소로 알려 드립니다.\n\n관리자 화면: ' + ADMIN_URL);
  checkNewSignups();
}

// 예약 실행: 지난번 이후 새 신청이 있을 때만 메일을 보냅니다.
function checkNewSignups() {
  const props = PropertiesService.getScriptProperties();
  const seen = props.getProperty('lastSignup');
  const info = fetchSignupInfo_(seen);
  if (!info || !info.pending_count || !info.latest_at) return;
  if (seen && new Date(info.latest_at).getTime() <= new Date(seen).getTime()) return;
  MailApp.sendEmail(ALERT_TO, '[ARK STUDY LAB] 새 가입 신청이 있어요 (대기 ' + info.pending_count + '명)',
    '승인을 기다리는 가입 신청이 ' + info.pending_count + '건 있습니다.\n' +
    '관리자 화면의 "가입 승인 대기"에서 확인해 주세요.\n\n' + ADMIN_URL);
  props.setProperty('lastSignup', info.latest_at);   // 메일을 보낸 뒤에 기록 (실패하면 다음에 다시)
  fetchSignupInfo_(info.latest_at);                  // 관리자 화면에 "보냄"으로 표시
}

// mailedUntil: 이 시각까지의 신청은 알림 메일을 보냈다고 서버에 알려 줍니다.
function fetchSignupInfo_(mailedUntil) {
  const res = UrlFetchApp.fetch(SUPABASE_URL + '/rest/v1/rpc/signup_alert_info', {
    method: 'post',
    contentType: 'application/json',
    headers: { apikey: SUPABASE_PUBLISHABLE_KEY },
    payload: JSON.stringify({ p_mailed_until: mailedUntil || null }),
    muteHttpExceptions: true
  });
  if (res.getResponseCode() >= 300) throw new Error('확인 실패 ' + res.getResponseCode() + ': ' + res.getContentText());
  return JSON.parse(res.getContentText())[0];
}
