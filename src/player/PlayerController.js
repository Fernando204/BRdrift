import { Quaternion, Vector3 } from 'three';
import { Character } from '../characters/Character.js';
import { Appearance } from '../characters/Appearance.js';
import { FirstPersonController } from './FirstPersonController.js';

const DOOR_CLOSE_DELAY = 1.7;      // s: a porta fecha depois que o personagem senta
const _passengerPosition = new Vector3();
const _passengerQuaternion = new Quaternion();
const _passengerForward = new Vector3();

/**
 * O jogador: motorista, passageiro sincronizado ou a pé. Cuida de entrar/sair e andar.
 * O movimento a pé continua em primeira pessoa (FirstPersonController); o personagem 3D acompanha o
 * corpo físico e é o que os outros jogadores veem (localmente ele só projeta sombra na visão em 1ª pessoa).
 */
export class PlayerController {
  constructor(scene, canvas) {
    this.scene = scene;
    this.inVehicle = true;
    this.inPassengerSeat = false;
    this.passengerVehicle = null;
    this.passengerDriverId = null;
    this.body = { x: 0, y: 0, z: 0, h: 0, vx: 0, vz: 0, vy: 0, r: 0, speed: 0, phase: 0, grounded: true };
    this.character = new Character(Appearance.player('jogador'), { npc: false });
    this.character.alwaysNear = true;
    this.firstPerson = new FirstPersonController(canvas);
    this.firstPerson.bindMouse();
    this.onMessage = null;
    this.doorTimer = 0;
    this.doorVehicle = null;
  }

  /** Aparência a partir do nome da conta: os outros jogadores calculam a mesma a partir do seu nome. */
  setIdentity(name) {
    this.character.setLook(Appearance.player(name || 'jogador'));
  }

  /** Posição que o minimapa, o GPS, a câmera e as sombras devem seguir. */
  focus(vehicleState) {
    if (this.inPassengerSeat) return this.body;
    return this.inVehicle ? vehicleState : this.body;
  }

  #standPoint(vs, cfg) {
    const [lx, lz] = cfg.door.standPoint, c = Math.cos(vs.h), s = Math.sin(vs.h);
    return { x: vs.x + lx * c + lz * s, z: vs.z - lx * s + lz * c };
  }

  /** Sentado no banco do motorista, sem animação (carro recém-carregado, fim de partida). */
  sitIn(vehicle) {
    this.character.sitIn(vehicle, 'driver');
  }

  enterPassenger(vehicle, driverId, vehicleState, map) {
    this.inPassengerSeat = true;
    this.passengerVehicle = vehicle;
    this.passengerDriverId = driverId;
    this.passengerState = vehicleState;
    this.passengerMap = map;
    this.body.vx = this.body.vz = this.body.vy = this.body.speed = 0;
    this.firstPerson.reset(vehicleState.h);
    this.firstPerson.setEnabled(false);
    if (this.character.root.parent === this.scene) this.character.enterVehicle(vehicle, 'passenger', this.scene);
    else this.character.sitIn(vehicle, 'passenger');
    this.syncPassengerBody();
  }

  syncPassengerBody() {
    if (!this.inPassengerSeat || !this.passengerVehicle) return;
    this.passengerVehicle.model.updateWorldMatrix(true, true);
    this.character.root.getWorldPosition(_passengerPosition);
    this.character.root.getWorldQuaternion(_passengerQuaternion);
    _passengerForward.set(0, 0, 1).applyQuaternion(_passengerQuaternion);
    this.body.x = _passengerPosition.x;
    this.body.y = _passengerPosition.y;
    this.body.z = _passengerPosition.z;
    this.body.h = Math.atan2(_passengerForward.x, _passengerForward.z);
    this.body.vx = this.body.vz = this.body.vy = this.body.speed = 0;
    this.body.grounded = true;
  }

  exitPassenger(map = this.passengerMap, animate = true) {
    if (!this.inPassengerSeat || !this.passengerVehicle) return false;
    const vehicle = this.passengerVehicle, state = this.passengerState;
    const [lx, lz] = vehicle.config.door.standPoint, c = Math.cos(state.h), s = Math.sin(state.h);
    const point = { x: state.x - lx * c + lz * s, z: state.z + lx * s + lz * c };
    Object.assign(this.body, { x: point.x, z: point.z, h: state.h, y: 0, vx: 0, vz: 0, vy: 0, grounded: true, speed: 0 });
    this.firstPerson.resolveSafeSpawnPoint(this.body, point, map, state, vehicle.config);
    this.body.y = map?.surfaceHeight?.(this.body.x, this.body.z, state.groundY) ?? 0;
    if (animate && this.character.seat) this.character.exitVehicle(this.scene, this.body.x, this.body.y, this.body.z, this.body.h);
    else this.character.standIn(this.scene, this.body.x, this.body.z, this.body.h, this.body.y);
    this.inPassengerSeat = false;
    this.passengerVehicle = this.passengerDriverId = this.passengerState = this.passengerMap = null;
    this.firstPerson.reset(this.body.h);
    this.firstPerson.setEnabled(true);
    return true;
  }

  enter(vehicle, ctrl, animate = true) {
    this.inVehicle = true;
    ctrl.stopEngine();
    this.body.speed = this.body.vx = this.body.vz = 0;
    if (animate && this.character.root.parent) {
      this.character.enterVehicle(vehicle, 'driver', this.scene);
      this.doorVehicle = vehicle;
      this.doorTimer = DOOR_CLOSE_DELAY;       // senta primeiro, depois fecha a porta
      vehicle.doorTarget = 1;
    } else {
      vehicle.doorTarget = 0;
      this.sitIn(vehicle);
    }
  }

  /** Só sai com o carro (quase) parado; desliga o motor e abre a porta. */
  exit(vehicle, ctrl, map, animate = true) {
    if (ctrl.speedMs > 1.2) {
      this.onMessage?.(vehicle.isMotorcycle ? 'Pare a moto para descer' : 'Pare o carro para sair', 1.5);
      return false;
    }
    ctrl.stopEngine();
    this.inVehicle = false;
    this.doorTimer = 0;
    vehicle.doorTarget = 1;
    const p = this.#standPoint(ctrl.state, vehicle.config);
    Object.assign(this.body, { x: p.x, z: p.z, h: ctrl.state.h, y: 0, vx: 0, vz: 0, vy: 0, grounded: true, speed: 0 });
    this.firstPerson.resolveSafeSpawnPoint(this.body, p, map, ctrl.state, vehicle.config);
    this.body.y = map.surfaceHeight?.(this.body.x, this.body.z, ctrl.state.groundY) ?? 0;   // no andar do carro
    const b = this.body;
    if (animate && this.character.seat) this.character.exitVehicle(this.scene, b.x, b.y, b.z, b.h);
    else this.character.standIn(this.scene, b.x, b.z, b.h, b.y);
    return true;
  }

  /** Número que muda sempre que a lista de ações possíveis mudaria (evita recriar a lista a cada quadro). */
  actionsKey(vehicle, ctrl) {
    if (this.inPassengerSeat) return 128;
    if (this.inVehicle) return 1 | (ctrl.startTimer > 0 ? 2 : 0) | (ctrl.engineOn ? 4 : 0) | (ctrl.speedMs < 1.2 ? 8 : 0);
    return 16;   // a pé: ver openingKey
  }

  /** Porta ou capô ao alcance de quem está a pé, com o estado dele (muda quando a ação oferecida mudaria). */
  openingKey(vehicle, ctrl) {
    if (this.inPassengerSeat || this.inVehicle) return '';
    const near = vehicle.openings.nearest(this.body, ctrl.state);
    return near ? near.id + (near.open ? 1 : 0) + (vehicle.openings.blocking ? 'b' : '') : '';
  }

  /**
   * Ações possíveis agora: [id, texto, tecla]. Dentro do carro: partida e sair; passageiro: sair;
   * a pé, a porta ou o capô mais perto: abrir ou fechar, e entrar pela do motorista.
   */
  availableActions(vehicle, ctrl, keyLabel) {
    if (this.inPassengerSeat) return [['sair-passageiro', 'SAIR DO VEÍCULO', keyLabel('acao', 'sair-passageiro')]];
    if (this.inVehicle) {
      const list = [];
      if (ctrl.startTimer > 0) list.push(['', 'Dando partida…', '']);
      else list.push(['partida', ctrl.engineOn ? 'Desligar motor' : 'Dar partida', keyLabel('partida')]);
      if (ctrl.speedMs < 1.2) list.push(['sair', vehicle.isMotorcycle ? 'Descer da moto' : 'Sair do carro', keyLabel('acao', 'sair')]);
      return list;
    }
    const near = vehicle.openings.nearest(this.body, ctrl.state);
    if (!near) return [];
    if (near.id === 'moto') return [['entrar', 'Subir na moto', keyLabel('acao', 'entrar')]];
    if (near.id !== 'fl') return [['abertura:' + near.id, near.label, keyLabel('acao')]];
    if (!near.open) return [['abrir', 'Abrir porta', keyLabel('acao', 'abrir')]];
    const close = ['fechar', 'Fechar porta', keyLabel('abertura')];
    return vehicle.openings.blocking ? [close] : [['entrar', 'Entrar no carro', keyLabel('acao', 'entrar')], close];
  }

  /**
   * Movimento a pé (WASD relativo à direção horizontal da câmera, Espaço pula, corrida) e colisões; o
   * personagem 3D acompanha, sempre de frente para onde anda.
   * @param camera câmera do jogo (1ª ou 3ª pessoa) · @param firstPersonView câmera na cabeça do personagem
   */
  update(dt, input, map, vehicleState, vehicleConfig, camera = null, firstPersonView = true) {
    if (this.inPassengerSeat) return;
    this.firstPerson.update(dt, input, map, vehicleState, vehicleConfig, this.body, camera, firstPersonView);
    this.character.follow(this.body);
  }

  /** Todo quadro: fecha a porta depois de sentar. */
  tick(dt) {
    if (this.doorTimer > 0 && (this.doorTimer -= dt) <= 0 && this.inVehicle && this.doorVehicle) this.doorVehicle.doorTarget = 0;
  }

  /**
   * Como o personagem local aparece: full (câmera de fora) ou shadow (1ª pessoa: a câmera fica na
   * cabeça; só a sombra aparece). Só muda a cópia local: os outros jogadores desenham o seu personagem completo.
   */
  setView(mode) {
    this.character.setMode(mode);
  }
}
