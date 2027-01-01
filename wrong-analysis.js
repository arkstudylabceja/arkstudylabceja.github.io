// ARK STUDY LAB - 선생님 오답 분석 카드 (아이·학부모 화면)
// 필요: supabase-client.js(sb)
(function () {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const PARTS = [
    ['problem', '문제 요약'], ['mistake', '틀린 부분과 원인'], ['weakness', '보완할 점'],
    ['learn_guide', '개념 다시 보기'], ['retry_steps', '다시 푸는 순서'], ['check_question', '확인 문제']
  ];

  // 표 모양 오답노트 (화면·인쇄 공통)
  const NOTE_CSS = '.wa-note{width:100%;border-collapse:collapse;table-layout:fixed;margin-top:8px;font-size:14px;background:#fff}'
    + '.wa-note th,.wa-note td{border:1px solid #c9cedb;padding:8px 10px;text-align:left;vertical-align:top;overflow-wrap:anywhere}'
    + '.wa-note th{width:112px;background:#f4f6fb;font-weight:800;font-size:12.5px}.wa-note td{white-space:pre-wrap}'
    + '@media (max-width:520px){.wa-note th{width:84px;padding:8px 6px}}';
  if (typeof document !== 'undefined') {
    const style = document.createElement('style');
    style.textContent = NOTE_CSS;
    document.head.appendChild(style);
  }

  // 이 분석에 붙일 사진 [{bucket, path}] — 사진 번호가 맞으면 그 한 장, 아니면 전부
  function photos(a) {
    let bucket = 'study-log-images', paths = [];
    if (a.wrong_notes) { bucket = 'wrong-note-images'; paths = a.wrong_notes.image_paths || []; }
    else if (a.study_logs) {
      const rows = (a.study_logs.study_log_images || []).slice().sort((x, y) => (x.sort_order || 0) - (y.sort_order || 0));
      paths = rows.length ? rows.map(r => r.image_path) : (a.study_logs.image_path ? [a.study_logs.image_path] : []);
    }
    if (a.photo_no && paths[a.photo_no - 1]) paths = [paths[a.photo_no - 1]];
    return paths.map(path => ({ bucket, path }));
  }

  const dateOf = a => String(a.published_at || a.created_at || '').slice(5, 10).replace('-', '/');
  const row = (label, value) => `<tr><th scope="row">${label}</th><td>${value}</td></tr>`;
  const body = (a, extra = '') => `<table class="wa-note">
    ${row('교재·문제', esc(a.location || '-'))}
    ${row('오답 유형', esc(a.error_type))}
    ${PARTS.filter(([k]) => a[k]).map(([k, label]) => row(label, esc(a[k]))).join('')}
    ${extra}</table>`;

  function card(a) {
    const pics = photos(a);
    return `<li data-wa="${esc(a.id)}">
      <div class="row sp"><div><strong>📝 오답노트</strong> <span class="tag">${esc(dateOf(a))}</span> ${a.fixed_at ? '<span class="tag ok">복습 완료</span>' : ''}</div>
        <div class="row"><button class="sbtn" data-act="${a.fixed_at ? 'waundo' : 'wadone'}" data-id="${esc(a.id)}">${a.fixed_at ? '다시 볼 오답으로' : '다시 풀었어요'}</button>
        <button class="sbtn" data-act="waprint" data-id="${esc(a.id)}">인쇄</button></div></div>
      ${body(a)}
      ${pics.length ? `<div class="pics">${pics.map(p => `<a data-wimg="${esc(p.path)}" data-bucket="${p.bucket}" href="#" target="_blank" rel="noopener"><img alt="내 풀이 사진" data-wimg="${esc(p.path)}" data-bucket="${p.bucket}"></a>`).join('')}</div>` : ''}
    </li>`;
  }

  // 오답 탭 맨 위 칸 전체
  function box(items) {
    if (!items.length) {
      return `<h2>🔍 선생님 오답노트</h2><p class="muted">공부 사진을 올리시면 선생님이 틀린 문제를 분석해 이곳에 오답노트로 보내 드립니다. (학부모님의 AI 분석 동의가 필요합니다.)</p>`;
    }
    const open = items.filter(a => !a.fixed_at), done = items.filter(a => a.fixed_at);
    const count = {};
    open.forEach(a => { count[a.error_type] = (count[a.error_type] || 0) + 1; });
    const summary = Object.entries(count).sort((x, y) => y[1] - x[1]).map(([t, n]) => `<span class="tag">${esc(t)} ${n}개</span>`).join(' ');
    return `<h2>🔍 선생님 오답노트 <span class="muted">다시 볼 것 ${open.length}개</span></h2>
      ${summary ? `<div>보완할 부분: ${summary}</div>` : ''}
      <ul class="list">${open.length ? open.map(card).join('') : '<li class="muted">다시 볼 오답을 모두 풀었습니다.</li>'}</ul>
      ${done.length ? `<details><summary>보관한 오답 기록 ${done.length}개</summary><ul class="list">${done.map(card).join('')}</ul></details>` : ''}`;
  }

  async function signed(bucket, path) {
    const { data } = await sb.storage.from(bucket).createSignedUrl(path, 3600);
    return data ? data.signedUrl : null;
  }

  async function loadPhotos(root, getUrl = signed) {
    for (const node of root.querySelectorAll('[data-wimg]')) {
      const url = await getUrl(node.dataset.bucket, node.dataset.wimg);
      if (!url) continue;
      if (node.tagName === 'IMG') node.src = url; else node.href = url;
    }
  }

  // 종이 오답노트: 새 창에 한 장으로 인쇄 (빈 풀이 칸 포함)
  function print(a, who) {
    const w = window.open('', '_blank');
    if (!w) return false;
    w.document.write(`<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8"><title>오답노트</title><style>
      body{font-family:'Apple SD Gothic Neo','Malgun Gothic',sans-serif;margin:20px;color:#111;line-height:1.6}
      h1{font-size:20px;margin:0}.meta{color:#555;font-size:13px}
      tr{break-inside:avoid}.space{height:220px}
      ${NOTE_CSS}</style></head><body>
      <h1>📝 오답노트</h1>
      <div class="meta">이름: ${esc(who || '')} &nbsp; 기록한 날: ${esc(dateOf(a))}</div>
      ${body(a, `<tr><th scope="row">다시 푼 풀이</th><td class="space"></td></tr>
        <tr><th scope="row">복습 기록</th><td>1차 ☐ ( 월 일)&nbsp;&nbsp; 2차 ☐ ( 월 일)&nbsp;&nbsp; 3차 ☐ ( 월 일)</td></tr>
        <tr><th scope="row">내가 알게 된 점</th><td style="height:60px"></td></tr>`)}
      </body></html>`);
    w.document.close();
    w.focus();
    w.print();
    return true;
  }

  window.ARKWrong = { box, card, photos, loadPhotos, print, PARTS };
})();
