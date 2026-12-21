// Индикатор загрузки на заставке: точечная волна, которая заполняется слева направо.
// Ход загрузки задаёт to(p), в конце волна выравнивается в сплошную линию.
const COLS = 41, ROWS = 7, STEP = 8, R = 1.7;
export const LOADER_W = COLS * STEP, LOADER_H = ROWS * STEP;

export function startLoader(canvas, { motion = true } = {}) {
  const css = getComputedStyle(document.documentElement), col = n => css.getPropertyValue(n).trim();
  const ink = col('--ink'), accent = col('--accent-rgb'), bright = col('--accent-2-rgb') || accent;
  const x = canvas.getContext('2d'), k = devicePixelRatio || 1;
  canvas.width = LOADER_W * k; canvas.height = LOADER_H * k;
  canvas.style.width = LOADER_W + 'px'; canvas.style.height = LOADER_H + 'px';
  let target = 0, p = 0, amp = motion ? 1 : 0, calm = !motion, raf = 0, last = 0;

  const dot = (c, r, rgb, a, size = R) => {
    x.fillStyle = `rgb(${rgb} / ${a.toFixed(3)})`;
    x.beginPath(); x.arc((c + 0.5) * STEP, (r + 0.5) * STEP, size, 0, 6.283); x.fill();
  };
  function frame(now) {
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0, t = now / 1000; last = now;
    p += (target - p) * Math.min(1, dt * (calm ? 9 : 3.2));
    amp += ((calm ? 0 : 1) - amp) * Math.min(1, dt * 7);
    x.setTransform(k, 0, 0, k, 0, 0); x.clearRect(0, 0, LOADER_W, LOADER_H);
    for (let c = 0; c < COLS; c++) {
      const u = c / (COLS - 1), edge = Math.sin(Math.PI * u) ** 0.7;      // к краям волна затихает
      const y = (Math.sin(u * 8.5 - t * 3.4) * 1.7 + Math.sin(u * 15 + t * 2.1) * 0.7) * edge * amp;
      const lit = Math.max(0, Math.min(1, (p - u) * 14 + 0.5));           // мягкая граница заполнения
      const head = Math.exp(-(((u - p) * 11) ** 2)) * amp;
      for (let r = 0; r < ROWS; r++) {
        const d = r - (ROWS - 1) / 2 - y, on = Math.exp(-(d * d) / 0.55), tail = Math.exp(-(d * d) / 3.2);
        dot(c, r, ink, 0.05 * edge + 0.02 + on * 0.13 * (1 - lit));
        if (lit > 0.01) { const a = lit * (on * 0.95 + tail * 0.16); if (a > 0.02) dot(c, r, accent, Math.min(1, a), R + on * 0.7); }
        if (head > 0.05 && on > 0.15) { dot(c, r, bright, head * on * 0.28, R * 3); dot(c, r, bright, head * on, R + 1); }
      }
    }
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);
  return {
    to(v) { target = Math.max(target, Math.min(1, v)); },
    done() { target = 1; calm = true; },
    stop() { cancelAnimationFrame(raf); },
  };
}
