import { DisplayCars } from '../DisplayCars.js';
import { GaragePanel } from '../../ui/GaragePanel.js';
import { GARAGE_BAYS, GARAGE_FLOOR_Y, BAY_EXIT_V, inGarageZone } from './GarageLayout.js';

const DOORS_RANGE = 140;      // m: perto assim, os portões das suas garagens ficam abertos onde há carro
const DISPLAY_RANGE = 90;     // m: os carros guardados aparecem nos boxes da garagem mais perto
const MAX_SPEED = 3;          // m/s: de carro, o botão da garagem só aparece devagar

/**
 * Garagens no jogo: o botão GARAGEM N no pátio (a pé ou de carro, devagar), os portões das suas garagens
 * abertos nos boxes com carro (e os carros guardados lá dentro), a placa À VENDA nas que não são suas e o
 * painel (GaragePanel) para pegar um carro, guardar o carro em uso ou comprar a garagem.
 *
 * Quem decide tudo é o servidor (GarageService): em qual garagem está cada carro, se cabe, se pode comprar.
 * O carro em uso conta na última garagem em que foi guardado; ao pegar outro carro, o que estava em uso
 * fica guardado nesta garagem se couber (senão continua contando na dele).
 */
export class GarageManager {
  constructor(game) {
    this.game = game;
    this.exterior = null;
    this.display = new DisplayCars(game);
    this.panel = new GaragePanel(game, this);
    this.shown = null;           // id da garagem com carros nos boxes
    this.timer = 0;
  }

  get session() { return this.game.session; }
  get open() { return this.panel.open; }

  setMap(map) {
    this.reset();
    this.exterior = map?.garages || null;
  }

  /** Fim de partida, troca de mapa: fecha o painel e tira os carros dos boxes. */
  reset() {
    this.panel.close();
    this.display.clear();
    this.shown = null;
  }

  /** Garagem (do mapa atual) cujo pátio contém (x, z). */
  siteAt(x, z) {
    return this.exterior?.sites.find(s => inGarageZone(s.site, x, z)) || null;
  }

  /**
   * Carros guardados na garagem pelo box de cada um (índice = box; vazio = undefined). O box vem do servidor
   * e fica reservado enquanto o carro está em uso; sem box (perfil antigo), o carro vai para o primeiro livre.
   */
  bayCars(id) {
    const bays = new Array(GARAGE_BAYS.length), cars = this.session.carsIn(id);
    for (const car of cars) if (Number.isInteger(car.bay) && car.bay >= 0 && car.bay < bays.length && !bays[car.bay]) bays[car.bay] = car;
    for (const car of cars) {
      if (bays.includes(car)) continue;
      const free = bays.findIndex(b => !b);
      if (free >= 0) bays[free] = car;
    }
    return bays;
  }

  /** Botão GARAGEM N: no pátio, a pé ou ao volante (devagar). */
  availableAction() {
    const g = this.game;
    if (!this.exterior || this.open || !g.playing || g.club.active || g.residence.active || g.workshop.active || g.boating.active || g.player.inPassengerSeat) return null;
    const inCar = g.player.inVehicle;
    if (inCar && g.controller.speedMs > MAX_SPEED) return null;
    const p = inCar ? g.controller.state : g.player.body, s = this.siteAt(p.x, p.z);
    return s ? ['garagem', 'GARAGEM ' + s.site.number, g.input.label('acao')] : null;
  }

  /** Abre o painel da garagem onde o jogador está. */
  run() {
    const g = this.game, p = g.player.inVehicle ? g.controller.state : g.player.body, s = this.siteAt(p.x, p.z);
    if (s) this.panel.show(s.site);
  }

  // ------------------------------------------------------------------ por quadro
  update(dt) {
    if (!this.exterior) return;
    const g = this.game;
    this.display.setNight(!!g.environment.night);
    if ((this.timer -= dt) > 0) return;
    this.timer = 0.25;                       // portões e boxes não precisam de conferência a cada quadro
    const focus = g.focus, online = this.session.loggedIn, active = this.session.profile?.selectedCar;
    let nearest = null, nearestD = Infinity;
    for (const s of this.exterior.sites) {
      const id = s.site.id, d = Math.hypot(focus.x - s.site.x, focus.z - s.site.z), owned = online && this.session.ownsGarage(id);
      this.exterior.setForSale(id, online && !owned);
      const cars = owned && d < DOORS_RANGE ? this.bayCars(id) : [];
      this.exterior.setDoors(id, GARAGE_BAYS.map(b => !!cars[b.index]));
      if (owned && d < DISPLAY_RANGE && d < nearestD) nearest = s, nearestD = d;
    }
    const id = nearest?.site.id || null;
    const list = [];
    if (nearest) {
      this.bayCars(id).forEach((car, i) => {
        if (!car || car.id === active) return;   // vazio, ou está com o jogador (o box fica reservado)
        const bay = GARAGE_BAYS[i], p = nearest.frame.toWorld(bay.u, bay.v);
        list.push({ key: id + ':' + car.id, carId: car.carId, look: car, x: p.x, z: p.z, h: nearest.frame.heading(0, 1), y: GARAGE_FLOOR_Y });
      });
    }
    this.shown = id;
    this.display.set(list);
  }

  /**
   * Pegou o carro do box (bayIndex) desta garagem: ele aparece no pátio, diante do portão, de frente para
   * a rua. Quem estava ao volante continua ao volante (agora no carro novo).
   */
  placeTaken(site, bayIndex) {
    const g = this.game, s = this.exterior?.get(site.id);
    if (!s || !g.controller) return;
    const bay = GARAGE_BAYS[bayIndex] || GARAGE_BAYS[0], p = s.frame.toWorld(bay.u, BAY_EXIT_V), st = g.controller.state;
    st.x = p.x, st.z = p.z, st.h = s.frame.heading(0, 1);
    st.groundY = undefined;
    g.controller.resetMotion();
    g.vehicle.doorTarget = 0;
    if (g.player.inVehicle) g.cameraController.reset(st.h);
    else {                                   // a pé: o jogador fica ao lado do carro, sem ficar dentro dele
      const b = g.player.body, side = s.frame.toWorld(bay.u + (bay.u > 0 ? -2.3 : 2.3), BAY_EXIT_V + 1.2);
      if (Math.hypot(b.x - p.x, b.z - p.z) < 3) b.x = side.x, b.z = side.z;
    }
    this.timer = 0;
  }
}
