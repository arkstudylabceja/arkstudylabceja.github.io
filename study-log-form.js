// ARK STUDY LAB - 공부 기록 올리기 양식 (학생·학부모 공통)
// 필요: supabase-client.js(sb), study-feedback.js(shrinkPhoto, MAX_PHOTOS_PER_LOG 등)
//
// 사용법:
//   mountStudyLogForm(document.getElementById('formWrap'), {
//     getStudentId: () => '자녀(학생) id',   // 기록 주인. 사진도 이 학생 폴더에 저장
//     onSaved: async () => { ... },          // 저장 뒤 할 일 (목록 새로고침 등)
//     submitLabel: '기록 남기기',
//     contentHint: '...'                      // 내용 칸 아래 안내 (선택)
//   });

const STUDY_LOG_BUCKET = 'study-log-images';
const STUDY_SUBJECTS = ['수학', '영어', '국어', '과학', '사회', '한국사'];

// 교재·쪽수 (선택 칸). "12-18", "12~18", "12 18", "12" 모두 받음
function parsePageRange(text) {
  const nums = String(text || '').match(/\d+/g) || [];
  if (!nums.length) return { page_from: null, page_to: null };
  const a = parseInt(nums[0], 10), b = nums[1] != null ? parseInt(nums[1], 10) : a;
  return { page_from: Math.min(a, b), page_to: Math.max(a, b) };
}
function pageRangeText(log) {
  if (log.page_from == null) return '';
  return log.page_to != null && log.page_to !== log.page_from ? `${log.page_from}-${log.page_to}` : String(log.page_from);
}
// 빈 칸은 보내지 않음 (DB에 칸이 아직 없을 때도 기존 기록 저장이 깨지지 않게)
function bookPagePayload(book, pagesText, forUpdate) {
  const out = {};
  const pr = parsePageRange(pagesText);
  if (book || forUpdate) out.book = book || null;
  if (pr.page_from != null || forUpdate) { out.page_from = pr.page_from; out.page_to = pr.page_to; }
  return out;
}
const BOOK_PAGE_FIELDS = `
      <div class="form-row">
        <div class="form-group">
          <label>교재 (선택)</label>
          <input type="text" data-f="book" maxlength="60" placeholder="예: 연산 교재, 개념서">
        </div>
        <div class="form-group">
          <label>쪽수 (선택)</label>
          <input type="text" data-f="pages" inputmode="numeric" maxlength="20" placeholder="예: 12-18">
        </div>
      </div>`;

function mountStudyLogForm(root, opts) {
  const submitLabel = opts.submitLabel || '기록 남기기';
  const contentHint = opts.contentHint || '교재 이름, 단원, 문제 번호를 적어 주면 선생님이 더 자세히 봐 줄 수 있어요.';
  let selectedPhotos = [];

  root.innerHTML = `
    <div class="msg" data-f="msg"></div>
    <form data-f="form">
      <div class="form-row">
        <div class="form-group">
          <label>날짜</label>
          <input type="date" data-f="date" required>
        </div>
        <div class="form-group">
          <label>과목<span class="req">*</span></label>
          <select data-f="subject" required>
            <option value="">과목을 골라주세요</option>
            ${STUDY_SUBJECTS.map(s => `<option>${s}</option>`).join('')}
            <option value="__other">기타 (직접 입력)</option>
          </select>
          <input type="text" data-f="subjectOther" placeholder="과목 이름을 적어주세요" style="display:none;margin-top:8px;">
        </div>
      </div>
      <div class="form-group">
        <label>공부한 내용<span class="req">*</span></label>
        <textarea data-f="content" required placeholder="예: 쎈 수학 3단원 일차방정식 210~230번, 틀린 문제 다시 풀기"></textarea>
        <div class="hint">${contentHint}</div>
      </div>
${BOOK_PAGE_FIELDS}
      <div class="form-group">
        <label>공부 시간(분)<span class="req">*</span></label>
        <input type="number" data-f="minutes" min="1" max="1440" step="1" required inputmode="numeric" placeholder="예: 60">
      </div>
      <div class="form-group">
        <label>공부 사진 (선택, 최대 ${MAX_PHOTOS_PER_LOG}장)</label>
        <div class="photo-tip">
          <strong>📸 이렇게 찍어 주세요</strong>
          ① 책상 위에 공책을 반듯하게 펴고, 위에서 똑바로 내려다보며 찍어요.<br>
          ② 밝은 곳에서, 그림자가 글씨를 가리지 않게 찍어요.<br>
          ③ 찍기 전에 화면을 눌러 초점을 맞추고, 흔들리지 않게 잠깐 멈춰요.<br>
          ④ 한 장에 한 쪽씩, 문제 번호와 채점 표시가 잘 보이게 찍어요.<br>
          ⑤ 다 찍고 나서 글씨가 읽히는지 한 번 확인해요.
        </div>
        <input data-f="file" type="file" accept="image/*" multiple style="display:none;">
        <button type="button" class="btn btn-secondary" data-f="addPhoto" style="width:auto;padding:10px 18px;">📷 사진 추가</button>
        <div class="hint">한 장씩 추가해도 되고, 여러 장을 한 번에 골라도 돼요. 사진은 자동으로 용량을 줄여서 저장해요.</div>
        <div class="photo-preview" data-f="preview"></div>
      </div>
      <button type="submit" class="btn" data-f="submit">${submitLabel}</button>
    </form>`;

  const $ = name => root.querySelector(`[data-f="${name}"]`);
  const form = $('form');
  const submitBtn = $('submit');

  function showMsg(text, type) {
    const el = $('msg');
    el.textContent = text;
    el.className = 'msg show ' + type;
  }

  function updateSubjectOther() {
    const other = $('subjectOther');
    const isOther = $('subject').value === '__other';
    other.style.display = isOther ? 'block' : 'none';
    other.required = isOther;
    if (isOther) other.focus(); else other.value = '';
  }

  function renderPhotoPreview() {
    const preview = $('preview');
    preview.innerHTML = selectedPhotos.map((p, i) => `
      <div class="photo-thumb">
        <img src="${p.url}" alt="고른 사진 ${i + 1}">
        <button type="button" data-remove-photo="${i}" aria-label="사진 빼기">×</button>
      </div>`).join('')
      + (selectedPhotos.length ? `<div class="hint" style="width:100%;">${selectedPhotos.length}장 골랐어요 (최대 ${MAX_PHOTOS_PER_LOG}장)</div>` : '');
    preview.querySelectorAll('[data-remove-photo]').forEach(btn => {
      btn.addEventListener('click', () => {
        const i = parseInt(btn.getAttribute('data-remove-photo'), 10);
        URL.revokeObjectURL(selectedPhotos[i].url);
        selectedPhotos.splice(i, 1);
        renderPhotoPreview();
      });
    });
  }

  function resetForm() {
    form.reset();
    selectedPhotos.forEach(p => URL.revokeObjectURL(p.url));
    selectedPhotos = [];
    renderPhotoPreview();
    updateSubjectOther();
    $('date').valueAsDate = new Date();
  }

  $('date').valueAsDate = new Date();
  $('subject').addEventListener('change', updateSubjectOther);

  $('addPhoto').addEventListener('click', () => {
    if (selectedPhotos.length >= MAX_PHOTOS_PER_LOG) {
      showMsg(`사진은 ${MAX_PHOTOS_PER_LOG}장까지 올릴 수 있어요.`, 'error');
      return;
    }
    $('file').click();
  });

  $('file').addEventListener('change', (e) => {
    const files = Array.from(e.target.files || []);
    const room = MAX_PHOTOS_PER_LOG - selectedPhotos.length;
    files.slice(0, room).forEach(f => selectedPhotos.push({ file: f, url: URL.createObjectURL(f) }));
    if (files.length > room) showMsg(`사진은 ${MAX_PHOTOS_PER_LOG}장까지만 올릴 수 있어서 ${files.length - room}장은 빠졌어요.`, 'error');
    e.target.value = '';
    renderPhotoPreview();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const resetBtn = () => { submitBtn.disabled = false; submitBtn.textContent = submitLabel; };
    submitBtn.disabled = true;
    submitBtn.textContent = '저장 중...';

    const studentId = opts.getStudentId();
    const study_date = $('date').value;
    const subjectChoice = $('subject').value;
    const subject = subjectChoice === '__other' ? $('subjectOther').value.trim() : subjectChoice;
    const content = $('content').value.trim();
    const minutesRaw = $('minutes').value;
    const minutes_spent = minutesRaw ? parseInt(minutesRaw, 10) : null;
    const originals = selectedPhotos.map(p => p.file);
    const bookPage = bookPagePayload($('book').value.trim(), $('pages').value, false);

    if (!studentId) {
      resetBtn();
      showMsg('누구의 기록인지 먼저 골라주세요.', 'error');
      return;
    }
    if (!subject) {
      resetBtn();
      showMsg('과목을 골라주세요. 목록에 없으면 "기타"를 고르고 과목 이름을 적어주세요.', 'error');
      return;
    }
    if (subjectChoice === '__other' && /^[a-z]+$/.test(subject)) {
      resetBtn();
      showMsg(`과목이 "${subject}"(으)로 적혔어요. 한/영 키를 눌러 한글로 바꾼 뒤 다시 적어주세요.`, 'error');
      return;
    }
    if (!content) {
      resetBtn();
      showMsg('공부한 내용을 적어주세요.', 'error');
      return;
    }
    if (/^[a-z]{2,12}$/.test(content)) {
      resetBtn();
      showMsg(`공부한 내용이 "${content}"(으)로 적혔어요. 한/영 키를 눌러 한글로 바꾼 뒤 다시 적어주세요.`, 'error');
      return;
    }
    if (!Number.isInteger(minutes_spent) || minutes_spent < 1 || minutes_spent > 1440) {
      resetBtn();
      showMsg('공부 시간을 분 단위 숫자로 적어주세요. (예: 1시간 30분 → 90)', 'error');
      return;
    }
    if (originals.length > MAX_PHOTOS_PER_LOG) {
      resetBtn();
      showMsg(`사진은 한 번에 ${MAX_PHOTOS_PER_LOG}장까지 올릴 수 있어요.`, 'error');
      return;
    }
    if (originals.some(f => f.size > PHOTO_RAW_MAX_BYTES)) {
      resetBtn();
      showMsg('너무 큰 사진이 있어요. 30MB 이하 사진만 올려주세요.', 'error');
      return;
    }

    // 사진은 기록 주인(학생) 폴더에 저장
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    const extensionByType = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
    const uploadedPaths = [];
    const removeUploaded = async () => { if (uploadedPaths.length) await sb.storage.from(STUDY_LOG_BUCKET).remove(uploadedPaths); };
    for (let i = 0; i < originals.length; i++) {
      submitBtn.textContent = `사진 올리는 중... (${i + 1}/${originals.length})`;
      const imageFile = await shrinkPhoto(originals[i]);
      if (!allowedTypes.includes(imageFile.type) || imageFile.size > PHOTO_MAX_BYTES) {
        await removeUploaded();
        resetBtn();
        showMsg(`${i + 1}번째 사진은 올릴 수 없는 형식이에요. 카메라 앱에서 JPG로 저장한 사진을 올려주세요.`, 'error');
        return;
      }
      const path = `${studentId}/${crypto.randomUUID()}.${extensionByType[imageFile.type] || 'jpg'}`;
      const { error: uploadError } = await sb.storage.from(STUDY_LOG_BUCKET).upload(path, imageFile, {
        cacheControl: '3600', contentType: imageFile.type, upsert: false
      });
      if (uploadError) {
        await removeUploaded();
        resetBtn();
        showMsg('사진 업로드 실패: ' + uploadError.message, 'error');
        return;
      }
      uploadedPaths.push(path);
    }
    submitBtn.textContent = '저장 중...';

    const { data: inserted, error } = await sb.from('study_logs').insert({
      student_id: studentId,
      study_date,
      subject,
      content,
      minutes_spent,
      ...bookPage,
      image_path: uploadedPaths[0] || null
    }).select('id').single();

    if (error) {
      await removeUploaded();
      resetBtn();
      showMsg('저장 실패: ' + error.message, 'error');
      return;
    }

    if (uploadedPaths.length) {
      const { error: imgError } = await sb.from('study_log_images').insert(
        uploadedPaths.map((path, i) => ({ log_id: inserted.id, image_path: path, sort_order: i }))
      );
      if (imgError && uploadedPaths.length > 1) {
        resetBtn();
        showMsg('기록은 저장됐지만 두 번째 사진부터는 저장하지 못했어요: ' + imgError.message, 'error');
        resetForm();
        if (opts.onSaved) await opts.onSaved();
        return;
      }
    }

    resetBtn();
    showMsg('기록이 저장되었습니다.', 'success');
    resetForm();
    if (opts.onSaved) await opts.onSaved();
  });

  return { showMsg, reset: resetForm };
}

// ---------------------------------------------------------------------------
// 기존 기록 수정 (학생 개인 자료실)
// ---------------------------------------------------------------------------

// 글 칸 검사. 문제가 있으면 안내 문구를, 괜찮으면 null을 돌려줌.
function studyLogFieldError(subjectChoice, subject, content, minutes_spent) {
  if (!subject) return '과목을 골라주세요. 목록에 없으면 "기타"를 고르고 과목 이름을 적어주세요.';
  if (subjectChoice === '__other' && /^[a-z]+$/.test(subject)) {
    return `과목이 "${subject}"(으)로 적혔어요. 한/영 키를 눌러 한글로 바꾼 뒤 다시 적어주세요.`;
  }
  if (!content) return '공부한 내용을 적어주세요.';
  if (/^[a-z]{2,12}$/.test(content)) {
    return `공부한 내용이 "${content}"(으)로 적혔어요. 한/영 키를 눌러 한글로 바꾼 뒤 다시 적어주세요.`;
  }
  if (!Number.isInteger(minutes_spent) || minutes_spent < 1 || minutes_spent > 1440) {
    return '공부 시간을 분 단위 숫자로 적어주세요. (예: 1시간 30분 → 90)';
  }
  return null;
}

// 사진을 학생 폴더에 올리고 저장 경로 목록을 돌려줌. 실패하면 이미 올린 것은 지우고 error 문구를 돌려줌.
async function uploadStudyLogPhotos(studentId, files, onProgress) {
  const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
  const extensionByType = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
  const paths = [];
  const cleanup = async () => { if (paths.length) await sb.storage.from(STUDY_LOG_BUCKET).remove(paths); };
  for (let i = 0; i < files.length; i++) {
    if (onProgress) onProgress(i + 1, files.length);
    const imageFile = await shrinkPhoto(files[i]);
    if (!allowedTypes.includes(imageFile.type) || imageFile.size > PHOTO_MAX_BYTES) {
      await cleanup();
      return { paths: [], error: `${i + 1}번째 사진은 올릴 수 없는 형식이에요. 카메라 앱에서 JPG로 저장한 사진을 올려주세요.` };
    }
    const path = `${studentId}/${crypto.randomUUID()}.${extensionByType[imageFile.type] || 'jpg'}`;
    const { error: uploadError } = await sb.storage.from(STUDY_LOG_BUCKET).upload(path, imageFile, {
      cacheControl: '3600', contentType: imageFile.type, upsert: false
    });
    if (uploadError) {
      await cleanup();
      return { paths: [], error: '사진 업로드 실패: ' + uploadError.message };
    }
    paths.push(path);
  }
  return { paths, error: null };
}

// 이미 올린 기록을 고치는 양식.
//   log: { id, student_id, study_date, subject, content, minutes_spent, imagePaths }
//   opts: { onSaved: async () => {}, onCancel: () => {} }
function mountStudyLogEditForm(root, log, opts) {
  const keptPhotos = (log.imagePaths || []).map(p => ({ path: p, url: null }));
  let addedPhotos = [];
  const knownSubject = STUDY_SUBJECTS.includes(log.subject);

  root.innerHTML = `
    <div class="msg" data-f="msg"></div>
    <form data-f="form">
      <div class="form-row">
        <div class="form-group">
          <label>날짜</label>
          <input type="date" data-f="date" required>
        </div>
        <div class="form-group">
          <label>과목<span class="req">*</span></label>
          <select data-f="subject" required>
            ${STUDY_SUBJECTS.map(s => `<option>${s}</option>`).join('')}
            <option value="__other">기타 (직접 입력)</option>
          </select>
          <input type="text" data-f="subjectOther" placeholder="과목 이름을 적어주세요" style="display:none;margin-top:8px;">
        </div>
      </div>
      <div class="form-group">
        <label>공부한 내용<span class="req">*</span></label>
        <textarea data-f="content" required></textarea>
      </div>
${BOOK_PAGE_FIELDS}
      <div class="form-group">
        <label>공부 시간(분)<span class="req">*</span></label>
        <input type="number" data-f="minutes" min="1" max="1440" step="1" required inputmode="numeric">
      </div>
      <div class="form-group">
        <label>공부 사진 (최대 ${MAX_PHOTOS_PER_LOG}장)</label>
        <input data-f="file" type="file" accept="image/*" multiple style="display:none;">
        <button type="button" class="btn btn-secondary" data-f="addPhoto" style="width:auto;padding:10px 18px;">📷 사진 추가</button>
        <div class="hint">사진 위의 ×를 누르면 그 사진이 빠져요. 저장해야 반영돼요.</div>
        <div class="photo-preview" data-f="preview"></div>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;">
        <button type="submit" class="btn" data-f="submit" style="width:auto;padding:12px 24px;">수정 저장</button>
        <button type="button" class="btn btn-secondary" data-f="cancel" style="width:auto;padding:12px 24px;">취소</button>
      </div>
    </form>`;

  const $ = name => root.querySelector(`[data-f="${name}"]`);
  const form = $('form');
  const submitBtn = $('submit');

  function showMsg(text, type) {
    const el = $('msg');
    el.textContent = text;
    el.className = 'msg show ' + type;
  }

  // 지금 값 채우기 (내용은 글자 그대로 넣어서 특수문자가 깨지지 않게 함)
  $('date').value = log.study_date;
  $('subject').value = knownSubject ? log.subject : '__other';
  $('subjectOther').value = knownSubject ? '' : (log.subject || '');
  $('content').value = log.content || '';
  $('minutes').value = log.minutes_spent || '';
  $('book').value = log.book || '';
  $('pages').value = pageRangeText(log);

  function updateSubjectOther() {
    const other = $('subjectOther');
    const isOther = $('subject').value === '__other';
    other.style.display = isOther ? 'block' : 'none';
    other.required = isOther;
  }
  updateSubjectOther();
  $('subject').addEventListener('change', () => {
    updateSubjectOther();
    if ($('subject').value !== '__other') $('subjectOther').value = '';
  });

  function renderPhotoPreview() {
    const total = keptPhotos.length + addedPhotos.length;
    $('preview').innerHTML =
      keptPhotos.map((p, i) => `
        <div class="photo-thumb">
          ${p.url ? `<img src="${p.url}" alt="기존 사진 ${i + 1}">` : '<div class="hint">사진</div>'}
          <button type="button" data-remove-kept="${i}" aria-label="사진 빼기">×</button>
        </div>`).join('')
      + addedPhotos.map((p, i) => `
        <div class="photo-thumb">
          <img src="${p.url}" alt="새로 고른 사진 ${i + 1}">
          <button type="button" data-remove-added="${i}" aria-label="사진 빼기">×</button>
        </div>`).join('')
      + (total ? `<div class="hint" style="width:100%;">${total}장 (최대 ${MAX_PHOTOS_PER_LOG}장)</div>` : '');
    $('preview').querySelectorAll('[data-remove-kept]').forEach(btn => {
      btn.addEventListener('click', () => {
        keptPhotos.splice(parseInt(btn.getAttribute('data-remove-kept'), 10), 1);
        renderPhotoPreview();
      });
    });
    $('preview').querySelectorAll('[data-remove-added]').forEach(btn => {
      btn.addEventListener('click', () => {
        const i = parseInt(btn.getAttribute('data-remove-added'), 10);
        URL.revokeObjectURL(addedPhotos[i].url);
        addedPhotos.splice(i, 1);
        renderPhotoPreview();
      });
    });
  }
  renderPhotoPreview();

  // 기존 사진의 임시 주소를 불러와서 미리보기 갱신
  Promise.all(keptPhotos.map(async p => {
    const { data } = await sb.storage.from(STUDY_LOG_BUCKET).createSignedUrl(p.path, 3600);
    p.url = data ? data.signedUrl : null;
  })).then(renderPhotoPreview);

  $('addPhoto').addEventListener('click', () => {
    if (keptPhotos.length + addedPhotos.length >= MAX_PHOTOS_PER_LOG) {
      showMsg(`사진은 ${MAX_PHOTOS_PER_LOG}장까지 올릴 수 있어요.`, 'error');
      return;
    }
    $('file').click();
  });

  $('file').addEventListener('change', (e) => {
    const files = Array.from(e.target.files || []);
    const room = MAX_PHOTOS_PER_LOG - keptPhotos.length - addedPhotos.length;
    files.slice(0, room).forEach(f => addedPhotos.push({ file: f, url: URL.createObjectURL(f) }));
    if (files.length > room) showMsg(`사진은 ${MAX_PHOTOS_PER_LOG}장까지만 올릴 수 있어서 ${files.length - room}장은 빠졌어요.`, 'error');
    e.target.value = '';
    renderPhotoPreview();
  });

  $('cancel').addEventListener('click', () => {
    addedPhotos.forEach(p => URL.revokeObjectURL(p.url));
    if (opts.onCancel) opts.onCancel();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const resetBtn = () => { submitBtn.disabled = false; submitBtn.textContent = '수정 저장'; };
    submitBtn.disabled = true;
    submitBtn.textContent = '저장 중...';

    const study_date = $('date').value;
    const subjectChoice = $('subject').value;
    const subject = subjectChoice === '__other' ? $('subjectOther').value.trim() : subjectChoice;
    const content = $('content').value.trim();
    const minutes_spent = $('minutes').value ? parseInt($('minutes').value, 10) : null;

    const fieldError = studyLogFieldError(subjectChoice, subject, content, minutes_spent);
    if (fieldError) { resetBtn(); showMsg(fieldError, 'error'); return; }
    if (addedPhotos.some(p => p.file.size > PHOTO_RAW_MAX_BYTES)) {
      resetBtn();
      showMsg('너무 큰 사진이 있어요. 30MB 이하 사진만 올려주세요.', 'error');
      return;
    }

    // 1) 새 사진 올리기
    const up = await uploadStudyLogPhotos(log.student_id, addedPhotos.map(p => p.file), (n, total) => {
      submitBtn.textContent = `사진 올리는 중... (${n}/${total})`;
    });
    if (up.error) { resetBtn(); showMsg(up.error, 'error'); return; }
    const finalPaths = keptPhotos.map(p => p.path).concat(up.paths);
    submitBtn.textContent = '저장 중...';

    // 2) 글 고치기 (고칠 수 없는 기록이면 0건이 돌아오므로 확인)
    const { data: updated, error: updateError } = await sb.from('study_logs')
      .update({ study_date, subject, content, minutes_spent, ...bookPagePayload($('book').value.trim(), $('pages').value, 'book' in log), image_path: finalPaths[0] || null })
      .eq('id', log.id)
      .select('id');
    if (updateError || !updated || updated.length === 0) {
      if (up.paths.length) await sb.storage.from(STUDY_LOG_BUCKET).remove(up.paths);
      resetBtn();
      showMsg('저장 실패: ' + (updateError ? updateError.message : '고칠 수 없는 기록이에요.'), 'error');
      return;
    }

    // 3) 사진 목록 맞추기: 빠진 사진 먼저 정리(기록당 10장 제한 때문), 그다음 새 사진 추가
    const problems = [];
    const { data: rowList } = await sb.from('study_log_images').select('image_path, sort_order').eq('log_id', log.id);
    const rows = rowList || [];
    const removedRowPaths = rows.map(r => r.image_path).filter(p => !finalPaths.includes(p));
    if (removedRowPaths.length) {
      const { error: delRowError } = await sb.from('study_log_images').delete().eq('log_id', log.id).in('image_path', removedRowPaths);
      if (delRowError) problems.push('빠진 사진 목록을 정리하지 못했어요');
    }
    const keptRows = rows.filter(r => finalPaths.includes(r.image_path));
    let nextOrder = keptRows.reduce((max, r) => Math.max(max, r.sort_order || 0), -1) + 1;
    const rowsToAdd = finalPaths
      .filter(p => !keptRows.some(r => r.image_path === p))
      .map(p => ({ log_id: log.id, image_path: p, sort_order: nextOrder++ }));
    if (rowsToAdd.length) {
      const { error: addRowError } = await sb.from('study_log_images').insert(rowsToAdd);
      if (addRowError) problems.push('새 사진 목록을 저장하지 못했어요: ' + addRowError.message);
    }

    // 4) 빠진 사진 파일 지우기
    const removedFiles = (log.imagePaths || []).filter(p => !finalPaths.includes(p));
    if (removedFiles.length) await sb.storage.from(STUDY_LOG_BUCKET).remove(removedFiles);

    addedPhotos.forEach(p => URL.revokeObjectURL(p.url));
    if (problems.length) {
      resetBtn();
      showMsg('글은 고쳤지만 사진 일부를 반영하지 못했어요. ' + problems.join(', ') + '. 새로고침해서 확인해 주세요.', 'error');
      if (opts.onSaved) setTimeout(opts.onSaved, 2500);
      return;
    }
    if (opts.onSaved) await opts.onSaved();
  });

  return { showMsg };
}

// 누가 올렸는지 표시 (학부모가 올린 기록에만 표시)
function uploaderTag(log) {
  if (log && log.uploaded_by && log.uploaded_by !== log.student_id) {
    return ' <span class="uploader-tag">👪 학부모님이 올림</span>';
  }
  return '';
}
