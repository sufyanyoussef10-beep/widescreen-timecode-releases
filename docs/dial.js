// The analog half: a stopwatch dial drawn on a canvas.
// Outer ring  = seconds, sweeping red -> lime -> blue (the colours of the Widescreen mark)
// Hands       = hours (red), minutes (lime), seconds (blue, sweeping)
// Small dial  = frames
// Rings pulse out on every full minute, on START and on every MARK.
const TAU = Math.PI * 2;
const TOP = -Math.PI / 2;

export const COLORS = { red: '#ff5c5c', lime: '#d6ff6e', blue: '#5aa4ff', amber: '#ffb020', alert: '#ff2f4e' };

export class Dial {
  constructor(canvas) {
    this.c = canvas;
    this.g = canvas.getContext('2d');
    this.face = null;
    this.pulses = [];
    this.logo = new Image();
    this.logo.onload = () => { this.face = null; };
    this.logo.src = 'img/logo-mark.png';
    this.fps = 25;
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  resize() {
    const r = this.c.getBoundingClientRect();
    this.dpr = window.devicePixelRatio || 1;
    this.w = Math.max(1, r.width); this.h = Math.max(1, r.height);
    this.c.width = Math.round(this.w * this.dpr);
    this.c.height = Math.round(this.h * this.dpr);
    this.R = Math.min(this.w, this.h) / 2 * 0.94;
    this.cx = this.w / 2; this.cy = this.h / 2;
    this.face = null;
  }

  pulse(color, strength = 1) { this.pulses.push({ t: performance.now(), color, strength }); }

  // the parts that never move, drawn once into an off-screen layer
  buildFace() {
    const { R, dpr } = this;
    const size = Math.ceil(R * 2.2);
    const cv = document.createElement('canvas');
    cv.width = Math.ceil(size * dpr); cv.height = Math.ceil(size * dpr);
    const g = cv.getContext('2d');
    g.scale(dpr, dpr);
    g.translate(size / 2, size / 2);

    // disc
    const disc = g.createRadialGradient(0, -R * 0.35, R * 0.1, 0, 0, R);
    disc.addColorStop(0, '#1b1c20');
    disc.addColorStop(1, '#0b0c0e');
    g.beginPath(); g.arc(0, 0, R * 0.885, 0, TAU); g.fillStyle = disc; g.fill();
    g.lineWidth = Math.max(1, R * 0.006); g.strokeStyle = 'rgba(255,255,255,.09)'; g.stroke();

    // ticks: 60 seconds, every 5th long, 5 sub ticks per second at large sizes
    const sub = R > 220 ? 5 : 1;
    for (let i = 0; i < 60 * sub; i++) {
      const a = TOP + (i / (60 * sub)) * TAU;
      const sec = i % sub === 0;
      const big = sec && (i / sub) % 5 === 0;
      const r1 = R * 0.86;
      const r0 = big ? R * 0.765 : sec ? R * 0.81 : R * 0.84;
      g.beginPath();
      g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
      g.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
      g.lineWidth = big ? R * 0.012 : sec ? R * 0.005 : R * 0.0025;
      g.strokeStyle = big ? '#f2f2f4' : sec ? 'rgba(255,255,255,.45)' : 'rgba(255,255,255,.18)';
      g.lineCap = 'round';
      g.stroke();
    }

    // numbers 5 ... 60
    g.font = `600 ${R * 0.074}px "Segoe UI Variable Display", "Segoe UI", sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let n = 1; n <= 12; n++) {
      const a = TOP + (n / 12) * TAU;
      g.fillStyle = n === 12 ? COLORS.lime : '#d9dadd';
      g.fillText(String(n * 5), Math.cos(a) * R * 0.67, Math.sin(a) * R * 0.67);
    }

    // logo + name
    if (this.logo.complete && this.logo.naturalWidth) {
      const lw = R * 0.26; const lh = lw * (this.logo.naturalHeight / this.logo.naturalWidth);
      g.drawImage(this.logo, -lw / 2, -R * 0.36 - lh / 2, lw, lh);
    }
    g.font = `400 ${R * 0.04}px "Segoe UI", sans-serif`;
    g.fillStyle = '#7d7f84';
    spaced(g, 'TIME CODE', 0, -R * 0.235, R * 0.014);

    // frames sub-dial
    const sy = R * 0.36; const sr = R * 0.17;
    g.beginPath(); g.arc(0, sy, sr, 0, TAU); g.fillStyle = '#08090a'; g.fill();
    g.lineWidth = R * 0.004; g.strokeStyle = 'rgba(255,255,255,.12)'; g.stroke();
    const fps = this.fps;
    for (let i = 0; i < fps; i++) {
      const a = TOP + (i / fps) * TAU;
      const big = i % 5 === 0;
      g.beginPath();
      g.moveTo(Math.cos(a) * sr * (big ? 0.72 : 0.82), sy + Math.sin(a) * sr * (big ? 0.72 : 0.82));
      g.lineTo(Math.cos(a) * sr * 0.92, sy + Math.sin(a) * sr * 0.92);
      g.lineWidth = big ? R * 0.006 : R * 0.003;
      g.strokeStyle = big ? 'rgba(255,255,255,.7)' : 'rgba(255,255,255,.3)';
      g.stroke();
    }
    g.font = `700 ${R * 0.028}px "Segoe UI", sans-serif`;
    g.fillStyle = '#6d6f74';
    spaced(g, 'FRAMES', 0, sy + sr * 0.42, R * 0.008);

    this.face = { cv, size };
  }

  /**
   * @param v.ms       the time shown, in ms (always positive)
   * @param v.running  is the clock running
   * @param v.fps      frames per second
   * @param v.alert    '' | 'warn' | 'over'
   * @param v.progress countdown: part of the countdown still left (0..1), else null
   */
  draw(v) {
    if (v.fps !== this.fps) { this.fps = v.fps; this.face = null; }
    if (!this.face) this.buildFace();
    const { g, R, cx, cy, dpr } = this;
    const now = performance.now();
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, this.w, this.h);

    const ms = Math.max(0, v.ms);
    const secF = (ms / 1000) % 60;           // 0..60, smooth
    const minF = (ms / 60000) % 60;
    const hourF = (ms / 3600000) % 12;
    const frame = Math.floor(((ms % 1000) * v.fps) / 1000);
    const alertCol = v.alert === 'over' ? COLORS.alert : v.alert === 'warn' ? COLORS.amber : null;

    g.save();
    g.translate(cx, cy);

    // soft glow behind the dial
    const glow = g.createRadialGradient(0, 0, R * 0.6, 0, 0, R * 1.15);
    glow.addColorStop(0, 'rgba(90,164,255,0)');
    glow.addColorStop(0.7, alertCol ? hexA(alertCol, v.running ? 0.16 : 0.08) : `rgba(90,164,255,${v.running ? 0.1 : 0.04})`);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = glow;
    g.fillRect(-R * 1.2, -R * 1.2, R * 2.4, R * 2.4);

    // pulses
    this.pulses = this.pulses.filter((p) => now - p.t < 1400);
    for (const p of this.pulses) {
      const k = (now - p.t) / 1400;
      const e = 1 - Math.pow(1 - k, 3);
      g.beginPath();
      g.arc(0, 0, R * (0.88 + e * 0.3), 0, TAU);
      g.lineWidth = R * 0.02 * (1 - k) * p.strength;
      g.strokeStyle = hexA(p.color, 0.7 * (1 - k));
      g.stroke();
    }

    g.drawImage(this.face.cv, -this.face.size / 2, -this.face.size / 2, this.face.size, this.face.size);

    // seconds ring
    const rr = R * 0.935; const rw = R * 0.045;
    g.beginPath(); g.arc(0, 0, rr, 0, TAU); g.lineWidth = rw; g.strokeStyle = 'rgba(255,255,255,.05)'; g.stroke();
    const end = TOP + (secF / 60) * TAU;
    if (secF > 0.001) {
      let paint;
      if (alertCol) paint = alertCol;
      else {
        paint = g.createConicGradient(TOP, 0, 0);
        paint.addColorStop(0, COLORS.red);
        paint.addColorStop(0.5, COLORS.lime);
        paint.addColorStop(1, COLORS.blue);
      }
      g.save();
      g.shadowColor = alertCol || colorAt(secF / 60);
      g.shadowBlur = R * 0.06;
      g.beginPath(); g.arc(0, 0, rr, TOP, end); g.lineWidth = rw; g.lineCap = 'round'; g.strokeStyle = paint; g.stroke();
      g.restore();
      // bright head
      g.save();
      g.shadowColor = '#fff'; g.shadowBlur = R * 0.05;
      g.beginPath(); g.arc(Math.cos(end) * rr, Math.sin(end) * rr, rw * 0.42, 0, TAU); g.fillStyle = '#fff'; g.fill();
      g.restore();
    }

    // countdown: what is left of the whole countdown, thin ring outside
    if (v.progress != null) {
      const pr = R * 0.995;
      g.beginPath(); g.arc(0, 0, pr, 0, TAU); g.lineWidth = R * 0.012; g.strokeStyle = 'rgba(255,255,255,.06)'; g.stroke();
      if (v.progress > 0) {
        g.beginPath(); g.arc(0, 0, pr, TOP, TOP + v.progress * TAU);
        g.strokeStyle = alertCol || COLORS.lime; g.lineCap = 'round'; g.stroke();
      }
    }

    // minutes arc, inside the numbers
    const mr = R * 0.56;
    g.beginPath(); g.arc(0, 0, mr, 0, TAU); g.lineWidth = R * 0.012; g.strokeStyle = 'rgba(255,255,255,.05)'; g.stroke();
    if (minF > 0.0005) {
      g.beginPath(); g.arc(0, 0, mr, TOP, TOP + (minF / 60) * TAU);
      g.strokeStyle = hexA(alertCol || COLORS.lime, 0.75); g.lineCap = 'round'; g.stroke();
    }

    // frames hand
    const sy = R * 0.36; const sr = R * 0.17;
    const fa = TOP + (frame / v.fps) * TAU;
    g.save();
    g.translate(0, sy);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(fa) * sr * 0.86, Math.sin(fa) * sr * 0.86);
    g.lineWidth = R * 0.008; g.strokeStyle = '#ffffff'; g.lineCap = 'round'; g.stroke();
    g.beginPath(); g.arc(0, 0, R * 0.014, 0, TAU); g.fillStyle = '#fff'; g.fill();
    g.font = `700 ${R * 0.05}px "Segoe UI Variable Display", "Segoe UI", sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#e9e9ec';
    g.fillText(String(frame).padStart(2, '0'), 0, -sr * 0.42);
    g.restore();

    // hands
    hand(g, TOP + (hourF / 12) * TAU, R * 0.36, R * 0.032, alertCol || COLORS.red, R);
    hand(g, TOP + (minF / 60) * TAU, R * 0.58, R * 0.022, alertCol || COLORS.lime, R);
    const sa = TOP + (secF / 60) * TAU;
    g.save();
    g.shadowColor = alertCol || COLORS.blue; g.shadowBlur = R * 0.04;
    g.beginPath();
    g.moveTo(-Math.cos(sa) * R * 0.16, -Math.sin(sa) * R * 0.16);
    g.lineTo(Math.cos(sa) * R * 0.86, Math.sin(sa) * R * 0.86);
    g.lineWidth = R * 0.009; g.strokeStyle = alertCol || COLORS.blue; g.lineCap = 'round'; g.stroke();
    g.beginPath(); g.arc(-Math.cos(sa) * R * 0.12, -Math.sin(sa) * R * 0.12, R * 0.022, 0, TAU); g.fillStyle = alertCol || COLORS.blue; g.fill();
    g.restore();

    // hub
    g.beginPath(); g.arc(0, 0, R * 0.04, 0, TAU); g.fillStyle = '#f4f4f6'; g.fill();
    g.beginPath(); g.arc(0, 0, R * 0.018, 0, TAU); g.fillStyle = alertCol || COLORS.blue; g.fill();

    g.restore();
  }
}

function hand(g, a, len, w, color, R) {
  g.save();
  g.shadowColor = color; g.shadowBlur = R * 0.03;
  g.rotate(a);
  g.beginPath();
  g.moveTo(-R * 0.05, -w / 2);
  g.lineTo(len, -w * 0.28);
  g.lineTo(len + w * 0.4, 0);
  g.lineTo(len, w * 0.28);
  g.lineTo(-R * 0.05, w / 2);
  g.closePath();
  g.fillStyle = color;
  g.fill();
  g.restore();
}

function spaced(g, text, x, y, track) {
  const chars = [...text];
  const widths = chars.map((c) => g.measureText(c).width);
  const total = widths.reduce((a, b) => a + b, 0) + track * (chars.length - 1);
  let px = x - total / 2;
  const align = g.textAlign;
  g.textAlign = 'left';
  chars.forEach((c, i) => { g.fillText(c, px, y); px += widths[i] + track; });
  g.textAlign = align;
}

function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

// colour of the seconds ring at a point 0..1 (red -> lime -> blue)
function colorAt(k) {
  const mix = (a, b, t) => {
    const A = parseInt(a.slice(1), 16); const B = parseInt(b.slice(1), 16);
    const ch = (s) => Math.round(((A >> s) & 255) * (1 - t) + ((B >> s) & 255) * t);
    return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
  };
  return k < 0.5 ? mix(COLORS.red, COLORS.lime, k * 2) : mix(COLORS.lime, COLORS.blue, (k - 0.5) * 2);
}
