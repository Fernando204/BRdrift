import { Frustum, Matrix4, Sphere, Vector3 } from 'three';

/**
 * Atualiza todos os personagens uma vez por quadro, gastando processamento só onde ele aparece:
 *
 * | distância da câmera | modelo                                   | animação                   |
 * |---------------------|------------------------------------------|----------------------------|
 * | até 18 m            | completo (olhos, sobrancelhas)           | todo quadro + IK (volante) |
 * | 18–35 m             | sem olhos/sobrancelhas                   | todo quadro + IK           |
 * | 35–45 m             | sem olhos/sobrancelhas                   | a cada 2 quadros           |
 * | 45–170 m            | simplificado (LOD1, ~30% dos triângulos) | a cada 2–4 quadros         |
 * | além                | escondido                                | parada                     |
 *
 * A sombra (até onde o mapa de sombras alcança) vem sempre do corpo simplificado.
 *
 * Fora do campo de visão (e longe o bastante para não sombrear a área visível) anima a cada 6 quadros.
 * O tempo de quem pula quadros é acumulado, então o movimento continua na velocidade certa.
 */
const DETAIL = 18, NEAR = 35, MID = 45, FAR = 170;
const _frustum = new Frustum(), _pv = new Matrix4(), _sphere = new Sphere(new Vector3(), 1.4), _pos = new Vector3();

class Manager {
  constructor() {
    this.list = new Set();
    this.frame = 0;
    this.farLimit = FAR;
    this.stats = { total: 0, animated: 0, lod0: 0, lod1: 0, hidden: 0 };
  }

  add(c) {
    this.list.add(c);
    c._acc = 0;
    c._slot = (Math.random() * 12) | 0;     // espalha os quadros de atualização entre os personagens
  }

  remove(c) {
    this.list.delete(c);
  }

  /** Mapa guardado fora da cena: os personagens dele não gastam nada até ele voltar. */
  sleep(group, asleep) {
    for (const c of this.list) {
      let o = c.root;
      while (o && o !== group) o = o.parent;
      if (o) c.asleep = asleep;
    }
  }

  /** Distância máxima em que personagens aparecem (acompanha a distância de visão/neblina). */
  setViewDistance(d) {
    this.farLimit = Math.min(FAR, d * 0.8);
  }

  update(dt, camera) {
    this.frame++;
    camera.updateMatrixWorld();
    _frustum.setFromProjectionMatrix(_pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const cam = camera.position, viewer = cam, st = this.stats;
    st.total = this.list.size, st.animated = st.lod0 = st.lod1 = st.hidden = 0;
    for (const c of this.list) {
      if (!c.model || c.asleep) continue;
      c.root.getWorldPosition(_pos);
      const d = _pos.distanceTo(cam);
      const local = c.alwaysNear;                 // o personagem do jogador: sempre completo
      const level = local || d < DETAIL ? 0 : d < MID ? 1 : d < this.farLimit ? 2 : 3;
      c.model.setLod(level);
      if (level === 3 || !c.root.parent) { st.hidden++; c._acc = 0; c.tick(dt, 0, false); continue; }
      level < 2 ? st.lod0++ : st.lod1++;
      _sphere.center.copy(_pos).y += 0.9;
      const visible = local || _frustum.intersectsSphere(_sphere);
      const every = local || (visible && d < NEAR) ? 1 : !visible && d > 25 ? 6 : d < MID ? 2 : 4;
      c._acc += dt;
      const run = every === 1 || (this.frame + c._slot) % every === 0;
      const near = local || (visible && d < NEAR);
      if (run) st.animated++;
      c.tick(dt, run ? Math.min(c._acc, 0.25) : 0, near, viewer);
      if (run) c._acc = 0;
    }
  }
}

/** Instância única: todos os personagens do jogo passam por aqui. */
export const characterManager = new Manager();
