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
    + '@media (max-width:520px){.wa-note th{width:84px;padding:8px 6px}}'
    + '.wa-crop{position:relative;overflow:hidden;width:100%;border:1px solid #c9cedb;break-inside:avoid}'
    + '.wa-crop img{position:absolute;left:0;top:0;width:100%;max-width:none;height:auto}';
  if (typeof document !== 'undefined') {
    const style = document.createElement('style');
    style.textContent = NOTE_CSS;
    document.head.appendChild(style);
  }

  // 이 자료의 사진 전부 [{bucket, path}] (사진 번호 순서)
  function allPhotos(a) {
    let bucket = 'study-log-images', paths = [];
    if (a.wrong_notes) { bucket = 'wrong-note-images'; paths = a.wrong_notes.image_paths || []; }
    else if (a.study_logs) {
      const rows = (a.study_logs.study_log_images || []).slice().sort((x, y) => (x.sort_order || 0) - (y.sort_order || 0));
      paths = rows.length ? rows.map(r => r.image_path) : (a.study_logs.image_path ? [a.study_logs.image_path] : []);
    }
    return paths.map(path => ({ bucket, path }));
  }

  // 이 분석에 붙일 사진 — 사진 번호가 맞으면 그 한 장, 아니면 전부
  function photos(a) {
    const all = allPhotos(a);
    return a.photo_no && all[a.photo_no - 1] ? [all[a.photo_no - 1]] : all;
  }

  // 문제 부분 위치가 저장돼 있으면 {bucket, path, box}
  function cropOf(a) {
    const b = a.problem_box, p = a.photo_no && allPhotos(a)[a.photo_no - 1];
    return b && p && b.w > 0 && b.h > 0 ? { ...p, box: b } : null;
  }
  const cropHtml = c => `<div class="wa-crop" data-x="${+c.box.x}" data-y="${+c.box.y}" data-w="${+c.box.w}" data-h="${+c.box.h}"><img alt="문제 사진" data-wimg="${esc(c.path)}" data-bucket="${c.bucket}"></div>`;
  // 사진이 불러와지면 문제 부분만 보이도록 맞춘다
  function fitCrop(img) {
    const f = img.parentElement, { x, y, w, h } = f.dataset;
    const ratio = (w * img.naturalWidth) / (h * img.naturalHeight);
    f.style.aspectRatio = String(ratio);
    f.style.maxWidth = Math.round(Math.max(360 * ratio, 220)) + 'px';
    img.style.width = (100 / w) + '%';
    img.style.left = (-x / w * 100) + '%';
    img.style.top = (-y / h * 100) + '%';
  }

  const dateOf = a => String(a.published_at || a.created_at || '').slice(5, 10).replace('-', '/');
  const row = (label, value) => `<tr><th scope="row">${label}</th><td>${value}</td></tr>`;
  const body = (a, extra = '', head = '') => `<table class="wa-note">
    ${head}
    ${row('교재·문제', esc(a.location || '-'))}
    ${row('오답 유형', esc(a.error_type))}
    ${PARTS.filter(([k]) => a[k]).map(([k, label]) => row(label, esc(a[k]))).join('')}
    ${extra}</table>`;

  function card(a) {
    const pics = photos(a);
    return `<li data-wa="${esc(a.id)}">
      <div class="row sp"><div><strong>📝 오답노트</strong> <span class="tag">${esc(dateOf(a))}</span> ${a.fixed_at ? '<span class="tag ok">복습 완료</span>' : ''}</div>
        <div class="row"><button class="sbtn" data-act="${a.fixed_at ? 'waundo' : 'wadone'}" data-id="${esc(a.id)}">${a.fixed_at ? '다시 볼 오답으로' : '다시 풀었어요'}</button>
        <button class="sbtn" data-act="waprint" data-id="${esc(a.id)}">PDF·인쇄</button></div></div>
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

  /* ---------- 인쇄·PDF ---------- */
  const SHEET_CSS = "body{font-family:'Apple SD Gothic Neo','Malgun Gothic',sans-serif;margin:20px;color:#111;line-height:1.6}"
    + 'h1{font-size:20px;margin:0}h2{font-size:16px;margin:0 0 4px}.meta{color:#555;font-size:13px;margin-bottom:12px}'
    + '.bar{background:#f4f6fb;border-radius:10px;padding:12px;margin-bottom:16px;font-size:13px}.bar button{font:inherit;font-weight:800;padding:10px 18px;border:0;border-radius:8px;background:#0e1730;color:#fff;cursor:pointer}'
    + '.q{break-inside:avoid;border-top:2px solid #111;padding-top:8px;margin-bottom:18px}.q .txt{white-space:pre-wrap}.hint{color:#666;font-size:12.5px}'
    + '.work{height:230px;border:1px dashed #aab;border-radius:8px;margin-top:8px;padding:4px 8px;color:#999;font-size:12px}.chk{font-size:13px;margin-top:6px}'
    + '.note + .note{break-before:page;margin-top:24px}tr{break-inside:avoid}.space{height:200px}.pic{max-width:100%;max-height:260px;margin:2px 6px 2px 0}'
    + '@media print{.bar{display:none}body{margin:0}}';
  const REVIEW_ROWS = '<tr><th scope="row">다시 푼 풀이</th><td class="space"></td></tr>'
    + '<tr><th scope="row">복습 기록</th><td>1차 ☐ ( 월 일)&nbsp;&nbsp; 2차 ☐ ( 월 일)&nbsp;&nbsp; 3차 ☐ ( 월 일)</td></tr>'
    + '<tr><th scope="row">내가 알게 된 점</th><td style="height:60px"></td></tr>';
  const short = d => String(d || '').slice(5, 10).replace('-', '/');
  const today = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

  // 문제만: 분석·풀이 설계·원인은 빼고 문제와 풀 칸만
  function problemSheet(analyses, notes) {
    // 같은 문제가 두 번 나오지 않게: 분석된 오답 기록, 또는 "○번"까지 똑같은 기록은 뺀다
    const key = s => String(s || '').replace(/\s+/g, '');
    const covered = new Set(analyses.map(a => a.wrong_note_id).filter(Boolean));
    const same = new Set(analyses.map(a => key(a.location)).filter(k => k.includes('번')));
    const list = [
      ...analyses.map(a => ({ day: String(a.published_at || a.created_at || ''), title: a.location || '오답', crop: cropOf(a), text: a.problem })),
      ...notes.filter(n => !covered.has(n.id) && !same.has(key(n.location))).map(n => ({ day: String(n.study_date || ''), title: n.location, crop: null, text: n.conditions }))
    ].sort((x, y) => y.day.localeCompare(x.day));
    return list.map((q, i) => `<section class="q"><div><strong>문제 ${i + 1}.</strong> ${esc(q.title)} <span class="hint">${esc(short(q.day))}</span></div>
      ${q.crop ? cropHtml(q.crop) : `${q.text ? `<div class="txt">${esc(q.text)}</div>` : ''}<div class="hint">교재를 펴고 문제를 확인한 뒤 풀어 보세요.</div>`}
      <div class="work">풀이</div><div class="chk">결과: ☐ 맞았어요 &nbsp; ☐ 다시 볼 것</div></section>`).join('');
  }

  // 오답노트 전체: 선생님 분석 + 직접 기록한 오답
  function noteSheet(analyses, notes) {
    const teacher = analyses.map(a => {
      const c = cropOf(a);
      return `<section class="note"><h2>오답노트 <span class="hint">${esc(dateOf(a))}</span></h2>${body(a, REVIEW_ROWS, c ? row('문제', cropHtml(c)) : '')}</section>`;
    });
    const own = notes.map(n => `<section class="note"><h2>직접 기록한 오답 <span class="hint">${esc(short(n.study_date))}</span></h2><table class="wa-note">
      ${row('교재·문제', esc(n.location))}
      ${n.conditions ? row('조건 정리', esc(n.conditions)) : ''}
      ${n.solution_plan ? row('풀이 설계', esc(n.solution_plan)) : ''}
      ${(n.image_paths || []).length ? row('사진', n.image_paths.map(p => `<img class="pic" alt="오답 사진" data-wimg="${esc(p)}" data-bucket="wrong-note-images">`).join('')) : ''}
      ${REVIEW_ROWS}</table></section>`);
    return [...teacher, ...own].join('');
  }

  // 새 창에 문서를 만들고 인쇄 창을 연다 (인쇄 창에서 "PDF로 저장"). 팝업이 막히면 null.
  function print({ mode = 'note', analyses = [], notes = [], who = '', getUrl = signed }) {
    const w = window.open('', '_blank');   // 누른 순간에 열어야 팝업 차단에 걸리지 않는다
    if (!w) return null;
    const title = mode === 'problem' ? '오답 문제' : '오답노트';
    w.document.write(`<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc([title.replace(' ', ''), who, today()].filter(Boolean).join('_'))}</title><style>${SHEET_CSS}${NOTE_CSS}</style></head><body></body></html>`);
    w.document.close();
    w.document.body.innerHTML = `<div class="bar"><button type="button" id="go">PDF로 저장 · 인쇄</button>
      <div id="state">사진을 준비하고 있어요...</div></div>
      <h1>📝 ${title}</h1><div class="meta">이름: ${esc(who)} &nbsp; 뽑은 날: ${today()}</div>
      ${mode === 'problem' ? problemSheet(analyses, notes) : noteSheet(analyses, notes)}`;
    w.document.getElementById('go').onclick = () => w.print();
    const imgs = [...w.document.querySelectorAll('img')];
    const ready = imgs.map(img => new Promise(done => {
      img.onload = () => { if (img.parentElement.classList.contains('wa-crop')) fitCrop(img); done(); };
      img.onerror = () => { img.replaceWith('(사진을 불러오지 못했어요)'); done(); };
    }));
    return (async () => {
      try { await loadPhotos(w.document.body, getUrl); } catch {}
      imgs.filter(i => !i.getAttribute('src')).forEach(i => i.onerror());
      await Promise.race([Promise.all(ready), new Promise(r => setTimeout(r, 15000))]);
      if (w.closed) return w;
      w.document.getElementById('state').textContent = '인쇄 창의 "대상(프린터)"에서 "PDF로 저장"을 고르면 파일로 남아요.';
      w.focus();
      w.print();
      return w;
    })();
  }

  window.ARKWrong = { box, card, photos, allPhotos, loadPhotos, print, PARTS };
})();
