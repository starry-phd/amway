/**
 * 內建瀏覽器引導頁的動畫（頁面本身由 app/server/gate/page.ts 送出）。
 * 一條星河隧道：講師頭像像星球從深處飛出來，中央星核一圈圈發出「回聲」。
 * 按下「走進繁星」：一路加速飛進去，講師從身邊飛過，星核亮滿整個畫面，播完才跳到外部瀏覽器。
 * 給內建瀏覽器的舊核心執行，所以是不經打包的純 JavaScript。
 */
(function () {
  const info = { app: document.body.dataset.app, ios: document.body.dataset.ios === '1' };
  const canvas = document.querySelector('canvas');
  const g = canvas.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const COLS = 10, FACES = 90, CELL = 112, TAU = Math.PI * 2;
  const atlas = new Image();
  let width = 0, height = 0, unit = 0, last = 0, clock = 40, balls = [];
  /** 飛進去要多久。不能超過 4 秒：瀏覽器只在按下後 5 秒內，承認「是使用者自己要跳出去的」。 */
  const FLIGHT = 2600, BACK = 700;
  // warp：現在飛多快（0～1）；flown：講師多飛了多遠；white：星核的光蓋住多少畫面
  let phase = 'rest', since = 0, latest = 0, warp = 0, flown = 0, white = 0;

  const pick = list => list[Math.floor(Math.random() * list.length)];
  const TINTS = ['#ffd98a', '#ff9ec4', '#9fd0ff', '#c9a6ff', '#ffe9c4', '#8ff0e0'];
  const order = Array.from({ length: FACES }, (_, i) => i).sort(() => Math.random() - 0.5);
  // 每顆星球：在螺旋上的位置（0＝最深處，1＝飛出畫面）與所在的星臂。
  const planets = order.map((face, i) => ({ face, at: (i + Math.random() * 0.5) / FACES, arm: i % 5, sway: Math.random() * TAU, tint: pick(TINTS) }));
  const dust = Array.from({ length: 420 }, () => ({ a: Math.random() * TAU, d: Math.random(), s: Math.random() ** 3 * 1.8 + 0.3, t: Math.random() * TAU, c: pick(['#fff', '#fff', '#ffe6c0', '#cfe0ff', '#ffd0e4']) }));
  let meteor = { x: 0, y: 0, life: 0, wait: 1.5 };

  /** 先把每張頭像畫成有光邊的小圓，動畫時只要貼圖，舊手機也順。 */
  function bake() {
    balls = planets.map(({ face, tint }) => {
      const size = 168, c = document.createElement('canvas'), p = c.getContext('2d'), r = 60, m = size / 2;
      c.width = c.height = size;
      const halo = p.createRadialGradient(m, m, r * 0.8, m, m, m);
      halo.addColorStop(0, tint); halo.addColorStop(0.18, tint + '88'); halo.addColorStop(1, tint + '00');
      p.fillStyle = halo; p.fillRect(0, 0, size, size);
      p.save(); p.beginPath(); p.arc(m, m, r, 0, TAU); p.clip();
      p.drawImage(atlas, (face % COLS) * CELL, Math.floor(face / COLS) * CELL, CELL, CELL, m - r, m - r, r * 2, r * 2);
      // 星球的明暗：左上受光，右下沉入夜色
      const shade = p.createRadialGradient(m - r * 0.35, m - r * 0.4, r * 0.2, m, m, r);
      shade.addColorStop(0, 'rgba(255,255,255,.2)'); shade.addColorStop(0.7, 'rgba(20,8,50,0)'); shade.addColorStop(1, 'rgba(30,8,70,.42)');
      p.fillStyle = shade; p.fillRect(0, 0, size, size); p.restore();
      p.lineWidth = 3; p.strokeStyle = tint; p.beginPath(); p.arc(m, m, r, 0, TAU); p.stroke();
      return c;
    });
  }

  /** 沿著螺旋臂堆出星雲與遠方星點，之後整張慢慢旋轉。 */
  function cloud() {
    const size = 900, c = document.createElement('canvas'), p = c.getContext('2d'), m = size / 2;
    c.width = c.height = size;
    p.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 520; i++) {
      const k = Math.random(), a = (i % 5) / 5 * TAU + k * 5.4 + (Math.random() - 0.5) * 0.9, r = k * m * 0.96, x = m + Math.cos(a) * r, y = m + Math.sin(a) * r;
      const spread = 24 + Math.random() * 70, tone = pick(['255,120,180', '120,130,255', '190,100,255', '255,180,120', '80,190,230']), puff = p.createRadialGradient(x, y, 0, x, y, spread);
      puff.addColorStop(0, 'rgba(' + tone + ',.11)'); puff.addColorStop(1, 'rgba(' + tone + ',0)');
      p.fillStyle = puff; p.fillRect(x - spread, y - spread, spread * 2, spread * 2);
      p.fillStyle = 'rgba(255,240,225,' + Math.random() * 0.9 + ')'; p.fillRect(x + (Math.random() - 0.5) * 60, y + (Math.random() - 0.5) * 60, 1.3, 1.3);
    }
    return c;
  }
  const nebula = cloud();
  const glints = Array.from({ length: 16 }, () => ({ x: Math.random(), y: Math.random(), s: 7 + Math.random() * 15, t: Math.random() * TAU, v: 0.6 + Math.random() }));

  function resize() {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    width = innerWidth; height = innerHeight; unit = Math.hypot(width, height) / 2;
    canvas.width = width * ratio; canvas.height = height * ratio;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  function draw(now) {
    const dt = Math.min(phase === 'fly' ? 0.1 : 0.05, (now - last) / 1000 || 0); last = now;
    // 照實際經過的時間算，手機再慢也是同樣長度、一定播到最後
    const p = since ? Math.min(1, (now - since) / (phase === 'back' ? BACK : FLIGHT)) : 0;
    if (phase !== 'rest' && !since) since = now;
    if (phase === 'fly') { warp = p ** 1.5; const f = Math.max(0, (p - 0.74) / 0.26); white = f * f * (3 - 2 * f); }
    if (phase === 'back') { white = (1 - p) ** 2; if (p === 1) { phase = 'rest'; since = 0; } }
    if (!still) { clock += dt * (1 + warp * 30); flown += dt * warp * 0.6; }
    const cx = width / 2, cy = height * 0.5, narrow = Math.min(width, height);
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, width, height);

    g.save(); g.globalCompositeOperation = 'lighter'; g.translate(cx, cy); g.rotate(clock * 0.03); g.scale(1 + warp * 2, 1 + warp * 2);
    g.drawImage(nebula, -unit * 1.12, -unit * 1.12, unit * 2.24, unit * 2.24); g.restore();
    // 十字星芒
    for (const s of glints) {
      const k = Math.max(0, Math.sin(clock * s.v + s.t)) ** 3, r = s.s * (0.4 + k), x = s.x * width, y = s.y * height;
      if (k < 0.02) continue;
      g.globalAlpha = k; g.fillStyle = '#fff8e8'; g.beginPath(); g.moveTo(x, y - r);
      for (const [a, b] of [[r, 0], [0, r], [-r, 0], [0, -r]]) g.quadraticCurveTo(x, y, x + a, y + b);
      g.fill();
    }

    // 星塵：越外圈越快，形成往外飛的感覺
    for (const s of dust) {
      const d = (s.d + clock * 0.012 + flown * 0.6) % 1, r = d * d * unit * 1.15, a = s.a + clock * 0.02;
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      g.globalAlpha = Math.min(1, d * 3) * (0.55 + 0.45 * Math.sin(clock * 2 + s.t));
      g.fillStyle = s.c;
      if (warp > 0.05) { g.strokeStyle = s.c; g.lineWidth = s.s; g.beginPath(); g.moveTo(x, y); g.lineTo(cx + Math.cos(a) * r * (1 + warp * 0.35), cy + Math.sin(a) * r * (1 + warp * 0.35)); g.stroke(); }
      else { g.beginPath(); g.arc(x, y, s.s, 0, TAU); g.fill(); }
    }

    // 星核與回聲光環
    g.globalCompositeOperation = 'lighter';
    const pulse = 1 + Math.sin(clock * 1.6) * 0.06, coreR = narrow * 0.3 * pulse * (1 + warp * 3);
    const core = g.createRadialGradient(cx, cy, 0, cx, cy, coreR);
    core.addColorStop(0, 'rgba(255,250,232,1)'); core.addColorStop(0.12, 'rgba(255,221,158,.85)'); core.addColorStop(0.4, 'rgba(236,122,170,.32)'); core.addColorStop(1, 'rgba(110,70,220,0)');
    g.globalAlpha = 1; g.fillStyle = core; g.beginPath(); g.arc(cx, cy, coreR, 0, TAU); g.fill();
    const rings = [];
    for (let i = 0; i < 4; i++) {
      const k = (clock * 0.11 + i / 4) % 1, r = k * unit * 1.05; rings.push(r);
      g.globalAlpha = (1 - k) * 0.55; g.lineWidth = 1 + (1 - k) * 3; g.strokeStyle = '#ffd9a0';
      g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.stroke();
    }

    // 講師星球：由遠到近畫，近的蓋住遠的
    const seen = planets.map((p, i) => {
      const k = (p.at + clock * 0.008 + flown) % 1, r = (0.09 + 0.98 * k ** 1.35) * unit;
      const a = p.arm / 5 * TAU + k * 5.4 + clock * 0.03 + Math.sin(clock * 0.5 + p.sway) * 0.03;
      return { i, k, r, x: cx + Math.cos(a) * r * (width < height ? 0.86 : 1), y: cy + Math.sin(a) * r, size: narrow * (0.035 + 0.19 * k ** 1.25), tint: p.tint };
    }).sort((a, b) => a.k - b.k);

    g.lineWidth = 0.8;
    for (let i = 1; i < seen.length; i++) {
      const a = seen[i];
      for (let j = Math.max(0, i - 12); j < i; j++) {
        const b = seen[j], gap = Math.hypot(a.x - b.x, a.y - b.y), reach = a.size * 1.25;
        if (gap < reach) { g.globalAlpha = (1 - gap / reach) * 0.55; g.strokeStyle = a.tint; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); }
      }
    }
    g.globalCompositeOperation = 'source-over';
    if (balls.length) for (const s of seen) {
      const lit = Math.max(0, 1 - Math.min(...rings.map(r => Math.abs(r - s.r))) / (narrow * 0.07));
      const size = s.size * 1.4 * (1 + lit * 0.12);
      g.globalAlpha = Math.min(1, s.k * 9) * Math.min(1, (1 - s.k) * 14);
      g.drawImage(balls[s.i], s.x - size / 2, s.y - size / 2, size, size);
      if (lit > 0.02) { g.globalCompositeOperation = 'lighter'; g.globalAlpha *= lit * 0.28; g.drawImage(balls[s.i], s.x - size / 2, s.y - size / 2, size, size); g.globalCompositeOperation = 'source-over'; }
    }

    // 流星
    if (!still) {
      if (meteor.life <= 0) { meteor.wait -= dt; if (meteor.wait <= 0) meteor = { x: width * (0.3 + Math.random() * 0.8), y: height * Math.random() * 0.4, life: 1, wait: 2 + Math.random() * 4 }; }
      else {
        meteor.life -= dt * 1.2; const travel = (1 - meteor.life) * unit * 0.9, x = meteor.x - travel, y = meteor.y + travel * 0.55, tail = 110;
        const line = g.createLinearGradient(x, y, x + tail, y - tail * 0.55); line.addColorStop(0, '#fff'); line.addColorStop(1, 'rgba(255,255,255,0)');
        g.globalAlpha = Math.max(0, Math.sin(Math.max(0, meteor.life) * Math.PI)); g.strokeStyle = line; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y); g.lineTo(x + tail, y - tail * 0.55); g.stroke();
      }
    }
    if (white) { g.globalAlpha = white; g.fillStyle = '#fff6e6'; g.fillRect(0, 0, width, height); }
    if (phase === 'fly' && p === 1) requestAnimationFrame(arrive); // 最亮的這一格先顯示出來，下一格才跳
    if (!still) requestAnimationFrame(draw);
  }

  /** 飛完了：跳出去，畫面停在光裡；之後回到這一頁，光會退掉，恢復原本的樣子。 */
  function arrive() {
    if (phase !== 'fly') return;
    phase = 'away'; since = 0; clearTimeout(latest);
    leave();
    setTimeout(() => { phase = 'back'; since = 0; warp = 0; document.body.classList.remove('going'); }, corner ? 200 : 1300);
  }

  const corner = info.app === '微信' || info.app === 'QQ'; // 這兩個 App 不准網頁自己跳出去
  // 上次沒有跳成功（還停在這一頁）：再按就馬上跳，不讓人重看一次動畫又卡住
  let stuck = /[?&]openExternalBrowser=1(&|$)/.test(location.search), gone = false, copied = Promise.resolve(false);
  document.addEventListener('visibilitychange', () => { if (document.hidden) gone = true; });

  function leave() {
    const here = location.href;
    if (corner) { document.body.classList.add('corner'); return; }
    gone = false;
    setTimeout(() => { stuck = !gone; }, 1800);
    if (info.app === 'LINE') { location.href = here + (here.includes('?') ? '&' : '?') + 'openExternalBrowser=1'; return; }
    if (!info.ios) {
      location.href = 'intent://' + location.host + location.pathname + location.search + '#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;S.browser_fallback_url=' + encodeURIComponent(here) + ';end';
      return;
    }
    copied.then(ok => { if (ok) setTimeout(() => { if (!gone) document.body.classList.add('copied'); }, 1800); });
    location.href = 'x-safari-' + here;
  }

  document.querySelector('button').addEventListener('click', () => {
    if (phase === 'fly' || phase === 'away') return;
    // iPhone 只准在按下的當下複製，不能等動畫播完
    if (info.ios && info.app !== 'LINE' && !corner && navigator.clipboard) copied = navigator.clipboard.writeText(location.href).then(() => true, () => false);
    if (still || stuck) { leave(); return; }
    phase = 'fly'; since = 0;
    latest = setTimeout(arrive, FLIGHT + 1500); // 萬一動畫畫不出來，還是要跳得出去
    document.body.classList.add('going');
  });
  addEventListener('resize', () => { resize(); if (still) requestAnimationFrame(draw); });
  atlas.onload = () => { bake(); if (still) requestAnimationFrame(draw); };
  atlas.src = '/gate-faces.webp';
  resize();
  requestAnimationFrame(draw);
})();
