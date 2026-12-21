// Плавающие точки (заставка и экран входа). Останавливаются, когда окно скрыто
// или анимации выключены.
export function startParticles(canvas, { count = 48, enabled = () => true } = {}) {
  let c = canvas, x = c.getContext('2d'), W = 0, H = 0, raf = 0, dead = false;
  const color = getComputedStyle(document.documentElement).getPropertyValue('--accent-rgb').trim();
  const dpr = () => window.devicePixelRatio || 1;
  const rs = () => {
    const r = c.getBoundingClientRect();
    W = r.width; H = r.height;
    c.width = Math.round(W * dpr()); c.height = Math.round(H * dpr());
    x.setTransform(dpr(), 0, 0, dpr(), 0, 0);
  };
  rs();
  const P = Array.from({ length: count }, () => ({ x: Math.random() * W, y: Math.random() * H, r: Math.random() * 1.5 + 0.5, s: Math.random() * 0.3 + 0.08, p: Math.random() * 6.28, d: Math.random() * 0.4 - 0.2 }));
  const loop = t => {
    if (dead) return;
    x.clearRect(0, 0, W, H);
    for (const p of P) {
      p.y -= p.s; p.x += p.d * 0.2;
      if (p.y < -4) { p.y = H + 4; p.x = Math.random() * W; }
      x.fillStyle = `rgb(${color} / ${0.18 + 0.2 * Math.sin(t / 800 + p.p)})`;
      x.beginPath(); x.arc(p.x, p.y, p.r, 0, 6.283); x.fill();
    }
    raf = enabled() && !document.hidden ? requestAnimationFrame(loop) : 0;
  };
  const kick = () => { if (!raf && !dead && enabled() && !document.hidden) raf = requestAnimationFrame(loop); };
  const onVis = () => kick();
  addEventListener('resize', rs);
  document.addEventListener('visibilitychange', onVis);
  if (enabled()) raf = requestAnimationFrame(loop);
  else { // статичный кадр без движения
    for (const p of P) { x.fillStyle = `rgb(${color} / .22)`; x.beginPath(); x.arc(p.x, p.y, p.r, 0, 6.283); x.fill(); }
  }
  const stop = () => { dead = true; cancelAnimationFrame(raf); removeEventListener('resize', rs); document.removeEventListener('visibilitychange', onVis); };
  stop.retarget = nc => { c = nc; x = c.getContext('2d'); rs(); kick(); };
  return stop;
}
