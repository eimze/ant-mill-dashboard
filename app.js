// --- $ANT "Mill Watch" ---
// Two feed modes:
//  - "sim": local random-walk generator (default, no setup needed)
//  - "live": polls a real quote from a provider using a key the visitor
//            supplies themselves, stored only in this browser's localStorage.
// Either way, the mill wheel / chart / stats are driven by the same
// `state.price` history, so the rest of the app doesn't care which mode it's in.

const LS_PROVIDER = 'ant_feed_provider';
const LS_APIKEY = 'ant_feed_apikey';
const POLL_MS = 20000;     // real-quote poll interval (safe for free tiers)
const FAST_TICK_MS = 650;  // cosmetic smoothing tick for sim + interpolation

const state = {
  mode: 'sim',             // 'sim' | 'live'
  price: 184.20,
  open: 184.20,
  high: 184.20,
  low: 184.20,
  volume: 0,
  history: [],
  momentum: 0,
  volatility: 0.02,
  // live-mode interpolation
  interpStart: 184.20,
  interpEnd: 184.20,
  interpStartedAt: 0,
  liveFailStreak: 0
};

const MAX_POINTS = 90;

function lerp(a, b, t) { return a + (b - a) * t; }
function clamp01(x) { return Math.max(0, Math.min(1, x)); }

function applyReturn(prevPrice, newPrice) {
  const ret = prevPrice ? (newPrice - prevPrice) / prevPrice : 0;
  state.momentum = state.momentum * 0.82 + ret * 0.18;
  state.volatility = state.volatility * 0.85 + Math.abs(ret) * 0.15;
  state.price = newPrice;
  state.high = Math.max(state.high, newPrice);
  state.low = Math.min(state.low, newPrice);
  state.history.push(newPrice);
  if (state.history.length > MAX_POINTS) state.history.shift();
}

// ---------- SIM MODE ----------
function simTick() {
  const regime = Math.sin(Date.now() / 14000) * 0.15;
  const noise = (Math.random() - 0.5) * 1.1;
  const newPrice = Math.max(1, state.price + regime + noise);
  const prev = state.price;
  applyReturn(prev, newPrice);
  state.volume += Math.round(800 + Math.random() * 4000);
  render();
}

// ---------- LIVE MODE ----------
async function fetchQuote(provider, key) {
  if (provider === 'finnhub') {
    const res = await fetch(`https://finnhub.io/api/v1/quote?symbol=ANT&token=${encodeURIComponent(key)}`);
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || `HTTP ${res.status}`);
    if (typeof data.c !== 'number' || data.c === 0) throw new Error('No price returned (bad symbol or key)');
    return { price: data.c, open: data.o, high: data.h, low: data.l };
  }
  if (provider === 'twelvedata') {
    const res = await fetch(`https://api.twelvedata.com/quote?symbol=ANT&apikey=${encodeURIComponent(key)}`);
    const data = await res.json();
    if (!res.ok || data.status === 'error') throw new Error(data.message || `HTTP ${res.status}`);
    return {
      price: parseFloat(data.close),
      open: parseFloat(data.open),
      high: parseFloat(data.high),
      low: parseFloat(data.low),
      volume: data.volume ? parseInt(data.volume, 10) : undefined
    };
  }
  throw new Error('Unknown provider');
}

let livePollHandle = null;

async function liveTick() {
  const provider = localStorage.getItem(LS_PROVIDER) || 'finnhub';
  const key = localStorage.getItem(LS_APIKEY);
  if (!key) { setMode('sim'); return; }

  try {
    const q = await fetchQuote(provider, key);
    state.liveFailStreak = 0;
    setStatus('live', `LIVE · ${provider.toUpperCase()}`);
    document.getElementById('feedMsg').textContent = '';

    if (Number.isFinite(q.open)) state.open = q.open;
    if (Number.isFinite(q.high)) state.high = Math.max(state.high, q.high);
    if (Number.isFinite(q.low)) state.low = state.low ? Math.min(state.low, q.low) : q.low;
    if (Number.isFinite(q.volume)) state.volume = q.volume;

    state.interpStart = state.price;
    state.interpEnd = q.price;
    state.interpStartedAt = performance.now();
  } catch (err) {
    state.liveFailStreak++;
    setStatus('error', 'FEED ERROR · USING SIM');
    document.getElementById('feedMsg').textContent = 'Live fetch failed: ' + err.message;
    if (state.liveFailStreak >= 3) {
      // keep retrying in the background, but don't leave the wheel frozen
      state.interpStart = state.price;
      state.interpEnd = state.price;
    }
  }
}

function setMode(mode) {
  state.mode = mode;
  if (livePollHandle) { clearInterval(livePollHandle); livePollHandle = null; }
  if (mode === 'live') {
    state.interpStart = state.price;
    state.interpEnd = state.price;
    state.interpStartedAt = performance.now();
    liveTick();
    livePollHandle = setInterval(liveTick, POLL_MS);
  } else {
    setStatus('sim', 'SIM FEED');
    document.getElementById('feedMsg').textContent = '';
  }
}

function setStatus(cls, text) {
  const el = document.getElementById('connStatus');
  el.className = 'status-pill ' + cls;
  el.innerHTML = '<span class="dot"></span> ' + text;
}

// the fast tick drives the wheel/chart smoothly regardless of mode
function fastTick() {
  if (state.mode === 'sim') { simTick(); return; }
  // live: interpolate toward the last fetched real price
  const t = clamp01((performance.now() - state.interpStartedAt) / POLL_MS);
  const target = lerp(state.interpStart, state.interpEnd, t);
  const prev = state.price;
  applyReturn(prev, target);
  render();
}

// ---------- DOM refs ----------
const priceMainEl = document.getElementById('priceMain');
const priceDeltaEl = document.getElementById('priceDelta');
const statOpen = document.getElementById('statOpen');
const statHigh = document.getElementById('statHigh');
const statLow = document.getElementById('statLow');
const statVol = document.getElementById('statVol');
const statGrist = document.getElementById('statGrist');
const statHealth = document.getElementById('statHealth');
const chart = document.getElementById('chart');
const ctx = chart.getContext('2d');

function fmtMoney(n) {
  return '$' + n.toFixed(2);
}
function fmtVol(n) {
  if (n > 1_000_000) return (n / 1_000_000).toFixed(2) + 'M';
  if (n > 1_000) return (n / 1_000).toFixed(1) + 'K';
  return String(n);
}

function render() {
  const first = state.history[0] ?? state.price;
  const delta = state.price - first;
  const pct = first ? (delta / first) * 100 : 0;
  const isUp = delta >= 0;

  priceMainEl.textContent = fmtMoney(state.price);
  priceDeltaEl.textContent = (isUp ? '+' : '') + delta.toFixed(2) + ' (' + (isUp ? '+' : '') + pct.toFixed(2) + '%)';
  priceDeltaEl.className = 'price-delta ' + (isUp ? 'up' : 'down');

  statOpen.textContent = fmtMoney(state.open);
  statHigh.textContent = fmtMoney(state.high);
  statLow.textContent = fmtMoney(state.low);
  statVol.textContent = fmtVol(state.volume);
  statGrist.textContent = fmtVol(Math.round(state.volume / 12)) + ' bu';
  const health = Math.max(0, Math.min(100, 100 - state.volatility * 4000));
  statHealth.textContent = Math.round(health) + '%';

  drawChart();
}

function drawChart() {
  const w = chart.width, h = chart.height;
  ctx.clearRect(0, 0, w, h);

  const pts = state.history;
  if (pts.length < 2) return;

  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const pad = (max - min) * 0.15 || 1;
  const lo = min - pad, hi = max + pad;

  const toX = i => (i / (MAX_POINTS - 1)) * w;
  const toY = v => h - ((v - lo) / (hi - lo)) * h;

  ctx.strokeStyle = 'rgba(94,122,148,0.15)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    const y = (h / 4) * i;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
  }

  const isUp = pts[pts.length - 1] >= pts[0];
  const lineColor = isUp ? '#35e28a' : '#ff5d6c';
  const fillTop = isUp ? 'rgba(53,226,138,0.25)' : 'rgba(255,93,108,0.25)';
  const fillBottom = isUp ? 'rgba(53,226,138,0.0)' : 'rgba(255,93,108,0.0)';

  ctx.beginPath();
  ctx.moveTo(toX(0), toY(pts[0]));
  const offset = MAX_POINTS - pts.length;
  pts.forEach((v, i) => ctx.lineTo(toX(i + offset), toY(v)));
  ctx.lineTo(toX(pts.length - 1 + offset), h);
  ctx.lineTo(toX(0 + offset), h);
  ctx.closePath();
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, fillTop);
  grad.addColorStop(1, fillBottom);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.beginPath();
  pts.forEach((v, i) => {
    const x = toX(i + offset), y = toY(v);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = lineColor;
  ctx.lineWidth = 2.5;
  ctx.lineJoin = 'round';
  ctx.stroke();

  const lastX = toX(pts.length - 1 + offset), lastY = toY(pts[pts.length - 1]);
  ctx.beginPath();
  ctx.arc(lastX, lastY, 4, 0, Math.PI * 2);
  ctx.fillStyle = lineColor;
  ctx.shadowColor = lineColor;
  ctx.shadowBlur = 10;
  ctx.fill();
  ctx.shadowBlur = 0;
}

// ---------- Mill wheel animation ----------
const wheel = document.getElementById('millWheel');
const splashesLayer = document.getElementById('splashes');
let wheelAngle = 0;
let lastFrame = performance.now();
let splashCooldown = 0;

function spawnSplash() {
  const ns = 'http://www.w3.org/2000/svg';
  const dot = document.createElementNS(ns, 'circle');
  const angle = Math.random() * Math.PI * 2;
  const r = 62 + Math.random() * 6;
  const x = 230 + Math.cos(angle) * r;
  const y = 195 + Math.sin(angle) * r;
  dot.setAttribute('cx', x);
  dot.setAttribute('cy', y);
  dot.setAttribute('r', 1.5 + Math.random() * 1.5);
  dot.setAttribute('class', 'splash-dot');
  dot.style.opacity = '0.9';
  splashesLayer.appendChild(dot);

  const vy = -(1 + Math.random() * 2);
  const vx = (Math.random() - 0.5) * 2;
  let t = 0;
  const anim = () => {
    t += 1;
    const cx = parseFloat(dot.getAttribute('cx')) + vx;
    const cy = parseFloat(dot.getAttribute('cy')) + vy + t * 0.08;
    dot.setAttribute('cx', cx);
    dot.setAttribute('cy', cy);
    dot.style.opacity = Math.max(0, 0.9 - t * 0.05);
    if (t < 18) requestAnimationFrame(anim);
    else dot.remove();
  };
  requestAnimationFrame(anim);
}

function frame(now) {
  const dt = Math.min(64, now - lastFrame);
  lastFrame = now;

  const speed = (state.momentum * 1400) + 10;
  wheelAngle += (speed * dt) / 1000;
  wheel.setAttribute('transform', `rotate(${wheelAngle} 230 195)`);

  splashCooldown -= dt;
  const splashRate = 120 - Math.min(100, state.volatility * 6000);
  if (splashCooldown <= 0) {
    spawnSplash();
    splashCooldown = Math.max(20, splashRate);
  }

  requestAnimationFrame(frame);
}

const waves = document.querySelectorAll('#waterWaves path');
let waveT = 0;
setInterval(() => {
  waveT += 0.3;
  waves.forEach((p, i) => {
    p.setAttribute('transform', `translate(${Math.sin(waveT + i) * 4}, 0)`);
  });
}, 60);

// ---------- Settings modal ----------
const backdrop = document.getElementById('settingsBackdrop');
const providerSelect = document.getElementById('providerSelect');
const apiKeyInput = document.getElementById('apiKeyInput');

function openModal() { backdrop.classList.add('open'); }
function closeModal() { backdrop.classList.remove('open'); }

document.getElementById('settingsBtn').addEventListener('click', openModal);
document.getElementById('closeSettingsBtn').addEventListener('click', closeModal);
backdrop.addEventListener('click', (e) => { if (e.target === backdrop) closeModal(); });

document.getElementById('saveKeyBtn').addEventListener('click', () => {
  const key = apiKeyInput.value.trim();
  const provider = providerSelect.value;
  if (!key) {
    document.getElementById('feedMsg').textContent = 'Paste a key first.';
    return;
  }
  localStorage.setItem(LS_PROVIDER, provider);
  localStorage.setItem(LS_APIKEY, key);
  state.liveFailStreak = 0;
  setMode('live');
  closeModal();
});

document.getElementById('clearKeyBtn').addEventListener('click', () => {
  localStorage.removeItem(LS_PROVIDER);
  localStorage.removeItem(LS_APIKEY);
  apiKeyInput.value = '';
  setMode('sim');
});

// ---------- boot ----------
(function boot() {
  const storedProvider = localStorage.getItem(LS_PROVIDER);
  const storedKey = localStorage.getItem(LS_APIKEY);
  if (storedProvider) providerSelect.value = storedProvider;
  if (storedKey) apiKeyInput.value = storedKey;

  state.history.push(state.price);
  render();
  requestAnimationFrame(frame);
  setInterval(fastTick, FAST_TICK_MS);

  setMode(storedKey ? 'live' : 'sim');
})();
