/**
 * Identificação de dispositivos a partir do `pad.id` (o formato muda entre navegadores).
 * Chrome/Edge: "Nome (STANDARD GAMEPAD Vendor: 046d Product: c24f)" · Firefox: "046d-c24f-Nome".
 * O índice do pad nunca serve de chave: muda a cada conexão.
 */
export function parseDeviceId(id = '') {
  const text = String(id);
  let m = /Vendor:\s*([0-9a-f]{4})\s+Product:\s*([0-9a-f]{4})/i.exec(text);
  if (m) {
    return { vendor: m[1].toLowerCase(), product: m[2].toLowerCase(), name: text.replace(/\s*\([^()]*Vendor:[^()]*\)\s*$/i, '').trim() || text };
  }
  m = /^([0-9a-f]{4})-([0-9a-f]{4})-(.*)$/i.exec(text);
  if (m) return { vendor: m[1].toLowerCase(), product: m[2].toLowerCase(), name: m[3].trim() || text };
  return { vendor: '', product: '', name: text.trim() };
}

/** Chave estável do dispositivo: vendor:product, ou nome + quantidade de eixos/botões. */
export function deviceKey(pad) {
  const { vendor, product, name } = parseDeviceId(pad?.id);
  if (vendor && product) return vendor + ':' + product;
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'desconhecido';
  return slug + ':' + (pad?.axes?.length ?? 0) + 'a' + (pad?.buttons?.length ?? 0) + 'b';
}

export function deviceName(pad) {
  return parseDeviceId(pad?.id).name || 'Dispositivo';
}

const GAMEPAD_RE = /xbox|xinput|dualshock|dualsense|playstation|\bps[345]\b|wireless controller|switch pro|joy-?con|stadia|8bitdo|standard gamepad/i;
const WHEEL_RE = /wheel|racing|driving|volante|\bg2[579]\b|g920|g923|g29|g27|g25|dfgt|\bdfp\b|driving force|\bt[135]00|t-?150|tmx|ts-?xw|t-?gt|fanatec|\bcsl\b|moza|simagic|simucube|pxn|v900|\bv10\b|\bv12\b|thrustmaster|speedlink|trust gxt|saitek|sidewinder|\bffb\b|force feedback/i;

/**
 * 'gamepad' (controle no padrão Xbox, caminho antigo), 'wheel' (volante: vai para o pipeline calibrável)
 * ou 'unknown'. `role` é a escolha do jogador gravada no perfil ('auto' | 'wheel' | 'gamepad').
 */
export function classifyPad(pad, role = 'auto') {
  if (role === 'wheel' || role === 'gamepad') return role;
  const id = String(pad?.id || '');
  if (WHEEL_RE.test(id)) return 'wheel';
  if (pad?.mapping === 'standard' || GAMEPAD_RE.test(id)) return 'gamepad';
  return 'unknown';
}
