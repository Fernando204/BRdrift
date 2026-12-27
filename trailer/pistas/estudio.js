/**
 * Estúdio de filmagem: roda dentro da página do jogo (aberta com ?debug). O carro segue o traçado da pista de lado, num
 * ângulo que cresce com a curva; fumaça, marcas de pneu, luzes e público são os do jogo. Cada quadro avança 1/30 s exato, então
 * o vídeo sai liso mesmo que desenhar demore.
 */
window.estudio = (() => {
  const FPS = 30, g = window.__game;
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
  let T = null, on = null, s = 0, time = 0, shot = null;

  function track() {
    const m = g.world.map, pts = [];
    let half = 7;
    if (m.layout) { for (const p of m.layout.line) pts.push([p.x, p.z]); half = m.arena.half || 9; }
    else if (m.id === 'circuito') { for (const p of m.points) pts.push([p.x, p.z]); half = 6; }
    else if (m.driftway) {
      const D = m.driftway;
      half = 11;
      for (let k = 0; k < 720; k++) { const phi = k / 720 * Math.PI * 2, r = window.__ringRc(phi), q = D.frame.world(Math.sin(phi) * r, 478 + Math.cos(phi) * r); pts.push([q.x, q.z]); }
    } else { const A = m.autodrome; for (const p of A.line) { const q = A.world(p.u, p.v); pts.push([q.x, q.z]); } half = 5.5; }
    // passos de 1 m, com o rumo e a curvatura suavizados
    const P = [], n = pts.length;
    let left = 0;
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 1e-6) continue;
      let d = left;
      for (; d < L; d += 1) P.push([a[0] + (b[0] - a[0]) * d / L, a[1] + (b[1] - a[1]) * d / L]);
      left = d - L;
    }
    const N = P.length, at = (A, i) => A[((i % N) + N) % N], blur = (A, w) => A.map((_, i) => { let q = 0; for (let k = -w; k <= w; k++) q += at(A, i + k); return q / (2 * w + 1); });
    const X = blur(P.map(p => p[0]), 4), Z = blur(P.map(p => p[1]), 4);
    const H = X.map((_, i) => Math.atan2(at(X, i + 2) - at(X, i - 2), at(Z, i + 2) - at(Z, i - 2)));
    const K = blur(H.map((_, i) => wrap(at(H, i + 3) - at(H, i - 3)) / 6), 9);
    const B = blur(K.map(k => 0.66 * Math.tanh(k * 95)), 8), V = blur(K.map(k => Math.min(26, Math.max(12.5, Math.sqrt(9.5 / Math.max(Math.abs(k), 1e-4))))), 12);
    const look = (A, q) => { const i = Math.floor(q), f = q - i; return at(A, i) * (1 - f) + at(A, i + 1) * f; };
    const heading = q => { const i = Math.floor(q); return at(H, i) + wrap(at(H, i + 1) - at(H, i)) * (q - i); };
    T = { N, half, x: q => look(X, q), z: q => look(Z, q), h: heading, k: q => look(K, q), beta: q => look(B, q), v: q => look(V, q) };
    T.point = (q, side = 0) => { const h = heading(q); return [T.x(q) + Math.cos(h) * side, T.z(q) - Math.sin(h) * side]; };
    const cx = X.reduce((a, b) => a + b) / N, cz = Z.reduce((a, b) => a + b) / N;
    T.center = [cx, cz], T.radius = Math.max(...X.map((x, i) => Math.hypot(x - cx, Z[i] - cz)));
  }

  /** Curva mais forte perto da fração f da volta (a tomada acontece nela). */
  function corner(f) {
    let best = 0, q = f * T.N;
    for (let d = -T.N * 0.06; d < T.N * 0.06; d += 2) { const k = Math.abs(T.k(f * T.N + d)); if (k > best) best = k, q = f * T.N + d; }
    return q;
  }

  /** Depois da física do quadro: põe o carro no traçado, de lado, com as rodas traseiras patinando e o contra-esterço. */
  function pose(dt) {
    const c = g.controller, st = c.state, v = T.v(s), P = c.physics;
    s += v * dt;
    const path = T.h(s), beta = T.beta(s), off = Math.sin(s / 31) * 0.8, [x, z] = T.point(s, off);
    st.x = x, st.z = z, st.h = path + beta;
    st.vx = Math.sin(path) * v, st.vz = Math.cos(path) * v, st.vf = v * Math.cos(beta), st.r = T.k(s) * v;
    st.steer = Math.max(-0.6, Math.min(0.6, beta * 0.95));
    const R = P.wheelRadius, front = st.vf / R, fwd = c.config?.tuning?.drivetrain === 'FWD', spin = 1 + Math.min(0.75, Math.abs(beta) * 1.5);
    if (st.omega) st.omega[0] = st.omega[1] = front * (fwd ? 1.06 : 1), st.omega[2] = st.omega[3] = front * (fwd ? 0.75 : spin);
  }

  const cams = {
    frente: t => { const [x, z] = T.point(s + 6.4 * shot.size - t * 0.9, shot.side * (1.6 - t * 3.2)); return { x, z, y: 1.0, look: 0.62, fov: 50 }; },
    lado: t => { const [x, z] = T.point(s + 1.8 + t * 3.4, shot.side * Math.min(T.half - 1.6, 5.2) * Math.max(1, shot.size * 0.8)); return { x, z, y: 0.95, look: 0.65, fov: 58 }; },
    alto: t => { const [x, z] = T.point(s - 11 * shot.size + t * 5, shot.side * (6 - t * 3)); return { x, z, y: 8.5 - t * 3.4, look: 0.6, fov: 48 }; },
    fixa: t => {
      const [x, z] = shot.fix, d = Math.hypot(x - T.x(s), z - T.z(s));
      return { x, z, y: 0.85, look: 0.6, fov: Math.min(62, Math.max(20, 2 * Math.atan(4.6 * shot.size / Math.max(4, d)) * 180 / Math.PI)) };
    },
    aerea: t => {
      const id = g.world.mapId, indoor = id === 'show', R = indoor ? 47 : Math.min(T.radius * 0.95, 190), a = shot.angle + t * 0.55, [cx, cz] = T.center;
      if (id === 'aurora' || id === 'circuito') {      // pistas abertas: voo por cima do carro, com a pista correndo à frente
        const [x, z] = T.point(s - 27 + t * 9, shot.side * (13 - t * 8));
        return { x, z, y: 17 - t * 8, look: 1.5, fov: 56, target: T.point(s + 12) };
      }
      return { x: cx + Math.sin(a) * R, z: cz + Math.cos(a) * R * (indoor ? 0.6 : 1), y: indoor ? 14 - t * 3 : 44 - t * 16, look: indoor ? 1 : 3, fov: 58, target: [cx, cz] };
    },
  };

  function camera(dt, ctx) {
    const cam = g.cameraController.camera, t = Math.min(1, time / shot.seconds), c = cams[shot.cam](t), base = g.controller.state.groundY || 0;
    if (cam.view?.enabled) cam.clearViewOffset();
    cam.position.set(c.x, base + c.y * (shot.cam === 'aerea' ? 1 : shot.lift), c.z);
    const q = c.target || [g.controller.state.x, g.controller.state.z];
    cam.lookAt(q[0], base + c.look * shot.lift, q[1]);
    cam.fov = c.fov, cam.updateProjectionMatrix();
  }

  const step = () => { on += 1000 / FPS; g.frame(1 / FPS, on); };

  return {
    /** Carrega a pista e prende o jogo ao estúdio. */
    async setup(scene, quality = 'high') {
      const go = async () => { await g.selectMap(scene.map); };
      if (!g.started) await g.playSolo(['circuito'].includes(scene.map) ? 'circuito' : scene.map); else await go();
      if (g.world.mapId !== scene.map) await go();
      if (g.world.mapId !== scene.map) throw new Error('mapa: ' + g.world.mapId);
      g.setGraphicsPreset(quality);
      if (scene.night !== undefined) g.setNight(scene.night);
      if (!g.player.inVehicle) g.enterVehicle();
      g.loop.running = false, on = performance.now();
      g.music.update = () => {};
      g.traffic.update = () => {};
      g.boundary.update = () => {};
      g.audio.suspend();
      const old = g.trailer.update.bind(g.trailer);
      g.trailer.update = dt => { old(dt); if (T) pose(dt); };
      g.cameraController.update = camera;
      track();
      return { N: T.N, r: Math.round(T.radius) };
    },
    async car(car) {
      T = null;
      if (g.vehicleId !== car.id) { g.cameraController.update = () => {}; await g.selectVehicle(car.id); g.cameraController.update = camera; }
      if (g.vehicleId !== car.id) throw new Error('carro: ' + g.vehicleId);
      const v = g.vehicle, colors = {};
      if (car.paint) for (const p of v.customizableParts) colors[p.objectName] = car.paint;
      const missing = (car.look.kit || []).filter(k => !v.bodyKit.some(b => b.id === k));
      v.applyLook({ ...car.look, colors, skin: car.skin });
      v.setNeonNight?.(!!g.environment.night || !!g.world.map.arena);
      // farol no chão, visto de frente e de perto, estoura na câmera baixa: na filmagem ele ilumina bem menos
      v.root.traverse(o => {
        if (!o.isSpotLight || o.filmed) return;
        let power = o.intensity;
        o.filmed = true;
        Object.defineProperty(o, 'intensity', { get: () => power * 0.12, set: n => { power = n; } });
      });
      const c = g.controller;
      c.engineOn = true, c.lightsMode = g.environment.night || (g.world.map.arena && g.world.mapId !== 'sakura') ? 1 : 0;
      await g.prewarmShaders();
      await new Promise(r => setTimeout(r, 400));
      track();
      return missing;
    },
    /** Começa uma tomada: o carro parte antes da curva e roda um pouco sem gravar (fumaça e câmera já no ritmo). */
    begin({ cam, at, seconds, side = 1, lead = 0.55, warm = 24 }) {
      const q = corner(at), big = g.vehicleId === 'actros';
      const v = T.v(q);
      shot = { cam, seconds, size: big ? 2.1 : 1, lift: big ? 2.4 : 1, side: -Math.sign(T.k(q) || 1) * side, angle: at * 6.28 };
      s = q - v * (seconds * lead + warm / FPS);
      if (cam === 'fixa') shot.fix = T.point(q + 5, shot.side * (T.half - 1.1));
      time = 0;
      g.skidMarks.clear(), g.smoke.clear(), g.tireHeat.reset();
      const st = g.controller.state;
      [st.x, st.z] = T.point(s), st.h = T.h(s);
      for (let i = 0; i < warm; i++) step();
    },
    step() { step(); time += 1 / FPS; },
    async grab(path, q = 0.93) {
      const blob = await new Promise(r => g.renderer.canvas.toBlob(r, 'image/jpeg', q));
      return fetch('/__f?p=' + encodeURIComponent(path), { method: 'POST', body: blob });
    },
    /** Grava `n` quadros seguidos (o JPEG sai na mesma tarefa em que o quadro foi desenhado). */
    async record(dir, from, n) {
      const jobs = [];
      for (let i = 0; i < n; i++) {
        this.step();
        jobs.push(this.grab(`${dir}/${String(from + i).padStart(4, '0')}.jpg`));
        if (jobs.length > 3) await jobs.shift();
      }
      await Promise.all(jobs);
    },
  };
})();
