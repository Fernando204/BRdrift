/**
 * Neon inferior (underglow): paleta, validação de cor e geometria do efeito para cada carro.
 * O desenho em si fica no Vehicle.js; aqui só há dados e funções puras (testáveis sem WebGL).
 */
export const NEON_PALETTE = ['#2563eb', '#ff1838', '#25d366', '#8b5cf6', '#ff4fa3', '#00e5ff', '#ffffff', '#ffd21f', '#ff7a18'];
export const DEFAULT_NEON_COLOR = NEON_PALETTE[0];

const HEX = /^#[\da-f]{6}$/i;

/** Mesma regra do servidor (GarageService): "#rrggbb". */
export function isNeonColor(value) {
  return typeof value === 'string' && HEX.test(value);
}

/** Cor válida em minúsculas; qualquer outra coisa volta para a cor padrão. */
export function normalizeNeonColor(value) {
  return isNeonColor(value) ? value.toLowerCase() : DEFAULT_NEON_COLOR;
}

/** Brilho relativo do efeito: à noite pleno, de dia mais contido (somado ao asfalto claro, estoura fácil). */
export const NEON_INTENSITY = { night: 1, day: 0.7 };

/**
 * Onde ficam os tubos de neon, em metros no referencial do carro (x lateral, z para a frente, y altura).
 * Cada carro pode ajustar tudo em `config.neon`; o que faltar sai das medidas que o carro já tem
 * (caixa de colisão `bodyHalfSize` e pontos de contato dos pneus `tireContacts`), então nenhum modelo
 * usa coordenadas copiadas de outro e os tubos ficam sempre dentro da carroceria.
 *
 *  - halfWidth: metade da largura entre os tubos laterais (padrão: entre as rodas, nunca além da carroceria − 0,22)
 *  - front / rear: z do tubo dianteiro e do traseiro (padrão: 0,45 além de cada eixo, sem passar da carroceria)
 *  - y: altura dos tubos acima do chão
 *  - radius: alcance do brilho no asfalto, além dos tubos
 *  - corner: arredondamento dos cantos do retângulo
 */
export function neonLayout(config = {}) {
  const [bodyW = 0.85, bodyL = 2.1] = config.bodyHalfSize || [];
  const spec = config.neon || {};
  const contacts = config.tireContacts || [];
  const front = contacts.filter(c => c[2] === 0).map(c => c[1]);
  const rear = contacts.filter(c => c[2] === 1).map(c => c[1]);
  const frontAxle = front.length ? Math.max(...front) : bodyL * 0.62;
  const rearAxle = rear.length ? Math.min(...rear) : -bodyL * 0.62;
  // os tubos laterais ficam entre as rodas: no máximo até a face interna dos pneus (≈ contato − 0,12)
  const innerTire = contacts.length ? Math.min(...contacts.map(c => Math.abs(c[0]))) - 0.12 : bodyW;
  const halfWidth = spec.halfWidth ?? Math.max(0.3, Math.min(bodyW - 0.22, innerTire));
  const zFront = spec.front ?? Math.min(frontAxle + 0.45, bodyL - 0.35);
  const zRear = spec.rear ?? Math.max(rearAxle - 0.45, -bodyL + 0.35);
  const radius = spec.radius ?? 0.8;
  return {
    halfWidth,
    front: zFront,
    rear: zRear,
    centerZ: (zFront + zRear) / 2,
    halfLength: Math.max(0.3, (zFront - zRear) / 2),
    y: spec.y ?? 0.06,
    radius,
    corner: Math.min(spec.corner ?? 0.14, halfWidth * 0.5),
    margin: radius * 3.2,   // folga do plano de brilho além dos tubos: o brilho já sumiu quando acaba
  };
}

/** Divisões do plano do halo (largura, comprimento): ~65 cm por célula, para acompanhar o piso. */
export const NEON_GRID = [10, 14];

/**
 * Num degrau (guia), a malha ligaria o asfalto à calçada por dentro dela e o halo sumiria nessa faixa: o ponto antes do
 * degrau sobe junto. O que conta é o quanto o vizinho passa do prolongamento da rampa: numa ladeira nada muda.
 */
export function liftSteps(H, nx, ny, min = 0.02) {
  const pass = (start, step, n) => {
    let prev = H[start];
    for (let k = 0; k < n; k++) {
      const i = start + k * step, h = H[i], next = k < n - 1 ? H[i + step] : h;
      const up = k ? h - prev : next - h, down = k < n - 1 ? h - next : prev - h;
      const ahead = k < n - 1 && k ? next - h - Math.max(0, up) : 0, behind = k && k < n - 1 ? prev - h - Math.max(0, down) : 0;
      const lift = Math.max(ahead, behind);
      prev = h;
      if (lift > min) H[i] = h + lift;
    }
  };
  for (let j = 0; j < ny; j++) pass(j * nx, 1, nx);
  for (let i = 0; i < nx; i++) pass(i, nx, ny);
}
