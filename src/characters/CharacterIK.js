import { Vector3, Quaternion } from 'three';

const _s = new Vector3(), _e = new Vector3(), _h = new Vector3(), _t = new Vector3(), _dir = new Vector3();
const _bend = new Vector3(), _e2 = new Vector3(), _a = new Vector3(), _b = new Vector3();
const _q = new Quaternion(), _pq = new Quaternion(), _wq = new Quaternion();

/** Gira um osso (no mundo) por q, mantendo a hierarquia; atualiza as matrizes dos filhos. */
function rotateBoneWorld(bone, q) {
  bone.getWorldQuaternion(_wq);
  bone.parent.getWorldQuaternion(_pq);
  bone.quaternion.copy(_pq.invert().multiply(q).multiply(_wq));
  bone.updateMatrixWorld(true);
}

/**
 * IK analítico de dois ossos (braço → antebraço → mão): leva a mão até `target` (mundo), mantendo o
 * plano de dobra que a animação já dá ao cotovelo. weight 0..1 mistura com a pose animada.
 */
export function solveTwoBone(upper, lower, end, target, weight = 1, pole = null) {
  if (!upper || !lower || !end || weight <= 0) return;
  upper.getWorldPosition(_s);
  lower.getWorldPosition(_e);
  end.getWorldPosition(_h);
  _t.copy(_h).lerp(target, weight);
  const la = _s.distanceTo(_e), lb = _e.distanceTo(_h);
  _dir.subVectors(_t, _s);
  const d = Math.min(Math.max(_dir.length(), Math.abs(la - lb) + 1e-3), la + lb - 1e-3);
  _dir.normalize();
  // direção da dobra: a do cotovelo atual (ou o polo pedido), sem a componente ao longo do braço
  _bend.copy(pole || _e).sub(_s);
  _bend.addScaledVector(_dir, -_bend.dot(_dir));
  if (_bend.lengthSq() < 1e-8) _bend.set(0, -1, 0);
  _bend.normalize();
  const cosA = Math.min(1, Math.max(-1, (la * la + d * d - lb * lb) / (2 * la * d)));
  _e2.copy(_s).addScaledVector(_dir, la * cosA).addScaledVector(_bend, la * Math.sqrt(1 - cosA * cosA));
  // braço: (cotovelo atual − ombro) → (cotovelo novo − ombro)
  rotateBoneWorld(upper, _q.setFromUnitVectors(_a.subVectors(_e, _s).normalize(), _b.subVectors(_e2, _s).normalize()));
  // antebraço: (mão − cotovelo) → (alvo − cotovelo)
  lower.getWorldPosition(_e);
  end.getWorldPosition(_h);
  rotateBoneWorld(lower, _q.setFromUnitVectors(_a.subVectors(_h, _e).normalize(), _b.subVectors(_t, _e).normalize()));
}

/** Gira um osso em torno de um eixo do mundo (normalizado). */
export function rotateAboutWorld(bone, axis, angle) {
  if (!bone || !angle) return;
  rotateBoneWorld(bone, _q.setFromAxisAngle(axis, angle));
}

const UP = new Vector3(0, 1, 0);
/** Vira pescoço e cabeça em torno do eixo vertical do mundo (olhar para alguém), dividido entre os dois. */
export function turnHead(neck, head, yaw) {
  if (!neck || !head || Math.abs(yaw) < 1e-3) return;
  rotateBoneWorld(neck, _q.setFromAxisAngle(UP, yaw * 0.4));
  rotateBoneWorld(head, _q.setFromAxisAngle(UP, yaw * 0.6));
}
