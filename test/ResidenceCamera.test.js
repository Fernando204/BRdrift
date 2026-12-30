// Câmera na garagem do prédio: fica abaixo da laje e acima do chão, no mapa plano e com o relevo de Salto.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PerspectiveCamera } from 'three';
import { ResidenceExterior } from '../src/environment/residence/ResidenceExterior.js';
import { CAMERA_CEILING, residenceWorldPoint } from '../src/environment/residence/ResidenceLayout.js';
import { TerrainField, inflate } from '../src/environment/maps/terrain/TerrainField.js';

const DIR = new URL('../assets/maps/salto_de_pirapora/', import.meta.url);

/** O prédio posto no terreno T pelo próprio buildSteps (só o primeiro passo: não precisa de materiais). */
function residenceOn(T) {
  const chunk = { group: { add() {} }, detail: [] };
  const map = {
    chunks: { at: () => chunk },
    siteY: (x, z) => T.active ? T.siteAt(x, z, 1.5)?.y ?? T.heightAt(x, z) : 0,   // como CityMap.siteY
  };
  const site = new ResidenceExterior(map);
  if (T.active) for (const st of site.terrainSites()) {
    st.y = T.rawHeightAt(st.entrance.x, st.entrance.z);
    T.addSite(st);
  }
  // os materiais usam canvas (só no navegador): a cota é aplicada antes deles
  try { site.buildSteps().next(); } catch (e) { if (!/document/.test(e.message)) throw e; }
  return site;
}

function constrained(site, u, v, y) {
  const p = residenceWorldPoint(u, v), camera = new PerspectiveCamera();
  camera.position.set(p.x, y, p.z);
  site.constrainCamera(camera);
  assert.equal(camera.position.x, p.x);
  assert.equal(camera.position.z, p.z);
  return camera.position.y;
}

function check(site, ground) {
  assert.equal(constrained(site, 0, -5, ground + 3.4), ground + CAMERA_CEILING, 'acima da laje: desce até ela');
  assert.equal(constrained(site, 0, -5, ground + 1.8), ground + 1.8, 'abaixo da laje: não mexe');
  assert.equal(constrained(site, 0, 4, ground + 3.4), ground + 3.4, 'na rua: não mexe');
}

test('câmera na garagem do prédio, mapa plano: teto a 2,5 m', () => {
  check(residenceOn(TerrainField.FLAT), 0);
});

test('câmera na garagem do prédio, relevo de Salto: teto a 2,5 m do piso do lote, nunca embaixo da terra', async () => {
  const meta = JSON.parse(readFileSync(new URL('salto_de_pirapora.terrain.json', DIR), 'utf8'));
  const T = TerrainField.fromPacked(meta, await inflate(readFileSync(new URL('salto_de_pirapora.terrain.bin', DIR))));
  const site = residenceOn(T), floor = residenceWorldPoint(0, -5), ground = T.heightAt(floor.x, floor.z);
  assert.ok(ground > 10, `o lote fica bem acima da cota zero (${ground.toFixed(1)} m)`);
  check(site, ground);
});
