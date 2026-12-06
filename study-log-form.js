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

// 누가 올렸는지 표시 (학부모가 올린 기록에만 표시)
function uploaderTag(log) {
  if (log && log.uploaded_by && log.uploaded_by !== log.student_id) {
    return ' <span class="uploader-tag">👪 학부모님이 올림</span>';
  }
  return '';
}
