// --- $ANT "Mill Watch" — fully simulated price feed, no real market data ---

const state = {
  price: 184.20,
  open: 184.20,
  high: 184.20,
  low: 184.20,
  volume: 0,
  history: [],
  momentum: 0,     // smoothed recent return, drives wheel speed/direction
  volatility: 0.02 // smoothed |return|, drives splash intensity
};

const MAX_POINTS = 90;

function tick() {
  // slow mean-reverting "regime" walk so it trends instead of pure noise
  const regime = Math.sin(Date.now() / 14000) * 0.15;
  const noise = (Math.random() - 0.5) * 1.1;
  const change = regime + noise;

  const prevPrice = state.price;
  state.price = Math.max(1, state.price + change);

  const ret = (state.price - prevPrice) / prevPrice;
  state.momentum = state.momentum * 0.82 + ret * 0.18;
  state.volatility = state.volatility * 0.85 + Math.abs(ret) * 0.15;

  state.high = Math.max(state.high, state.price);
  state.low = Math.min(state.low, state.price);
  state.volume += Math.round(800 + Math.random() * 4000);

  state.history.push(state.price);
  if (state.history.length > MAX_POINTS) state.history.shift();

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

  // grid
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

  // area fill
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

  // line
  ctx.beginPath();
  pts.forEach((v, i) => {
    const x = toX(i + offset), y = toY(v);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = lineColor;
  ctx.lineWidth = 2.5;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // leading dot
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

  // wheel speed/direction driven by momentum; base idle turn so it never fully stops
  const speed = (state.momentum * 1400) + 10; // deg/sec, min idle speed
  wheelAngle += (speed * dt) / 1000;
  wheel.setAttribute('transform', `rotate(${wheelAngle} 230 195)`);

  splashCooldown -= dt;
  const splashRate = 120 - Math.min(100, state.volatility * 6000); // ms between splashes, faster when volatile
  if (splashCooldown <= 0) {
    spawnSplash();
    splashCooldown = Math.max(20, splashRate);
  }

  requestAnimationFrame(frame);
}

// gentle wave bob on the water lines
const waves = document.querySelectorAll('#waterWaves path');
let waveT = 0;
setInterval(() => {
  waveT += 0.3;
  waves.forEach((p, i) => {
    p.setAttribute('transform', `translate(${Math.sin(waveT + i) * 4}, 0)`);
  });
}, 60);

// ---------- boot ----------
state.history.push(state.price);
render();
requestAnimationFrame(frame);
setInterval(tick, 650);
