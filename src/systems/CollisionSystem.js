/**
 * Colisões simples e baratas: círculos (carro, pessoa, árvores) e retângulos girados (carroceria).
 * Construções da cidade são tratadas pelo próprio mapa (índice espacial em CityMap).
 */
const CAR_RADIUS = 1;
const COLLISION_RESTITUTION = 0.08;
const COLLISION_FRICTION = 0.3;
const POSITION_SLOP = 0.02;
const POSITION_CORRECTION = 0.2;

function supportPoint(state, halfSize, x, z) {
  const c = Math.cos(state.h), s = Math.sin(state.h);
  const sideX = c, sideZ = -s, forwardX = s, forwardZ = c;
  const sideDot = x * sideX + z * sideZ, forwardDot = x * forwardX + z * forwardZ;
  const side = Math.abs(sideDot) < 1e-6 ? 0 : Math.sign(sideDot) * halfSize[0];
  const forward = Math.abs(forwardDot) < 1e-6 ? 0 : Math.sign(forwardDot) * halfSize[1];
  return {
    x: state.x + side * sideX + forward * forwardX,
    z: state.z + side * sideZ + forward * forwardZ,
  };
}

export class CollisionSystem {
  /** Carro contra árvores/postes próximos: empurra para fora e rebate a velocidade. */
  static vehicleVsObstacles(state, map, radius = CAR_RADIUS) {
    map.forEachObstacleNear(state.x, state.z, o => {
      const dx = state.x - o[0], dz = state.z - o[1], d2 = dx * dx + dz * dz, R = o[2] + radius;
      if (d2 >= R * R) return;
      const d = Math.sqrt(d2) || 0.01, nx = dx / d, nz = dz / d;
      state.x = o[0] + nx * R;
      state.z = o[1] + nz * R;
      const vn = state.vx * nx + state.vz * nz;
      if (vn < 0) {
        state.vx = (state.vx - 1.3 * vn * nx) * 0.8;
        state.vz = (state.vz - 1.3 * vn * nz) * 0.8;
        state.r *= 0.6;
      }
    });
  }

  /** Pessoa contra árvores: só empurra para fora. */
  static circleVsObstacles(body, radius, map) {
    map.forEachObstacleNear(body.x, body.z, o => {
      const dx = body.x - o[0], dz = body.z - o[1], R = o[2] + radius, d = Math.hypot(dx, dz);
      if (d < R && d > 1e-4) body.x = o[0] + dx / d * R, body.z = o[1] + dz / d * R;
    });
  }

  /**
   * Círculo contra o retângulo girado de um veículo parado/andando.
   * @param halfSize [meia largura, meio comprimento]
   */
  static circleVsVehicle(body, radius, vehicleState, halfSize) {
    const c = Math.cos(vehicleState.h), s = Math.sin(vehicleState.h);
    const dx = body.x - vehicleState.x, dz = body.z - vehicleState.z;
    const lx = dx * c - dz * s, lz = dx * s + dz * c, [hx, hz] = halfSize;
    if (Math.abs(lx) > hx + radius || Math.abs(lz) > hz + radius) return;
    const cx = Math.max(-hx, Math.min(hx, lx)), cz = Math.max(-hz, Math.min(hz, lz));
    let ex = lx - cx, ez = lz - cz, pen;
    const d = Math.hypot(ex, ez);
    if (d > 1e-4) {
      if (d >= radius) return;
      ex /= d, ez /= d, pen = radius - d;
    } else {
      const px = hx - Math.abs(lx), pz = hz - Math.abs(lz);
      if (px < pz) ex = Math.sign(lx) || 1, ez = 0, pen = px + radius;
      else ex = 0, ez = Math.sign(lz) || 1, pen = pz + radius;
    }
    body.x += (ex * c + ez * s) * pen;
    body.z += (-ex * s + ez * c) * pen;
  }

  /** Retorna o menor eixo de separação entre duas carrocerias orientadas, sem alterar seus estados. */
  static vehicleVsVehicle(a, sizeA, b, sizeB) {
    const dx = a.x - b.x, dz = a.z - b.z;
    // longe (ou com estado inválido, NaN): sem contato. Sem este teste, NaN passava pelos eixos de separação
    // como sobreposição e a correção (penetração infinita) jogava NaN no outro carro
    const reach = Math.hypot(sizeA[0], sizeA[1]) + Math.hypot(sizeB[0], sizeB[1]);
    if (!(dx * dx + dz * dz < reach * reach)) return null;
    const ca = Math.cos(a.h), sa = Math.sin(a.h), cb = Math.cos(b.h), sb = Math.sin(b.h);
    let penetration = Infinity, nx = 0, nz = 0;
    const test = (ax, az) => {
      const center = dx * ax + dz * az;
      const radiusA = sizeA[0] * Math.abs(ax * ca - az * sa) + sizeA[1] * Math.abs(ax * sa + az * ca);
      const radiusB = sizeB[0] * Math.abs(ax * cb - az * sb) + sizeB[1] * Math.abs(ax * sb + az * cb);
      const overlap = radiusA + radiusB - Math.abs(center);
      if (overlap <= 0) return false;
      if (overlap < penetration) {
        penetration = overlap;
        const sign = Math.sign(center) || 1;
        nx = ax * sign;
        nz = az * sign;
      }
      return true;
    };
    if (!test(ca, -sa) || !test(sa, ca) || !test(cb, -sb) || !test(sb, cb)) return null;
    const pointA = supportPoint(a, sizeA, -nx, -nz);
    const pointB = supportPoint(b, sizeB, nx, nz);
    return { nx, nz, penetration, x: (pointA.x + pointB.x) * 0.5, z: (pointA.z + pointB.z) * 0.5 };
  }

  /** Resolve o contato usando a massa e a inércia de guinada configuradas para cada carro. */
  static resolveVehicleContact(a, physicsA, b, physicsB, contact) {
    const invMassA = 1 / Math.max(1, physicsA.mass);
    const invMassB = 1 / Math.max(1, physicsB.mass);
    const invInertiaA = 1 / Math.max(1, physicsA.yawInertia);
    const invInertiaB = 1 / Math.max(1, physicsB.yawInertia);
    const rAx = contact.x - a.x, rAz = contact.z - a.z;
    const rBx = contact.x - b.x, rBz = contact.z - b.z;
    const nx = contact.nx, nz = contact.nz;

    const applyImpulse = (impulse, x, z) => {
      a.vx += impulse * invMassA * x;
      a.vz += impulse * invMassA * z;
      a.r = (a.r || 0) + invInertiaA * (rAz * impulse * x - rAx * impulse * z);
      b.vx -= impulse * invMassB * x;
      b.vz -= impulse * invMassB * z;
      b.r = (b.r || 0) - invInertiaB * (rBz * impulse * x - rBx * impulse * z);
    };
    let relativeX = a.vx + (a.r || 0) * rAz - b.vx - (b.r || 0) * rBz;
    let relativeZ = a.vz - (a.r || 0) * rAx - b.vz + (b.r || 0) * rBx;
    const normalSpeed = relativeX * nx + relativeZ * nz;
    let normalImpulse = 0;
    if (normalSpeed < -0.05) {
      const raCrossN = rAz * nx - rAx * nz;
      const rbCrossN = rBz * nx - rBx * nz;
      const denominator = invMassA + invMassB
        + raCrossN * raCrossN * invInertiaA + rbCrossN * rbCrossN * invInertiaB;
      normalImpulse = -(1 + COLLISION_RESTITUTION) * normalSpeed / denominator;
      applyImpulse(normalImpulse, nx, nz);

      relativeX = a.vx + (a.r || 0) * rAz - b.vx - (b.r || 0) * rBz;
      relativeZ = a.vz - (a.r || 0) * rAx - b.vz + (b.r || 0) * rBx;
      const tangentSpeed = relativeX * -nz + relativeZ * nx;
      const tx = -nz, tz = nx;
      const raCrossT = rAz * tx - rAx * tz;
      const rbCrossT = rBz * tx - rBx * tz;
      const tangentDenominator = invMassA + invMassB
        + raCrossT * raCrossT * invInertiaA + rbCrossT * rbCrossT * invInertiaB;
      const frictionImpulse = Math.max(
        -COLLISION_FRICTION * normalImpulse,
        Math.min(COLLISION_FRICTION * normalImpulse, -tangentSpeed / tangentDenominator),
      );
      applyImpulse(frictionImpulse, tx, tz);
    }

    const correction = Math.max(contact.penetration - POSITION_SLOP, 0)
      * POSITION_CORRECTION / (invMassA + invMassB);
    a.x += correction * invMassA * nx;
    a.z += correction * invMassA * nz;
    b.x -= correction * invMassB * nx;
    b.z -= correction * invMassB * nz;
    return normalImpulse;
  }
}
