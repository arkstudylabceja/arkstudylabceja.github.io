// ARK STUDY LAB - Supabase 연결 설정
// (이 값들은 브라우저에 노출되어도 안전한 공개 키입니다)
const SUPABASE_URL = "https://ffzwgqqggwnhxigkjsum.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_3qapTyE--7G3G3flR_D9jQ_45eztl_-";

const sb = supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

// 이메일이 없는 자녀 계정: 아이디를 내부용 주소(아이디@도메인)로 바꿔서 로그인한다.
// 이 도메인은 supabase/functions/*/index.ts 의 CHILD_EMAIL_DOMAIN 과 항상 같아야 한다.
const CHILD_EMAIL_DOMAIN = "child.arkstudylab.invalid";
function childIdToEmail(id) {
  return String(id || '').trim().toLowerCase() + '@' + CHILD_EMAIL_DOMAIN;
}
function childIdFromEmail(email) {
  const suffix = '@' + CHILD_EMAIL_DOMAIN;
  const value = String(email || '');
  return value.toLowerCase().endsWith(suffix) ? value.slice(0, value.length - suffix.length) : null;
}
