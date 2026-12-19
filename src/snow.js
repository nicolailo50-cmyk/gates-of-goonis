// Light falling snow on a background canvas.
export function startSnow(canvas) {
  const ctx = canvas.getContext('2d');
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const count = reduce ? 18 : 60;
  let w = 0, h = 0, dpr = 1;
  const flakes = [];
  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function flake(top) {
    return { x: Math.random() * w, y: top ? -10 : Math.random() * h, r: 0.8 + Math.random() * 2.2, s: 0.25 + Math.random() * 0.7, p: Math.random() * 6.28 };
  }
  resize();
  for (let i = 0; i < count; i++) flakes.push(flake(false));
  window.addEventListener('resize', resize);
  let last = performance.now();
  function frame(t) {
    const dt = Math.min(50, t - last) / 16.7;
    last = t;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    for (const f of flakes) {
      f.y += f.s * dt;
      f.p += 0.02 * dt;
      f.x += Math.sin(f.p) * 0.3 * dt;
      if (f.y > h + 5) Object.assign(f, flake(true));
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, 6.283);
      ctx.fill();
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
