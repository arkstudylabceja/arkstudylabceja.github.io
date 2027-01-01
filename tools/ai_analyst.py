#!/usr/bin/env python3
"""
ARK STUDY LAB - 자동 분석 도구 (분석 전용 계정으로 동작)

사용법:
  ARK_ANALYST_EMAIL=... ARK_ANALYST_PASSWORD=... python3 ai_analyst.py fetch OUT_DIR
      → 초안이 필요한 기록을 OUT_DIR/pending.json 에 저장하고,
        공부 사진(여러 장)을 OUT_DIR/<log_id>_<번호>.<확장자> 로 내려받음 (image_files)
  ARK_ANALYST_EMAIL=... ARK_ANALYST_PASSWORD=... python3 ai_analyst.py save DRAFTS_JSON
      → [{"log_id": ..., "draft_for_parent": ..., "teacher_notes": ...}, ...] 를 저장
        (draft_for_parent = 매일 숙제 검사 한 줄 메모 초안. 아이와 학부모가 함께 봄)

  ... python3 ai_analyst.py fetch-weekly OUT_DIR [YYYY-MM-DD]
      → 지난주(월~일, 한국 시간) 기록이 있는 학생별 주간 자료를 OUT_DIR/weekly.json 에 저장
        날짜를 주면 그 날짜가 있는 주를 가져옴
  ... python3 ai_analyst.py save-weekly WEEKLY_DRAFTS_JSON
      → [{"student_id": ..., "week_start": ..., "draft_parent": ..., "draft_student": ...,
          "teacher_notes": ...}, ...] 를 저장 (학부모용·아이용 주간 브리핑 초안)

  ... python3 ai_analyst.py fetch-wrong OUT_DIR
      → 오답 분석이 필요한 사진을 OUT_DIR/wrong_pending.json 에 저장하고 사진을 내려받음
  ... python3 ai_analyst.py save-wrong WRONG_DRAFTS_JSON
      → 오답 분석 초안 저장 (형식과 쓰는 법: tools/wrong_analysis_guide.md)

분석 계정은 기록·사진을 읽고 초안을 저장하는 것만 할 수 있음(019 SQL 참고).
"""
import json
import os
import sys
import urllib.parse
import urllib.request

SUPABASE_URL = "https://ffzwgqqggwnhxigkjsum.supabase.co"
PUBLISHABLE_KEY = "sb_publishable_3qapTyE--7G3G3flR_D9jQ_45eztl_-"
BUCKET = "study-log-images"


def request(method, path, token=None, body=None, raw=False):
    headers = {"apikey": PUBLISHABLE_KEY}
    if token:
        headers["Authorization"] = "Bearer " + token
    data = None
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(SUPABASE_URL + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=60) as res:
            content = res.read()
            if raw:
                return content
            return json.loads(content) if content else None
    except urllib.error.HTTPError as e:
        msg = e.read().decode("utf-8", "replace")[:500]
        raise SystemExit(f"HTTP {e.code} {method} {path.split('?')[0]}: {msg}")


def login():
    email = os.environ.get("ARK_ANALYST_EMAIL")
    password = os.environ.get("ARK_ANALYST_PASSWORD")
    if not email or not password:
        raise SystemExit("ARK_ANALYST_EMAIL / ARK_ANALYST_PASSWORD 가 필요합니다")
    res = request("POST", "/auth/v1/token?grant_type=password", body={"email": email, "password": password})
    return res["access_token"]


def fetch(out_dir):
    token = login()
    os.makedirs(out_dir, exist_ok=True)
    rows = request("POST", "/rest/v1/rpc/get_logs_needing_ai_draft", token,
                   body={"max_days": int(os.environ.get("ARK_MAX_DAYS", "7")), "max_rows": 30}) or []
    for row in rows:
        paths = row.get("image_paths") or ([row["image_path"]] if row.get("image_path") else [])
        row["image_files"] = []
        for n, path in enumerate(paths, start=1):
            signed = request("POST", f"/storage/v1/object/sign/{BUCKET}/{urllib.parse.quote(path)}", token,
                             body={"expiresIn": 600})
            url = signed.get("signedURL") or signed.get("signedUrl")
            if not url:
                continue
            if not url.startswith("/storage/v1"):
                url = "/storage/v1" + url
            content = request("GET", url, raw=True)
            ext = os.path.splitext(path)[1] or ".jpg"
            file_path = os.path.join(out_dir, f"{row['log_id']}_{n}{ext}")
            with open(file_path, "wb") as f:
                f.write(content)
            row["image_files"].append(file_path)
    with open(os.path.join(out_dir, "pending.json"), "w", encoding="utf-8") as f:
        json.dump(rows, f, ensure_ascii=False, indent=2)
    print(f"초안이 필요한 기록 {len(rows)}건, 사진 {sum(len(r['image_files']) for r in rows)}장 → {out_dir}")


def save(drafts_path):
    token = login()
    with open(drafts_path, encoding="utf-8") as f:
        drafts = json.load(f)
    saved = 0
    for d in drafts:
        request("POST", "/rest/v1/rpc/save_ai_draft", token, body={
            "target_log_id": d["log_id"],
            "draft": d["draft_for_parent"],
            "notes": d.get("teacher_notes"),
            "model_name": d.get("model", "claude"),
        })
        saved += 1
    print(f"초안 {saved}건 저장 완료")


def fetch_weekly(out_dir, target_week=None):
    token = login()
    os.makedirs(out_dir, exist_ok=True)
    rows = request("POST", "/rest/v1/rpc/get_students_needing_weekly_draft", token,
                   body={"target_week": target_week}) or []
    with open(os.path.join(out_dir, "weekly.json"), "w", encoding="utf-8") as f:
        json.dump(rows, f, ensure_ascii=False, indent=2)
    week = rows[0]["week_start"] if rows else (target_week or "지난주")
    print(f"주간 브리핑 초안이 필요한 학생 {len(rows)}명 ({week}) → {out_dir}/weekly.json")


def download(token, bucket, path, file_path):
    signed = request("POST", f"/storage/v1/object/sign/{bucket}/{urllib.parse.quote(path)}", token,
                     body={"expiresIn": 600})
    url = signed.get("signedURL") or signed.get("signedUrl")
    if not url:
        return False
    if not url.startswith("/storage/v1"):
        url = "/storage/v1" + url
    with open(file_path, "wb") as f:
        f.write(request("GET", url, raw=True))
    return True


def fetch_wrong(out_dir):
    token = login()
    os.makedirs(out_dir, exist_ok=True)
    rows = request("POST", "/rest/v1/rpc/get_items_needing_wrong_analysis", token,
                   body={"max_days": int(os.environ.get("ARK_MAX_DAYS", "7")), "max_rows": 20}) or []
    for row in rows:
        row["image_files"] = []
        for n, path in enumerate(row.get("image_paths") or [], start=1):
            ext = os.path.splitext(path)[1] or ".jpg"
            file_path = os.path.join(out_dir, f"wrong_{row['source_id']}_{n}{ext}")
            if download(token, row["bucket"], path, file_path):
                row["image_files"].append(file_path)
    with open(os.path.join(out_dir, "wrong_pending.json"), "w", encoding="utf-8") as f:
        json.dump(rows, f, ensure_ascii=False, indent=2)
    print(f"오답 분석이 필요한 자료 {len(rows)}건, 사진 {sum(len(r['image_files']) for r in rows)}장 → {out_dir}")


def save_wrong(drafts_path):
    token = login()
    with open(drafts_path, encoding="utf-8") as f:
        drafts = json.load(f)
    saved = 0
    for d in drafts:
        saved += request("POST", "/rest/v1/rpc/save_wrong_analyses", token, body={
            "p_source_type": d["source_type"],
            "p_source_id": d["source_id"],
            "p_items": d.get("items", []),
            "p_model": d.get("model", "claude"),
        }) or 0
    print(f"오답 분석 초안 {saved}건 저장 완료 (자료 {len(drafts)}건 확인)")


def save_weekly(drafts_path):
    token = login()
    with open(drafts_path, encoding="utf-8") as f:
        drafts = json.load(f)
    saved = 0
    for d in drafts:
        request("POST", "/rest/v1/rpc/save_weekly_ai_draft", token, body={
            "target_student_id": d["student_id"],
            "target_week": d["week_start"],
            "parent_draft": d["draft_parent"],
            "student_draft": d["draft_student"],
            "notes": d.get("teacher_notes"),
            "model_name": d.get("model", "claude"),
        })
        saved += 1
    print(f"주간 브리핑 초안 {saved}명 저장 완료")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "fetch" and len(sys.argv) == 3:
        fetch(sys.argv[2])
    elif cmd == "save" and len(sys.argv) == 3:
        save(sys.argv[2])
    elif cmd == "fetch-weekly" and len(sys.argv) in (3, 4):
        fetch_weekly(sys.argv[2], sys.argv[3] if len(sys.argv) == 4 else None)
    elif cmd == "save-weekly" and len(sys.argv) == 3:
        save_weekly(sys.argv[2])
    elif cmd == "fetch-wrong" and len(sys.argv) == 3:
        fetch_wrong(sys.argv[2])
    elif cmd == "save-wrong" and len(sys.argv) == 3:
        save_wrong(sys.argv[2])
    else:
        raise SystemExit(__doc__)
