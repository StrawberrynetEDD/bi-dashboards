/** popup.js — extension 面板 */

const $ = (id) => document.getElementById(id);

/** 版本號唯一來源：manifest.json，改版只改嗰度 */
const VERSION = chrome.runtime.getManifest().version;

function fmtTime(ms) {
  if (!ms) return '—';
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function remaining(ms) {
  if (!ms) return '';
  const diff = ms - Date.now();
  if (diff <= 0) return '（已過期）';
  const min = Math.round(diff / 60000);
  if (min < 60) return `（剩 ${min} 分鐘）`;
  return `（剩 ${Math.floor(min / 60)} 小時 ${min % 60} 分）`;
}

function flash(text, kind = '') {
  const el = $('msg');
  el.textContent = text;
  el.className = `msg ${kind}`;
  if (kind) setTimeout(() => { el.textContent = ''; el.className = 'msg'; }, 2600);
}

function render(state) {
  const dot = $('dot');
  const text = $('statusText');
  const tokenEl = $('token');

  if (!state || !state.hasToken) {
    dot.className = 'dot bad';
    text.textContent = '未擷取到 Token';
    $('who').textContent = '—';
    $('tid').textContent = '—';
    $('exp').textContent = '—';
    $('verify').textContent = '—';
    tokenEl.value = '';
    return;
  }

  const info = state.info || {};
  const expired = info.expiresAtMs != null && info.expiresAtMs <= Date.now();
  const verify = state.verify;

  dot.className = `dot ${expired ? 'bad' : verify && verify.ok ? 'ok' : 'warn'}`;
  text.textContent = expired
    ? 'Token 已過期，請重新登入 Power BI'
    : verify && verify.ok
      ? 'Token 可用（已通過 API 實測）'
      : '已擷取 Token';

  $('who').textContent = info.userPrincipalName || info.name || '—';
  $('tid').textContent = info.tenantId || '—';
  $('exp').textContent = info.expiresAtMs
    ? fmtTime(info.expiresAtMs) + ' ' + remaining(info.expiresAtMs)
    : '—';

  if (verify) {
    $('verify').textContent = verify.ok
      ? `200 OK${verify.workspaceCount != null ? `（可見 ${verify.workspaceCount} 個 workspace）` : ''}`
      : `${verify.status || '連線失敗'} — ${verify.error || '未知錯誤'}`;
  } else {
    $('verify').textContent = '尚未驗證';
  }

  tokenEl.value = state.token || '';
}

async function refresh() {
  const state = await chrome.runtime.sendMessage({ type: 'GET_STATUS' });
  render(state);
  return state;
}

$('ver').textContent = `v${VERSION}`;

$('copy').addEventListener('click', async () => {  const token = $('token').value;
  if (!token) {
    flash('沒有 token 可複製', 'bad');
    return;
  }
  try {
    await navigator.clipboard.writeText(token);
    flash('已複製到剪貼簿', 'ok');
  } catch {
    $('token').select();
    flash('請按 Ctrl+C 複製', 'bad');
  }
});

$('verifyBtn').addEventListener('click', async () => {
  $('verifyBtn').disabled = true;
  flash('正在向 api.powerbi.com 驗證…');
  try {
    const res = await chrome.runtime.sendMessage({ type: 'REVERIFY' });
    if (!res || !res.ok) {
      flash(res && res.error === 'NO_TOKEN' ? '尚未擷取 token' : '驗證失敗', 'bad');
    } else {
      flash(res.verify.ok ? 'Token 可用' : res.verify.error || '驗證失敗', res.verify.ok ? 'ok' : 'bad');
    }
    await refresh();
  } finally {
    $('verifyBtn').disabled = false;
  }
});

$('clear').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'CLEAR_TOKEN' });
  render(null);
  flash('已清除', 'ok');
});

$('rescan').addEventListener('click', async () => {
  $('rescan').disabled = true;
  flash('正在叫 Power BI 分頁重新掃描…');
  try {
    const res = await chrome.runtime.sendMessage({ type: 'PBI_HARVEST_REQUEST', force: true });
    if (!res || !res.tabs) {
      flash('沒有開着的 Power BI 分頁，請先開啟並登入', 'bad');
    } else {
      // 給頁面一點時間回報，之後再讀一次狀態
      setTimeout(refresh, 1800);
      flash(`已在 ${res.tabs} 個分頁重新掃描`, 'ok');
    }
  } finally {
    setTimeout(() => { $('rescan').disabled = false; }, 2000);
  }
});

$('openPbi').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'OPEN_POWERBI', url: 'https://app.powerbi.com/home' });
  window.close();
});

$('manualSave').addEventListener('click', async () => {
  const raw = $('manual').value.trim();
  if (!raw) {
    flash('請先貼上 token', 'bad');
    return;
  }
  $('manualSave').disabled = true;
  flash('正在驗證…');
  try {
    const res = await chrome.runtime.sendMessage({ type: 'PBI_MANUAL_TOKEN', raw });
    if (res && res.ok) {
      flash('Token 可用，已儲存', 'ok');
      $('manual').value = '';
      await refresh();
    } else if (res && res.reason === 'expired') {
      flash('這個 token 已經過期', 'bad');
    } else if (res && res.reason === 'not-pbi') {
      flash('這個 token 不是 Power BI 的資源，或者 API 拒絕了它', 'bad');
    } else {
      flash((res && (res.error || res.reason)) || '驗證失敗', 'bad');
    }
  } finally {
    $('manualSave').disabled = false;
  }
});

refresh();

// 面板開着時，有新 token 就即時更新
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.pbiToken) refresh();
});

setInterval(refresh, 5000);
