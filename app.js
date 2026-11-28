const API = (window.APP_CONFIG.API_URL || '').trim();
const $ = id => document.getElementById(id);
const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
let registration = null, subscription = null, vapidKey = null, busy = false;

function toast(text) {
  const t = $('toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(t.timer);
  t.timer = setTimeout(() => t.classList.remove('show'), 3500);
}

async function api(action, data) {
  // Không đặt Content-Type để tránh preflight CORS (Apps Script không xử lý OPTIONS).
  const res = await fetch(API, { method: 'POST', body: JSON.stringify({ action, ...data }) });
  const json = await res.json();
  if (!json.ok) throw new Error(json.error || 'Lỗi máy chủ');
  return json;
}

const toBytes = b64 => Uint8Array.from(
  atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4)), c => c.charCodeAt(0));

const sameKey = (buf, bytes) => {
  const a = new Uint8Array(buf || []);
  return a.length === bytes.length && a.every((v, i) => v === bytes[i]);
};

function render() {
  const perm = 'Notification' in window ? Notification.permission : 'không hỗ trợ';
  let status;
  if (!standalone) status = 'Hãy thêm app vào màn hình chính rồi mở từ icon.';
  else if (!supported) status = 'Thiết bị chưa hỗ trợ (cần iOS 16.4 trở lên).';
  else if (perm === 'denied') status = 'Đã bị chặn. Vào Cài đặt iPhone → Thông báo → App Mẫu để bật lại.';
  else if (subscription) status = 'Đã bật trên thiết bị này.';
  else if (!API) status = 'Chưa cấu hình máy chủ trong config.js. Bạn vẫn thử được thông báo cục bộ.';
  else if (!vapidKey) status = 'Chưa kết nối được máy chủ.';
  else status = 'Chưa bật.';

  $('installCard').hidden = standalone;
  $('pushStatus').textContent = status;
  const ready = supported && registration && perm !== 'denied' && !busy;
  $('btnSubscribe').disabled = !(ready && standalone && vapidKey && !subscription);
  $('btnTest').disabled = !(ready && API && subscription);
  $('btnLocal').disabled = !ready;
  $('btnUnsubscribe').disabled = !subscription || busy;
  $('sMode').textContent = standalone ? 'Ứng dụng' : 'Trình duyệt';
  $('sPerm').textContent = { granted: 'Đã cho phép', denied: 'Đã chặn', default: 'Chưa hỏi' }[perm] || perm;
  $('sApi').textContent = API ? (vapidKey ? 'Đã kết nối' : 'Chưa kết nối') : 'Chưa cấu hình';
  $('sNet').textContent = navigator.onLine ? 'Trực tuyến' : 'Ngoại tuyến';
}

async function action(fn) {
  busy = true; render();
  try { await fn(); } catch (e) { toast(e.message || String(e)); }
  busy = false; render();
}

$('btnSubscribe').onclick = () => action(async () => {
  // iOS yêu cầu xin quyền ngay trong thao tác chạm, nên khoá VAPID đã được tải sẵn.
  if (await Notification.requestPermission() !== 'granted') return;
  subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true, applicationServerKey: toBytes(vapidKey)
  });
  await api('subscribe', { subscription: subscription.toJSON() });
  toast('Đã bật thông báo');
});

$('btnTest').onclick = () => action(async () => {
  await api('subscribe', { subscription: subscription.toJSON() });
  await api('test', { endpoint: subscription.endpoint });
  toast('Đã gửi, chờ vài giây');
});

$('btnLocal').onclick = () => action(async () => {
  if (await Notification.requestPermission() !== 'granted') return;
  await registration.showNotification('Thông báo cục bộ', { body: 'App đã hiển thị được thông báo.', icon: 'icon-192.png' });
});

$('btnUnsubscribe').onclick = () => action(async () => {
  const endpoint = subscription.endpoint;
  await subscription.unsubscribe();
  subscription = null;
  if (API) await api('unsubscribe', { endpoint });
  toast('Đã tắt thông báo');
});

$('btnClear').onclick = async () => { await DB.clear(); loadInbox(); };

async function loadInbox() {
  const items = (await DB.all()).reverse();
  const list = $('list');
  list.textContent = '';
  if (!items.length) {
    list.innerHTML = '<div class="card sub">Chưa có thông báo nào.</div>';
    return;
  }
  for (const m of items) {
    const card = document.createElement('div');
    card.className = 'card msg';
    for (const [tag, text] of [['b', m.title], ['div', m.body], ['small', new Date(m.time).toLocaleString('vi-VN')]]) {
      const el = document.createElement(tag);
      el.textContent = text;
      card.appendChild(el);
    }
    list.appendChild(card);
  }
}

document.querySelectorAll('nav button').forEach(b => b.onclick = () => {
  document.querySelectorAll('nav button, section').forEach(e => e.classList.remove('active'));
  b.classList.add('active');
  $(b.dataset.tab).classList.add('active');
  document.querySelector('main').scrollTop = 0;
  if (b.dataset.tab === 'inbox') loadInbox();
});

function onResume() {
  if (document.visibilityState !== 'visible') return;
  if (navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {});
  loadInbox();
  render();
}
document.addEventListener('visibilitychange', onResume);
addEventListener('online', render);
addEventListener('offline', render);

async function start() {
  render(); onResume();
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.addEventListener('message', loadInbox);
  await navigator.serviceWorker.register('sw.js');
  registration = await navigator.serviceWorker.ready;
  if (registration.pushManager) subscription = await registration.pushManager.getSubscription();
  render();
  if (API) {
    try {
      const json = await (await fetch(API + '?action=key')).json();
      vapidKey = json.publicKey;
      if (subscription) {
        if (!sameKey(subscription.options.applicationServerKey, toBytes(vapidKey))) {
          await subscription.unsubscribe();   // máy chủ đã đổi khoá, cần đăng ký lại
          subscription = null;
        } else {
          await api('subscribe', { subscription: subscription.toJSON() });
        }
      }
    } catch (e) { toast('Không kết nối được máy chủ'); }
  }
  render();
}
start().catch(e => toast(e.message));
