// ARK STUDY LAB - 학습 기록 공통 기능
// 1) 사진 자동 줄이기 (업로드 전에 브라우저에서 처리, 한 장 120KB 안팎)
// 2) 선생님 코칭 피드백 불러오기·보여주기

const PHOTO_MAX_SIDE = 1400;      // 긴 변 최대 픽셀 (문제집 글씨가 읽히는 크기)
const PHOTO_MIN_SIDE = 900;       // 용량을 맞추려고 줄여도 이보다 작게는 안 줄임
const PHOTO_TARGET_BYTES = 120 * 1024;     // 목표: 한 장 120KB 안팎
const PHOTO_MAX_BYTES = 400 * 1024;        // 이보다 크면 올리지 않음 (저장소 1GB 아끼기)
const PHOTO_RAW_MAX_BYTES = 30 * 1024 * 1024; // 줄이기 전 원본 허용 크기

// 사진은 무조건 줄여서 JPEG로 올림 (쎄하 결정 2026-12-17).
// 긴 변 1400px에서 시작해 120KB 안팎이 될 때까지 화질 → 크기 순서로 낮춤.
// 읽을 수 없는 형식이면 원본을 그대로 돌려주고, 올리는 쪽에서 크기·형식 검사로 막음.
async function loadPhotoForShrink(file) {
  if (window.createImageBitmap) {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { src: bmp, w: bmp.width, h: bmp.height, done: () => bmp.close && bmp.close() };
    } catch (e) { /* 아래 방법으로 다시 시도 */ }
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  try { await img.decode(); } catch (e) { URL.revokeObjectURL(url); return null; }
  return { src: img, w: img.naturalWidth, h: img.naturalHeight, done: () => URL.revokeObjectURL(url) };
}

async function shrinkPhoto(file) {
  if (!file || !file.type.startsWith('image/')) return file;
  const pic = await loadPhotoForShrink(file);
  if (!pic) return file;
  try {
    const { w, h } = pic;
    if (!w || !h) return file;
    const long = Math.max(w, h);
    // 이미 작은 JPEG면 그대로
    if (file.type === 'image/jpeg' && file.size <= PHOTO_TARGET_BYTES && long <= PHOTO_MAX_SIDE) return file;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    let side = Math.min(PHOTO_MAX_SIDE, long);
    let quality = 0.72;
    let blob = null;
    for (let tries = 0; tries < 12; tries++) {
      const scale = side / long;
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(pic.src, 0, 0, canvas.width, canvas.height);
      blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (!blob || blob.size <= PHOTO_TARGET_BYTES) break;
      if (quality > 0.55) quality = Math.round((quality - 0.08) * 100) / 100;
      else if (side > PHOTO_MIN_SIDE) { side = Math.max(PHOTO_MIN_SIDE, Math.round(side * 0.85)); quality = 0.66; }
      else break;
    }
    if (!blob) return file;
    return new File([blob], 'photo.jpg', { type: 'image/jpeg' });
  } catch (e) {
    return file;
  } finally {
    pic.done();
  }
}

// 피드백을 붙여서 기록을 불러옴.
// (피드백 표가 아직 없으면 피드백 없이라도 기록은 보이도록 한 번 더 시도)
async function selectLogsWithFeedback(buildQuery, baseColumns, feedbackColumns) {
  const cols = feedbackColumns || 'body, status, published_at';
  const withFeedback = await buildQuery(`${baseColumns}, study_log_feedback(${cols})`);
  if (!withFeedback.error) return withFeedback;
  return buildQuery(baseColumns);
}

// 기록에 붙은 피드백 꺼내기 (한 개 또는 배열 모두 처리)
function feedbackOf(log) {
  const fb = log && log.study_log_feedback;
  if (!fb) return null;
  return Array.isArray(fb) ? (fb[0] || null) : fb;
}

function feedbackEscape(str) {
  const div = document.createElement('div');
  div.textContent = str == null ? '' : String(str);
  return div.innerHTML;
}

// ---------------------------------------------------------------------------
// 쎄하쌤 기록 코멘트는 유료 가정만 (028 SQL). 무료면 DB가 코멘트를 돌려주지 않음.
// ---------------------------------------------------------------------------
let COMMENT_LOCKED = false;
async function loadCommentAccess() {
  const { data, error } = await sb.rpc('my_comment_access');
  if (error) { COMMENT_LOCKED = false; return null; }   // 아직 028이 없으면 예전처럼
  const today = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);   // 한국 날짜
  COMMENT_LOCKED = !data || data < today;
  return data;
}
function commentLockedBanner() {
  if (!COMMENT_LOCKED) return '';
  return `<div class="check-box pending" style="margin-bottom:12px;">💬 쎄하쌤 기록 코멘트는 유료 회원 가정에 보내 드려요. 기록은 지금처럼 자유롭게 남기실 수 있어요.</div>`;
}

// 학부모 화면용: 보낸 피드백 보여주기
function renderPublishedFeedback(log) {
  if (COMMENT_LOCKED) return '';
  const fb = feedbackOf(log);
  if (!fb || fb.status !== 'published' || !fb.body) return '';
  const date = fb.published_at ? new Date(fb.published_at).toLocaleDateString('ko-KR') : '';
  return `
    <div class="feedback-box">
      <div class="feedback-title">💬 선생님 코칭${date ? ` <span>${date}</span>` : ''}</div>
      <div class="feedback-body">${feedbackEscape(fb.body)}</div>
    </div>`;
}

// 학부모 알림 메일 (Google Apps Script 웹 앱 주소)
// 비어 있으면 메일은 보내지 않고 코칭만 저장됨.
const PARENT_NOTIFY_URL = 'https://script.google.com/macros/s/AKfycbxu6gpzWQjyPEyq92Z-989tB7TUgJnL3kb88DmxQXHl3FvEG2mCNRfK1jL97NMvsaV2/exec';

// 코칭을 보낸 뒤 학부모에게 알림 메일 요청. 결과: 'sent' | 'skipped' | 'off' | 'failed'
async function notifyParent(logId) {
  if (!PARENT_NOTIFY_URL) return { result: 'off' };
  try {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return { result: 'failed', error: 'not_logged_in' };
    const res = await fetch(PARENT_NOTIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ log_id: logId, access_token: session.access_token })
    });
    const json = await res.json();
    if (json.ok) return { result: json.skipped ? 'skipped' : 'sent' };
    return { result: 'failed', error: json.error };
  } catch (e) {
    return { result: 'failed', error: String(e && e.message || e) };
  }
}

const NOTIFY_ERROR_TEXT = {
  no_parent_email: '학생 계정에 학부모 이메일이 없어요',
  not_admin: '관리자 계정이 아니에요',
  not_logged_in: '다시 로그인해주세요',
  not_published: '코칭이 아직 저장되지 않았어요'
};

// ---------------------------------------------------------------------------
// 여러 장 사진 (020 SQL: study_log_images)
// ---------------------------------------------------------------------------
const STUDY_IMAGE_BUCKET = 'study-log-images';
const MAX_PHOTOS_PER_LOG = 10;
const IMAGES_EMBED = 'study_log_images(image_path, sort_order)';
const FEEDBACK_EMBED_PUBLIC = 'study_log_feedback(body, status, published_at)';

// 붙여서 불러올 항목(embeds)이 아직 데이터베이스에 없으면 하나씩 빼고 다시 시도
async function selectWithEmbeds(buildQuery, baseColumns, embeds) {
  let list = embeds.slice();
  while (true) {
    const cols = [baseColumns].concat(list).join(', ');
    const res = await buildQuery(cols);
    if (!res.error || list.length === 0) return res;
    list = list.slice(0, -1);
  }
}

// 기록의 사진 경로 목록 (여러 장 표 → 없으면 예전 한 장)
function imagePathsOf(log) {
  const rows = Array.isArray(log.study_log_images) ? log.study_log_images.slice() : [];
  if (rows.length) {
    rows.sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
    return rows.map(r => r.image_path);
  }
  return log.image_path ? [log.image_path] : [];
}

// 기록마다 사진 주소(imageUrls) 붙이기
async function attachImageUrls(logs) {
  return Promise.all(logs.map(async log => {
    const paths = imagePathsOf(log);
    const urls = await Promise.all(paths.map(async p => {
      const { data } = await sb.storage.from(STUDY_IMAGE_BUCKET).createSignedUrl(p, 3600);
      return data ? data.signedUrl : null;
    }));
    return { ...log, imagePaths: paths, imageUrls: urls.filter(Boolean) };
  }));
}

// 사진 여러 장 보여주기
function renderLogImages(urls, alt) {
  if (!urls || !urls.length) return '';
  if (urls.length === 1) {
    return `<a href="${urls[0]}" target="_blank" rel="noopener"><img src="${urls[0]}" alt="${alt}" style="display:block;max-width:100%;max-height:420px;margin-top:12px;border-radius:12px;object-fit:contain;"></a>`;
  }
  return `<div class="photo-grid">${urls.map((u, i) =>
    `<a href="${u}" target="_blank" rel="noopener"><img src="${u}" alt="${alt} ${i + 1}"></a>`).join('')}</div>
    <div class="hint">사진 ${urls.length}장 · 누르면 크게 보여요</div>`;
}

// ---------------------------------------------------------------------------
// 매일 숙제 검사 + 주간 브리핑 (025 SQL)
// ---------------------------------------------------------------------------
const CHECK_EMBED = 'study_log_checks(status, checked_at)';
// 한 줄 메모는 학부모님·관리자만 (030 SQL: 아이 계정은 DB에서 못 읽음). 없으면 그냥 빠짐
const CHECK_NOTE_EMBED = 'study_log_check_notes(note)';
function checkNoteOf(log) {
  const n = log && log.study_log_check_notes;
  const row = Array.isArray(n) ? n[0] : n;
  return (row && row.note) || '';
}
const CHECK_LABELS = {
  good: { icon: '🌟', text: '잘했어요', cls: 'good' },
  ok:   { icon: '✓',  text: '확인했어요', cls: 'ok' },
  redo: { icon: '🔁', text: '다시 해 봐요', cls: 'redo' }
};

function checkOf(log) {
  const c = log && log.study_log_checks;
  if (!c) return null;
  return Array.isArray(c) ? (c[0] || null) : c;
}

// 학생·학부모 화면: 숙제 검사 결과
function renderCheckResult(log) {
  if (COMMENT_LOCKED) return '';
  if (!Object.prototype.hasOwnProperty.call(log || {}, 'study_log_checks')) return '';
  const c = checkOf(log);
  if (!c) {
    // 숙제 검사를 시작하기 전의 오래된 기록에는 "검사 전"을 띄우지 않음
    const old = log.created_at && (Date.now() - new Date(log.created_at).getTime()) > 14 * 24 * 3600 * 1000;
    return old ? '' : '<div class="check-box pending">⏳ 선생님 숙제 검사 전이에요</div>';
  }
  const label = CHECK_LABELS[c.status] || CHECK_LABELS.ok;
  const note = checkNoteOf(log);
  return `<div class="check-box ${label.cls}">
      <span class="check-badge">${label.icon} ${label.text}</span>
      ${note ? `<span class="check-note">${feedbackEscape(note)}</span>` : ''}
    </div>`;
}

// 주 시작(월요일) 날짜 문자열 'YYYY-MM-DD'
function weekStartOf(dateStr) {
  const d = dateStr ? new Date(dateStr + 'T00:00:00') : new Date();
  const day = (d.getDay() + 6) % 7; // 월=0
  d.setDate(d.getDate() - day);
  return toDateStr(d);
}
function toDateStr(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return toDateStr(d);
}
function weekLabel(weekStart) {
  const s = new Date(weekStart + 'T00:00:00');
  const e = new Date(addDays(weekStart, 6) + 'T00:00:00');
  return `${s.getMonth() + 1}월 ${s.getDate()}일 ~ ${e.getMonth() + 1}월 ${e.getDate()}일`;
}

// 학생·학부모 화면: 보낸 주간 브리핑 목록
//   (RLS가 각자에게 맞는 브리핑만 돌려줌: 학생 → 아이용, 학부모 → 학부모용)
async function renderWeeklyBriefings(el, opts) {
  opts = opts || {};
  const { data, error } = await sb
    .from('weekly_briefings')
    .select('student_id, week_start, audience, body, published_at')
    .eq('status', 'published')
    .eq('audience', opts.audience)
    .order('week_start', { ascending: false })
    .limit(opts.limit || 8);
  if (error) {
    el.innerHTML = `<p class="empty-note">주간 브리핑을 불러오지 못했어요: ${feedbackEscape(error.message)}</p>`;
    return;
  }
  if (!data || !data.length) {
    if (opts.onEmpty) { opts.onEmpty(); return; }
    el.innerHTML = `<p class="empty-note">${opts.emptyText || '아직 받은 주간 브리핑이 없어요.'}</p>`;
    return;
  }
  el.innerHTML = data.map((b, i) => `
    <details class="briefing-card" ${i === 0 ? 'open' : ''}>
      <summary>
        <span class="briefing-week">📬 ${weekLabel(b.week_start)}</span>
        ${opts.nameOf && opts.nameOf(b.student_id) ? `<span class="briefing-name">${feedbackEscape(opts.nameOf(b.student_id))}</span>` : ''}
      </summary>
      <div class="briefing-body">${feedbackEscape(b.body)}</div>
    </details>`).join('');
}

// 주간 브리핑(학부모용)을 보낸 뒤 학부모 알림 메일 요청. 결과: 'sent' | 'skipped' | 'off' | 'failed'
async function notifyParentBriefing(studentId, weekStart) {
  if (!PARENT_NOTIFY_URL) return { result: 'off' };
  try {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return { result: 'failed', error: 'not_logged_in' };
    const res = await fetch(PARENT_NOTIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ type: 'briefing', student_id: studentId, week_start: weekStart, access_token: session.access_token })
    });
    const json = await res.json();
    if (json.ok) return { result: json.skipped ? 'skipped' : 'sent' };
    // 예전 버전 메일 프로그램은 브리핑 요청을 몰라서 bad_request를 돌려줌
    if (json.error === 'bad_request') return { result: 'failed', error: 'old_script' };
    return { result: 'failed', error: json.error };
  } catch (e) {
    return { result: 'failed', error: String(e && e.message || e) };
  }
}
