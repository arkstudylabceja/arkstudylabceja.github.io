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

// 가입 승인 전(또는 거절된) 계정은 로그인 화면의 안내로 보낸다. 데이터는 DB 정책(035)이 따로 막는다.
if (!/\/(login|signup|reset-password)(\.html)?$/.test(location.pathname)) {
  sb.auth.getSession().then(async ({ data }) => {
    const uid = data && data.session && data.session.user.id;
    if (!uid) return;
    const { data: me } = await sb.from('profiles').select('account_status').eq('id', uid).single();
    if (me && (me.account_status === 'pending' || me.account_status === 'rejected')) {
      await sb.auth.signOut();
      location.replace('login.html?status=' + me.account_status);
    }
  });
}
