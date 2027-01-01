// 학부모가 자녀 계정(이메일 없이 아이디로 로그인)을 만드는 서버 함수.
// 브라우저에서는 service_role 키를 쓸 수 없어서, 서버에서 학부모를 확인한 뒤 대신 만들어준다.
import { createClient } from "npm:@supabase/supabase-js@2";

// 이 값은 supabase-client.js 의 CHILD_EMAIL_DOMAIN 과 같아야 한다.
const CHILD_EMAIL_DOMAIN = "child.arkstudylab.invalid";
const MAX_CHILDREN = 5;
const ALLOWED_ORIGINS = ["https://arkstudylabceja.github.io", "http://localhost:5500"];

function corsHeaders(req: Request) {
  const origin = req.headers.get("origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function reply(req: Request, status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return reply(req, 405, { error: "허용되지 않은 요청입니다." });

  const url = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: userData, error: userError } = await admin.auth.getUser(token);
  if (userError || !userData?.user) return reply(req, 401, { error: "로그인이 필요합니다." });

  const { data: parent, error: parentError } = await admin
    .from("profiles")
    .select("id, email, role, account_status, course_completed")
    .eq("id", userData.user.id)
    .single();
  if (parentError || !parent) return reply(req, 403, { error: "프로필을 확인할 수 없습니다." });
  if (parent.role !== "parent" || parent.account_status !== "active") {
    return reply(req, 403, { error: "학부모 계정만 자녀 계정을 만들 수 있습니다." });
  }
  if (!parent.course_completed) {
    return reply(req, 403, { error: "학부모 강의를 수강 완료한 뒤에 자녀 계정을 만들 수 있습니다." });
  }

  let body: { name?: string; loginId?: string; password?: string; consent?: boolean };
  try { body = await req.json(); } catch { return reply(req, 400, { error: "요청 내용을 읽을 수 없습니다." }); }

  const name = String(body.name ?? "").trim();
  const loginId = String(body.loginId ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");

  if (body.consent !== true) return reply(req, 400, { error: "개인정보처리방침과 서비스 이용안내 동의를 확인해주세요." });
  if (name.length < 1 || name.length > 30) return reply(req, 400, { error: "자녀 이름은 1~30자로 입력해주세요." });
  if (!/^[a-z0-9_]{4,20}$/.test(loginId)) {
    return reply(req, 400, { error: "아이디는 영문 소문자, 숫자, 밑줄(_)만 써서 4~20자로 만들어주세요." });
  }
  if (password.length < 8 || password.length > 72) return reply(req, 400, { error: "비밀번호는 8자 이상으로 입력해주세요." });

  const { count, error: countError } = await admin
    .from("profiles")
    .select("id", { count: "exact", head: true })
    .eq("role", "student")
    .eq("parent_email", parent.email);
  if (countError) return reply(req, 500, { error: "자녀 계정 수를 확인하지 못했습니다." });
  if ((count ?? 0) >= MAX_CHILDREN) {
    return reply(req, 400, { error: `자녀 계정은 최대 ${MAX_CHILDREN}개까지 만들 수 있어요. 더 필요하면 선생님께 문의해주세요.` });
  }

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email: `${loginId}@${CHILD_EMAIL_DOMAIN}`,
    password,
    email_confirm: true,
    user_metadata: { role: "student", name, parent_email: parent.email, login_id: loginId },
  });
  if (createError || !created?.user) {
    const message = String(createError?.message ?? "");
    if (/already|registered|exists/i.test(message)) {
      return reply(req, 409, { error: "이미 사용 중인 아이디예요. 다른 아이디를 입력해주세요." });
    }
    console.error("createUser failed:", message);
    return reply(req, 500, { error: "자녀 계정을 만들지 못했습니다. 잠시 후 다시 시도해주세요." });
  }

  const childId = created.user.id;
  const { data: updated, error: consentError } = await admin
    .from("profiles")
    // 승인된 학부모가 만든 자녀 계정은 가입 승인 대기 없이 바로 이용한다.
    .update({ guardian_consent_at: new Date().toISOString(), guardian_consent_by: parent.id, account_status: "active" })
    .eq("id", childId)
    .select("id");
  if (consentError || !updated || updated.length === 0) {
    console.error("consent update failed:", consentError?.message);
    await admin.auth.admin.deleteUser(childId);
    return reply(req, 500, { error: "자녀 계정 승인 처리에 실패해 계정을 만들지 않았습니다. 다시 시도해주세요." });
  }

  return reply(req, 200, { child_id: childId, name, login_id: loginId });
});
