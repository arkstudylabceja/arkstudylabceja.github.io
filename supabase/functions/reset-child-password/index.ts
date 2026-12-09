// 아이디로 로그인하는 자녀가 비밀번호를 잊었을 때, 연결된 학부모가 새 비밀번호를 정해주는 서버 함수.
// (이메일이 없는 계정이라 "비밀번호 찾기" 메일을 쓸 수 없기 때문)
import { createClient } from "npm:@supabase/supabase-js@2";

// 이 값은 supabase-client.js 의 CHILD_EMAIL_DOMAIN 과 같아야 한다.
const CHILD_EMAIL_DOMAIN = "child.arkstudylab.invalid";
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
    .select("id, email, role, account_status")
    .eq("id", userData.user.id)
    .single();
  if (parentError || !parent || parent.role !== "parent" || parent.account_status !== "active") {
    return reply(req, 403, { error: "학부모 계정만 사용할 수 있습니다." });
  }

  let body: { childId?: string; password?: string };
  try { body = await req.json(); } catch { return reply(req, 400, { error: "요청 내용을 읽을 수 없습니다." }); }

  const childId = String(body.childId ?? "");
  const password = String(body.password ?? "");
  if (!childId) return reply(req, 400, { error: "자녀를 선택해주세요." });
  if (password.length < 8 || password.length > 72) return reply(req, 400, { error: "비밀번호는 8자 이상으로 입력해주세요." });

  const { data: child, error: childError } = await admin
    .from("profiles")
    .select("id, email, role, parent_email")
    .eq("id", childId)
    .single();
  const isMyChild = !!child && child.role === "student" && child.parent_email === parent.email;
  // 아이디로 만든 계정만 대상 (이메일 계정은 기존 "비밀번호 찾기"를 쓴다)
  const isIdAccount = !!child && String(child.email).toLowerCase().endsWith("@" + CHILD_EMAIL_DOMAIN);
  if (childError || !isMyChild || !isIdAccount) {
    return reply(req, 403, { error: "비밀번호를 다시 정할 수 있는 자녀 계정이 아닙니다." });
  }

  const { error: updateError } = await admin.auth.admin.updateUserById(childId, { password });
  if (updateError) {
    console.error("updateUserById failed:", updateError.message);
    return reply(req, 500, { error: "비밀번호를 바꾸지 못했습니다. 잠시 후 다시 시도해주세요." });
  }

  return reply(req, 200, { ok: true });
});
