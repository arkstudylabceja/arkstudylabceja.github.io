// ARK STUDY LAB: 홈 화면에 추가(앱처럼 열기) 도우미
(function () {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (standalone) {
    // 앱으로 열면 홈페이지 첫 화면 대신 바로 기록장으로
    const page = location.pathname.split('/').pop();
    if (page === '' || page === 'index.html') location.replace('tracker.html');
    return;
  }
  let deferred = null;
  function button(label, onClick) {
    if (document.getElementById('arkInstall')) return;
    const b = document.createElement('button');
    b.id = 'arkInstall';
    b.type = 'button';
    b.textContent = label;
    b.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:50;background:#0b1631;color:#e8cf7a;border:1.5px solid #c9a227;border-radius:999px;padding:10px 16px;font:inherit;font-size:14px;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.18)';
    b.addEventListener('click', onClick);
    const close = document.createElement('span');
    close.textContent = ' ×';
    close.setAttribute('aria-label', '닫기');
    close.style.cssText = 'margin-left:6px;opacity:.7';
    close.addEventListener('click', ev => { ev.stopPropagation(); b.remove(); try { localStorage.setItem('arkInstallHide', '1'); } catch (e) {} });
    b.appendChild(close);
    document.body.appendChild(b);
  }
  let hidden = false;
  try { hidden = localStorage.getItem('arkInstallHide') === '1'; } catch (e) {}
  if (hidden) return;
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferred = e;
    button('📱 앱으로 설치', async () => {
      deferred.prompt();
      await deferred.userChoice;
      deferred = null;
      document.getElementById('arkInstall')?.remove();
    });
  });
  // 아이폰·아이패드 사파리는 설치 창이 없어서 방법을 알려 준다
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;
  if (ios) {
    window.addEventListener('load', () => button('📱 홈 화면에 추가하는 법', () => {
      alert('사파리 아래쪽의 공유 버튼(네모에 화살표)을 누른 뒤 "홈 화면에 추가"를 고르면 앱처럼 열 수 있어요.');
    }));
  }
})();
