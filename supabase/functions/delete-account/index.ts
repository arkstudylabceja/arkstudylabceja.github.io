// 관리자가 계정 삭제 요청을 처리할 때 계정·학습 기록·사진을 영구 삭제하는 서버 함수.
// 되돌릴 수 없으므로: 관리자만, 대상 이름을 정확히 입력한 경우만, 관리자/분석 계정은 삭제 불가.
import { createClient } from "npm:@supabase/supabase-js@2";

// 아이디·사진은 "<계정 id>/<파일>" 형태로 저장된다.
const PHOTO_BUCKETS = ["study-log-images", "team-post-images", "wrong-note-images"];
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

// 폴더 안의 파일을 모두 지우고 지운 개수를 돌려준다. 실패하면 예외.
// deno-lint-ignore no-explicit-any
async function removeFolder(admin: any, bucket: string, folder: string): Promise<number> {
  let removed = 0;
  for (let round = 0; round < 100; round++) {
    const { data, error } = await admin.storage.from(bucket).list(folder, { limit: 100 });
    if (error) throw new Error(`${bucket} 목록: ${error.message}`);
    if (!data || data.length === 0) return removed;
    const paths = data.map((f: { name: string }) => `${folder}/${f.name}`);
    const { data: done, error: removeError } = await admin.storage.from(bucket).remove(paths);
    if (removeError) throw new Error(`${bucket} 삭제: ${removeError.message}`);
    if (!done || done.length === 0) throw new Error(`${bucket}: 파일이 지워지지 않았습니다`);
    removed += done.length;
  }
  throw new Error(`${bucket}: 파일이 너무 많습니다. 다시 실행해 주세요`);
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

  const { data: me } = await admin
    .from("profiles").select("id, role, account_status").eq("id", userData.user.id).single();
  if (!me || me.role !== "admin" || me.account_status !== "active") {
    return reply(req, 403, { error: "관리자만 계정을 삭제할 수 있습니다." });
  }

  let body: { userId?: string; confirmName?: string; includeChildren?: boolean };
  try { body = await req.json(); } catch { return reply(req, 400, { error: "요청 내용을 읽을 수 없습니다." }); }

  const userId = String(body.userId ?? "");
  if (!userId) return reply(req, 400, { error: "삭제할 계정을 선택해주세요." });
  if (userId === me.id) return reply(req, 400, { error: "본인 계정은 삭제할 수 없습니다." });

  const { data: target, error: targetError } = await admin
    .from("profiles").select("id, name, email, role").eq("id", userId).single();
  if (targetError || !target) return reply(req, 404, { error: "계정을 찾을 수 없습니다." });
  if (target.role !== "parent" && target.role !== "student") {
    return reply(req, 403, { error: "학부모·학생 계정만 삭제할 수 있습니다." });
  }
  if (String(body.confirmName ?? "").trim() !== String(target.name).trim()) {
    return reply(req, 400, { error: "입력한 이름이 계정 이름과 다릅니다." });
  }

  let children: { id: string }[] = [];
  if (target.role === "parent") {
    const { data, error } = await admin
      .from("profiles").select("id").eq("role", "student").eq("parent_email", target.email);
    if (error) return reply(req, 500, { error: "연결된 자녀를 확인하지 못했습니다." });
    children = data ?? [];
    if (children.length && typeof body.includeChildren !== "boolean") {
      return reply(req, 400, { error: "연결된 자녀 계정도 삭제할지 골라주세요." });
    }
  }

  // 자녀를 먼저 지운다 (학부모가 남아 있어야 중간에 실패해도 다시 실행할 수 있음)
  const ids = [...(body.includeChildren ? children.map((c) => c.id) : []), target.id];

  let files = 0;
  let accounts = 0;
  try {
    // 남는 자녀가 삭제되는 학부모를 "동의한 사람"으로 가리키고 있으면 삭제가 막히므로 비운다.
    if (target.role === "parent") {
      const { error } = await admin.from("profiles")
        .update({ guardian_consent_at: null, guardian_consent_by: null })
        .eq("guardian_consent_by", target.id);
      if (error) throw new Error(`동의 기록 정리: ${error.message}`);
    }
    for (const id of ids) {
      for (const bucket of PHOTO_BUCKETS) files += await removeFolder(admin, bucket, id);
      const { error } = await admin.auth.admin.deleteUser(id);
      if (error) throw new Error(`계정 삭제: ${error.message}`);
      accounts++;
    }
  } catch (e) {
    console.error("delete-account failed:", userId, String(e));
    return reply(req, 500, {
      error: `삭제 중 오류가 났습니다 (계정 ${accounts}개, 사진 ${files}개까지 삭제됨). 다시 실행해 주세요. ${String((e as Error).message)}`,
    });
  }

  console.log("delete-account done:", { by: me.id, target: userId, accounts, files });
  return reply(req, 200, { accounts, files });
});
