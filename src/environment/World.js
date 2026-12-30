import { PRUNED } from '../core/SceneWalk.js';
import { PerspectiveCamera } from 'three';
import { MAPS } from './maps/maps.config.js';
import { placeCityExtras } from './maps/citySites.js';
import { characterManager } from '../characters/CharacterManager.js';
import { Pacer } from '../core/streaming/Pacer.js';
import { MapStreamer } from '../core/streaming/MapStreamer.js';
import { Errands, LANE } from '../core/streaming/Errands.js';
import { GpuWarmer } from '../core/streaming/GpuWarmer.js';

/**
 * Mapa ativo: troca de mapa, com o próximo preparado antes da hora e os últimos guardados (MapStreamer), e descarta os outros
 * (geometrias, materiais, texturas e dados).
 */
export class World {
  /**
   * @param game { headlights(): faróis do carro do jogador; detail(): opções gráficas para setDetail; position(): onde ele está }
   */
  constructor(environment, assets, renderer = null, game = null) {
    this.environment = environment;
    this.assets = assets;
    this.map = null;
    this.renderer = renderer;
    this.errands = new Errands();
    const stage = this.stage = () => ({ scene: environment.scene, headlights: game.headlights() });
    this.streamer = renderer && new MapStreamer({
      create: (id, pacer, from) => MAPS[id].create(assets, MAPS[id], environment, pacer, from),
      canStream: id => !!MAPS[id]?.stream,
      place: placeCityExtras,
      position: game.position,
      eyes: (at, y = 0) => {                       // quem chega: um pouco acima do chão, olhando para a frente
        const c = new PerspectiveCamera(60, 16 / 9, 0.1, 2000);
        c.position.set(at.x, y + 3, at.z), c.rotation.y = (at.h || 0) + Math.PI, c.updateMatrixWorld();
        return c;
      },
      ready: map => {
        map.setNight(environment.night);
        map.setDetail?.(game.detail());
        if (environment.last) map.airport?.setDaylight(environment.daylight, environment.tint);
      },
      sleep: map => { characterManager.sleep(map.group, true), map.gps?.clear(), map.sleep?.(); },
      wake: map => { characterManager.sleep(map.group, false), map.wake?.(); },
      free: map => this.#free(map),
      keepShaders: () => renderer.shaders.keep(),
      warmer: new GpuWarmer(renderer, stage),
    });
  }

  /**
   * Leva à GPU, em segundo plano, um interior (uma cena própria) ou o que vai aparecer nele. Entrar depois é só o escurecer da tela.
   * @param root o que preparar: a cena inteira, um objeto que ainda não está nela, ou uma função que devolve os objetos na hora
   */
  prepareInterior(name, scene, root = scene) {
    const warmer = new GpuWarmer(this.renderer, () => ({ scene, headlights: [] }));
    return this.errands.run(name, async p => {
      warmer.pacer = p;
      scene.updateMatrixWorld();
      const what = typeof root === 'function' ? { visible: true, children: root() } : root;      // juntos: texturas e shaders em comum vão uma vez só
      for (const o of what === root ? [root] : what.children) o.updateMatrixWorld();
      await p.drive(warmer.essential(what, { x: 0, y: 0, z: 0 }, true));
      this.renderer.shaders.keep();
    }, LANE.NOW);
  }

  /** O mesmo para um carro que vai aparecer na rua. Os shaders com os faróis ao contrário vêm depois, sem segurar o carro. lane: a pressa (Errands.js). */
  prepareInStreet(name, root, lane = LANE.SOON) {
    return this.errands.run(name, async p => {
      if (lane === LANE.LATER && !root.parent) return;               // já saiu de cena
      root.updateMatrixWorld();
      const warmer = new GpuWarmer(this.renderer, this.stage);
      warmer.pacer = p;
      const rest = await p.drive(warmer.essential(root, { x: 0, z: 0 }, true));
      this.renderer.shaders.keep();
      this.errands.run(name + ' (faróis)', async q => {
        if (!root.parent) return;
        warmer.pacer = q;
        await q.drive(rest);
        this.renderer.shaders.keep();
      }, LANE.LATER);
    }, lane);
  }

  /**
   * A vez do trabalho em segundo plano neste quadro, antes de o jogo desenhar. Primeiro o que o jogador pode precisar já (o interior
   * à frente dele); depois o mapa para onde ele vai, dando um quadro em quatro aos carros expostos e afins.
   */
  tick(spent, frame) {
    const { errands, streamer } = this;
    if (errands.urgent || !streamer) return void errands.tick();
    const next = streamer.job, share = next && !next.taken ? 4 : 2;
    if (errands.busy && (!next || (this.turn = ((this.turn || 0) + 1) % share) === 0)) errands.tick();
    else streamer.tick(spent, frame);
  }

  get mapId() {
    return this.map ? this.map.id : null;
  }

  /** @param travel true: em jogo, vindo do mapa atual (túnel, voo): usa o que foi preparado e leva tudo à GPU antes de mostrar */
  async setMap(id, { travel = false } = {}) {
    if (this.map && this.map.id === id) return this.map;
    const config = MAPS[id], streamer = this.streamer;
    if (!config) throw new Error(`Mapa desconhecido: ${id}`);
    const previous = this.map;
    let next;
    if (streamer && ((travel && config.stream) || streamer.isReady(id))) next = (await streamer.take(id, previous?.id)).map, this.warm = true;
    else next = await new Pacer().job(p => config.create(this.assets, config, this.environment, p)), this.warm = false;

    this.map = next;
    if (streamer) streamer.active = next;
    if (previous) {
      this.environment.scene.remove(previous.group);
      streamer ? streamer.park(previous) : this.#free(previous);
    }
    placeCityExtras(id);
    next.group[PRUNED] = false;                 // (SceneWalk: o que está escondido no mapa não gasta tempo)
    this.environment.scene.add(next.group);
    this.environment.setGroundScale(next.groundScale);
    this.environment.setGroundVisible(!next.terrain?.active && !next.hidesGround);
    this.environment.setAtmosphere(next.atmosphere || null);
    this.environment.setMapFogFar(next.fogFar);
    this.environment.setSeaClip(next.seaClip || null);
    next.setNight(this.environment.night);
    return next;
  }

  #free(map) {
    map.dispose();
    const inUse = new Set([this.map, this.streamer?.job?.map, ...[...(this.streamer?.parked.values() || [])].map(e => e.map)].flatMap(m => (m ? [m.dataUrl, ...(m.assetUrls || [])] : [])));
    for (const url of [map.dataUrl, ...(map.assetUrls || [])]) if (url && !inUse.has(url)) this.assets.release(url);   // dados JSON, relevo e modelos (lancha da praia)
  }
}
