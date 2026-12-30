import { AssetManager } from './AssetManager.js';
import { Renderer } from './Renderer.js';
import { GameLoop } from './GameLoop.js';
import { Settings } from './Settings.js';
import { CameraController, CameraMode } from './Camera.js';
import { Environment } from '../environment/Environment.js';
import { Lighting } from '../environment/Lighting.js';
import { World } from '../environment/World.js';
import { LANE } from './streaming/Errands.js';
import { prepareCar } from '../environment/DisplayCars.js';
import { SkidMarks } from '../environment/effects/SkidMarks.js';
import { TireSmoke } from '../environment/effects/TireSmoke.js';
import { TireHeat, smokeBits } from '../vehicles/TireHeat.js';
import { NitroFlames } from '../environment/effects/NitroFlames.js';
import { SpeedEffects } from './SpeedEffects.js';
import { NitroSystem } from '../systems/NitroSystem.js';
import { ThrusterSystem } from '../systems/ThrusterSystem.js';
import { tuningFor } from '../vehicles/Tuning.js';
import { InputSystem } from '../systems/InputSystem.js';
import { AudioSystem } from '../systems/AudioSystem.js';
import { MusicSystem, RADIO_STATIONS, musicAt } from '../systems/MusicSystem.js';
import { PhysicsSystem } from '../systems/PhysicsSystem.js';
import { VehicleSystem } from '../systems/VehicleSystem.js';
import { PlayerController } from '../player/PlayerController.js';
import { HUD } from '../ui/HUD.js';
import { Menu } from '../ui/Menu.js';
import { GamepadController } from '../input/gamepad/GamepadController.js';
import { WheelController } from '../input/wheel/WheelController.js';
import { GpsMap } from '../ui/GpsMap.js';
import { TouchControls } from '../ui/TouchControls.js';
import { VEHICLES } from '../vehicles/vehicles.config.js';
import { isMotorcycle, vehicleConfig } from '../vehicles/registry.js';
import { VehicleCustomization } from '../vehicles/VehicleCustomization.js';
import { Vehicle } from '../vehicles/Vehicle.js';
import { GAME, GRAPHICS_PRESETS } from '../utils/Constants.js';
import { PerformanceMonitor } from './PerformanceMonitor.js';
import { sceneCensus, sceneMemory } from './SceneStats.js';
import { Benchmark } from './Benchmark.js';

const COMPILE_LIMIT_MS = 8000;   // máximo de espera pelos shaders (depois disso o que faltar compila ao aparecer)

/** Espera o próximo quadro (com limite: em aba escondida o rAF não dispara). */
const nextFrame = () => new Promise(resolve => {
  const timer = setTimeout(resolve, 100);
  requestAnimationFrame(() => (clearTimeout(timer), resolve()));
});
import { DiagnosticsPanel } from '../ui/DiagnosticsPanel.js';
import { shaderCast } from '../characters/ShaderCast.js';
import { $ } from '../utils/Helpers.js';
import { appBridge } from '../platform/AppBridge.js';
import { ApiClient, ApiError } from '../net/ApiClient.js';
import { Session } from '../net/Session.js';
import { OfflineAccount } from '../net/offline/OfflineAccount.js';
import { OfflineStore } from '../net/offline/OfflineStore.js';
import { OfflineTaxi } from '../net/offline/OfflineTaxi.js';
import { MultiplayerClient } from '../net/MultiplayerClient.js';
import { encodeRig } from '../freight/RigNet.js';
import { RemotePlayers, STATE_FLAGS } from '../multiplayer/RemotePlayers.js';
import { TaxiSystem } from '../systems/TaxiSystem.js';
import { FreightSystem } from '../freight/FreightSystem.js';
import { DeliverySystem } from '../delivery/DeliverySystem.js';
import { RaceSystem } from '../systems/race/RaceSystem.js';
import { FuelSystem } from '../systems/FuelSystem.js';
import { Refueling } from '../systems/Refueling.js';
import { Boundary } from '../systems/Boundary.js';
import { SocialSystem } from '../social/SocialSystem.js';
import { Boating } from '../systems/Boating.js';
import { Fishing } from '../systems/Fishing.js';
import { FishShop } from '../systems/FishShop.js';
import { DriftScoring } from '../systems/DriftScoring.js';
import { Showroom } from '../environment/Showroom.js';
import { Aviation } from '../aviation/Aviation.js';
import { hourAt, daylight, clockText, moonPhase } from '../environment/DayCycle.js';
import { wheelLibrary } from '../vehicles/WheelLibrary.js';
import { Interface } from '../ui/Interface.js';
import { characterLibrary } from '../characters/CharacterLibrary.js';
import { characterManager } from '../characters/CharacterManager.js';
import { DEFAULT_NEON_COLOR } from '../vehicles/Neon.js';
import { GymManager } from '../environment/gym/GymManager.js';
import { ClubManager } from '../environment/club/ClubManager.js';
import { WorkshopManager } from '../environment/workshop/WorkshopManager.js';
import { CITY_FRAME } from '../environment/workshop/WorkshopLayout.js';
import { CLUB_HEADING_TO_BUILDING, clubWorldPoint } from '../environment/club/ClubLayout.js';
import { ResidenceManager } from '../environment/residence/ResidenceManager.js';
import { GarageManager } from '../environment/garage/GarageManager.js';
import { ARENAS, ARENA_IDS } from '../environment/maps/arena/arenas.config.js';
import { DriftTrail } from '../drift/DriftTrail.js';
import { DriftGuru } from '../environment/guru/DriftGuru.js';
import { MotoShopManager } from '../environment/motoshop/MotoShopManager.js';
import { DealerManager } from '../environment/dealer/DealerManager.js';
import { TrailerSystem } from '../systems/TrailerSystem.js';
import { Reconnector } from '../net/Reconnector.js';
import { ConnectionBanner } from '../ui/ConnectionBanner.js';
import { residenceWorldPoint, DEBUG_SPOT as RESIDENCE_DEBUG_SPOT, HEADING_TO_BUILDING as RESIDENCE_HEADING } from '../environment/residence/ResidenceLayout.js';
import { TrafficSystem } from '../systems/TrafficSystem.js';
import { initCityLight, updateCityLight } from '../vehicles/CityLight.js';
import { updateCabinLight } from '../vehicles/CabinLight.js';
import { FINISHES, withType } from '../vehicles/Finishes.js';
import { deviceName } from '../input/wheel/deviceId.js';

const MAP_NAMES = { circuito: 'Circuito', salto: 'Salto de Pirapora', praia: 'Enseada do Sol', rodovia: 'Rodovia do Mar', jua: 'Jua', tupi: 'Tupi', maraca: 'Maracá', pitanga: 'Pitanga', aurora: 'Monte Aurora', itavera: 'Itaverá', ...Object.fromEntries(Object.values(ARENAS).map(a => [a.id, a.name])) };
const CABIN_LIGHT_AFTER_EXIT = 8;   // s
/** Troca de cidade com o mapa já pronto: escurece, troca num quadro e clareia. */
const QUICK_FADE_MS = 120;
function fade(el, from, to, ms) {
  const before = el.getAnimations(), a = el.animate([{ opacity: from }, { opacity: to }], { duration: ms, easing: 'ease-out', fill: to ? 'forwards' : 'none' });
  for (const old of before) old.cancel();
  return a.finished.catch(() => {});
}
const TRAVEL_MIN_MS = 1100;
const TUNNEL_MAPS = ['salto', 'praia', 'rodovia', 'jua', 'tupi', 'maraca', 'pitanga', 'aurora', 'itavera', ...ARENA_IDS];   // ligados por túneis (dentro de uma sala dá para ir de um ao outro)
const SAVE_POSITION_EVERY = 15;           // s: grava a posição online de tempos em tempos   // a tela do túnel fica pelo menos isso (dá tempo de ver a animação)

const LOGIN_AGAIN = 'Entrar de novo';      // botão do aviso de conexão quando a sessão expirou
/**
 * Orquestra o jogo: cria os sistemas, liga a interface às ações e define a ordem de atualização por quadro.
 * A lógica específica fica nos módulos (física, mapa, veículo, jogador, interface).
 */
export class Game {
  constructor() {
    this.started = false;        // passou do menu inicial
    this.paused = false;
    this.editMode = true;
    this.pausedAt = 0;
    this.vehicleId = GAME.defaultVehicle;     // trocado pelo salvo nas opções, logo abaixo
    this.physicsInput = { accel: false, brake: false, handbrake: false, steer: 0, steerDirect: false, manualReverse: false, speedSens: 0.6, assist: 0.5, steerMax: Infinity, smoothing: 0, digitalPedal: false };   // reaproveitado a cada passo
    this.shownLap = 0;
    this.exploringShown = null;
    this.keyLabelsVersion = 0;                  // muda quando as teclas são reconfiguradas (textos das ações)
    this.availableActionsBuilder = () => (this.wheelController.active ? this.wheelController : this.gamepadController).decorate(this.#availableActions());
    // objetos passados a cada quadro, criados uma vez só
    this.cameraContext = { menuOpen: true, vehicleState: ORIGIN, vehicleModel: null, cockpitOffset: null, onFoot: false, playerBody: null };
    this.audioContext = { engineLevel: 0, throttle: 0, engineOn: false, skid: 0, sound: null };

    this.settings = new Settings(Math.min(...Object.values(VEHICLES).map(v => v.colors.length)));
    if (VEHICLES[this.settings.vehicleId]) this.vehicleId = this.settings.vehicleId;
    this.settings.vehicleId = this.vehicleId;
    this.assets = new AssetManager();
    wheelLibrary.init(this.assets);   // rodas trocadas (oficina), baixadas só quando alguém usa
    characterLibrary.init(this.assets);   // personagens 3D (jogador, outros jogadores e NPCs): uma carga só
    this.renderer = new Renderer();
    this.speedFx = new SpeedEffects(this.renderer.renderer);   // desfoque e linhas acima de 125 km/h
    this.renderer.speedEffects = this.speedFx;
    this.environment = new Environment(this.renderer.renderer);
    this.scene = this.environment.scene;
    initCityLight(this.renderer.renderer, this.scene);   // postes e reflexos do lugar nos carros
    this.lighting = new Lighting(this.scene, this.environment.sunDirection);
    this.renderer.setSun(this.lighting);
    this.cameraController = new CameraController(this.renderer.canvas);
    this.applyGraphics();
    this.world = new World(this.environment, this.assets, this.renderer, {
      headlights: () => this.vehicle?.headlights || [],
      detail: () => this.worldDetail,
      position: () => this.focus,
    });
    this.vehicles = new VehicleSystem(this.scene, this.assets);
    this.traffic = new TrafficSystem(this.scene, this.vehicles);
    this.player = new PlayerController(this.scene, this.renderer.canvas);
    this.gym = new GymManager(this);            // academias: um prédio por cidade, um interior para todas
    this.club = new ClubManager(this);          // Astral Night Club: exterior no mapa, interior em cena própria
    this.workshop = new WorkshopManager(this);  // Auto Mecânica Pirapora: oficina física (personalização do carro)
    this.residence = new ResidenceManager(this); // casa do protagonista: prédio na rua, escadaria e apartamento 4
    this.smoke = new TireSmoke(this.scene);     // fumaça dos pneus (seu carro e os da sala)
    this.tireHeat = new TireHeat();             // quanto cada pneu seu está queimando
    this.pavedAt = (x, z, y) => { const map = this.world.map; return map.pavedAt ? map.pavedAt(x, z, y) : map.isOnRoad(x, z); };
    this.flames = new NitroFlames(this.scene);   // chama do nitro (seu carro e os da sala)
    this.skidMarks = new SkidMarks(this.scene, VEHICLES[this.vehicleId].tireContacts);
    this.input = new InputSystem(this.settings);
    this.audio = new AudioSystem(this.settings.volume);
    this.music = new MusicSystem({   // rádio: a música de cada pista ou a que o jogador escolher
      volume: this.settings.musicVolume, station: this.settings.radioStation, song: this.settings.radioSong,
      onStart: title => this.hud.message('♪ ' + title, 3.5),
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.music.suspend(); });
    this.hud = new HUD();
    this.editModeButton = $('editMode');
    this.monitor = new PerformanceMonitor(this.renderer.renderer);
    this.monitor.passes = this.renderer.passes;
    this.monitor.census = () => sceneCensus(this);
    this.monitor.memoryScan = () => sceneMemory(this.scene);
    this.renderer.monitor = this.monitor;
    this.diagnostics = new DiagnosticsPanel(this.monitor);
    this.diagnostics.setVisible(this.settings.diagnostics);
    this.benchmark = Benchmark.fromUrl();
    this.loop = new GameLoop((dt, now) => this.frame(dt, now), () => this.started && !this.traveling && (this.paused || this.gpsMap.open));
    this.netValues = [];                        // estado enviado à sala (reaproveitado)

    // jogo online: conta e economia (REST), salas (WebSocket), pontuação de drift e estúdio dos menus
    this.api = new ApiClient();
    this.session = new Session(this.api);
    this.mp = new MultiplayerClient();
    this.drift = new DriftScoring();
    this.showroom = new Showroom(this.scene.environment);
    this.showroom.setAspect(innerWidth, innerHeight);
    this.remote = new RemotePlayers(this.scene, this.vehicles, this.cameraController.camera, $('tags'));
    // altura do piso (asfalto acima do chão; nos prédios com andares, o piso perto de y)
    this.remote.groundAt = (x, z, y) => this.world.map?.surfaceHeight?.(x, z, y) ?? 0;
    this.remote.terrainAt = (x, z, y) => { const T = this.world.map?.terrain; return T?.active ? T.heightAt(x, z, y) : null; };   // relevo (null nos mapas planos)
    Vehicle.groundAt = (x, z, y) => this.world.map?.surfaceHeight?.(x, z, y) ?? 0;    // suspensão por roda (meio-fio, rampas)
    Vehicle.stepNormal = (x, z, out) => !!this.world.map?.curbNormal?.(x, z, out);
    this.remote.flames = this.flames;
    this.remote.prepareCar = v => prepareCar(this, v);
    this.remote.smoke = this.smoke;
    this.remote.pavedAt = this.pavedAt;
    const hear = p => { const c = this.cameraController.camera.position; return this.remote.loudnessAt(p, c.x, c.z) * 0.8; };
    this.remote.onNitroStart = p => this.audio.playNitroStart(hear(p));
    this.remote.onBlowOff = (p, bar) => this.audio.playBlowOff(bar, hear(p));
    this.matchRoom = null;
    this.#setupOffline();
    this.taxi = new TaxiSystem(this);          // Modo Táxi multiplayer (estado compartilhado no servidor)
    this.mode = null;                          // solo | room | party | offline (partida em andamento; offline: na cidade, com a conta guardada no aparelho)
    this.fuel = new FuelSystem(this);
    this.nitro = new NitroSystem(this);         // kit e cilindro de nitro do carro em uso
    this.nitro.onMessage = (text, seconds) => this.hud.message(text, seconds);
    this.thrusters = new ThrusterSystem(this);   // ultra propulsores do caminhão (tecla U)
    this.thrusters.onMessage = (text, seconds) => this.hud.message(text, seconds);
    this.refuel = new Refueling(this);
    this.boating = new Boating(this);           // barco de pesca da praia
    this.fishing = new Fishing(this);           // pesca no barco e nas margens
    this.fishShop = new FishShop(this);         // caixa térmica e peixaria
    this.garages = new GarageManager(this);      // garagens dos jogadores: galpões com interior (pegar e guardar carros)
    this.trailer = new TrailerSystem(this);       // carreta do caminhão: engate, desengate e física articulada
    this.freight = new FreightSystem(this);       // transporte de cargas: centros logísticos, contratos, carga na carreta e GPS
    this.delivery = new DeliverySystem(this);     // entregas de comida: restaurantes, pedidos, retirada, entrega e carreira
    this.trail = new DriftTrail(this);           // trilha de desafios do Guru (níveis, pistas e skins)
    this.guru = new DriftGuru(this);             // Guru do Drift: avalia o carro na Ilha do Drift
    this.aviation = new Aviation(this);         // aviões, hangares, loja e voos entre cidades
    this.remote.aircraft = this.aviation.remote;
    this.motoShop = new MotoShopManager(this);   // loja de motos: exposição e compra
    this.dealer = new DealerManager(this);       // concessionária: vitrine do dia e compra de carros
    this.race = new RaceSystem(this);            // corridas de rua: largadas na cidade, grid com NPCs e resultado
    this.boundary = new Boundary(this);         // fim do mapa: leva de volta para trás (sem parede invisível)
    this.fuel.onEmpty = () => this.hud.message('Pane seca! Acabou o combustível: chame o guincho', 5);
    this.fuel.onReserve = () => this.hud.message(this.refuel.guideToNearest()
      ? 'Combustível na reserva: o GPS mostra o posto mais perto'
      : this.world.map?.reserveHint || 'Combustível na reserva: procure um posto', 5);
    // fechou a aba: grava o que resta no tanque e, online, onde o jogador estava
    addEventListener('pagehide', () => { this.nitro.stop(true); this.fuel.flush(true); this.#savePosition(true); this.offline?.save(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.nitro.stop(true), this.fuel.flush(true), this.#savePosition(true), setTimeout(() => this.offline?.save()); });
    this.drift.onBank = (points, duration) => { if (this.trail.onBank(points)) return void this.hud.driftBanked(points); this.race.onDriftBank(points); this.#bankDrift(points, duration); };
    this.drift.onFail = () => this.hud.driftFail();
    this.mp.onPlayerJoin = p => { this.remote.add(p), this.aviation.remote.setLook(p.id, p.air); this.iface.toast(`${p.name} entrou na sala`); };
    this.mp.onPlayerLeave = id => {
      const name = this.remote.players.get(id)?.name;
      if (this.player.passengerDriverId === id) {
        this.player.exitPassenger(this.world.map, false);
        if (this.vehicle) this.vehicle.root.visible = true;
      }
      this.remote.remove(id), this.aviation.remote.remove(id);
      if (name) this.iface.toast(`${name} saiu da sala`);
    };
    this.mp.onState = (id, values, flags) => this.remote.pushState(id, values, flags);
    this.mp.onLook = (id, look) => this.remote.setLook(id, look);
    this.mp.onMap = (id, map) => { this.remote.setMap(id, map); this.aviation.remote.forget(id); };
    this.mp.onAir = (id, look) => this.aviation.remote.setLook(id, look);
    this.mp.onAirState = (id, values) => this.aviation.remote.push(id, values);
    // táxi e corridas pagam pela sala, sem pedido REST: a cópia da conta no aparelho é renovada depois deles
    this.mp.onTaxi = m => { this.taxi.handle(m); if (m.t === 'taxi_end') this.offline?.refresh(); };
    this.mp.onRace = m => { this.race.handle(m); if (m.t === 'race_result') this.offline?.refresh(); };
    this.mp.onNitro = m => this.nitro.serverReport(m);   // o servidor desligou, recusou ou contou o nitro
    this.mp.onGym = m => this.gym.receive(m);
    this.mp.onClubInfo = info => this.club.setSharedInfo(info);
    this.mp.onClubSnapshot = agents => this.club.applySharedSnapshot(agents);
    this.mp.onBoatSeats = info => {
      this.boating.setSharedInfo(info);
      this.remote.setBoatSeats(info);
    };
    this.mp.onBoatState = values => this.boating.receiveState(values);
    this.mp.onBoatError = message => {
      this.boating.pendingBoard = false;
      this.hud.message(message || 'Não foi possível entrar no barco.', 2);
    };
    this.mp.onSeat = ({ driver, passenger }) => {
      if (passenger === this.mp.you) {
        const target = this.remote.players.get(driver);
        if (!target?.vehicle) {
          this.mp.leavePassengerSeat();
          return;
        }
        this.player.enterPassenger(target.vehicle, driver, target.proxy.state, this.world.map);
        this.vehicle.root.visible = false;
        this.cameraController.mode = this.defaultCameraMode;
      } else {
        this.remote.setPassenger(passenger, driver, driver === this.mp.you ? this.vehicle : null);
      }
    };
    this.mp.onUnseat = ({ passenger }) => {
      if (passenger === this.mp.you && this.player.inPassengerSeat) {
        this.player.exitPassenger(this.world.map);
        this.vehicle.root.visible = true;
      } else this.remote.clearPassenger(passenger);
    };
    this.mp.onSeatError = message => this.hud.message(message || 'O banco do passageiro não está disponível.', 2);
    this.remote.onSeatLost = (passenger, driver) => {
      if (passenger === this.mp.you && this.player.passengerDriverId === driver) {
        this.player.exitPassenger(this.world.map, false);
        this.vehicle.root.visible = true;
      } else this.remote.clearPassenger(passenger);
    };
    // qualquer mudança de saldo (oficina, loja de desempenho, peixaria, táxi, combustível, drift) chega ao contador do HUD
    this.session.onChange(p => { if (p) this.hud.setCoins(p.coins), this.offline?.profileChanged(p); });
    this.connection = new ConnectionBanner({
      retry: () => this.reconnector.retryNow(),
      leave: state => {
        if (state?.action === LOGIN_AGAIN) return this.logout();
        if (!this.#canPlayOffline) return this.exitToMenu();
        this.#endMatch();                         // guarda onde parou e o que falta enviar
        this.offline.save();
        appBridge.goOffline();
      },
      leaveText: () => (this.#canPlayOffline ? 'Jogar sem internet' : 'Sair para o menu'),
    });
    this.reconnector = new Reconnector({
      onState: state => { this.connection.show(state, !!this.matchRoom); appBridge.lossNotice(!!state); },
      onDone: () => this.connection.success(),
    });
    this.mp.onDisconnect = (message, kicked) => {
      if (kicked && this.mp.sessionClosed) this.sessionEnded(message);   // a sessão foi encerrada em outro aparelho
      else if (kicked) {                          // a conta entrou em outra janela: aqui não adianta insistir
        this.iface.toast(message);
        if (this.started) this.exitToMenu();
      } else if (this.started) this.#connectionLost();   // (ainda carregando o mapa: playRoom confere no fim)
    };
    this.api.onNetworkError = () => this.#networkTrouble();
    this.api.onSessionEnded = err => this.#sessionRefused(err);
    addEventListener('offline', () => this.#networkTrouble());
    addEventListener('online', () => this.reconnector.retryNow());
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.reconnector.retryNow(); });

    const message = (text, seconds) => this.hud.message(text, seconds);
    this.player.onMessage = message;
    this.hud.onAction = id => this.runAction(id);

    this.menu = new Menu(this, {
      start: () => this.start(),
      resume: () => this.resume(),
      restart: () => this.restart(),
      pause: () => this.pause(),
      selectMap: id => this.selectMap(id),
      selectVehicle: id => this.selectVehicle(id),
      setGearbox: manual => { this.settings.manualGearbox = manual; if (this.controller) this.controller.manual = manual; this.menu.refresh(); this.saveSettings(); },
      setDriveMode: drift => this.setDriveMode(drift, false),
      setNight: night => { this.setNight(night); this.menu.refresh(); this.saveSettings(); },
      setColor: index => { this.setColor(index); this.menu.refresh(); this.saveSettings(); },
      setVolume: v => { this.settings.volume = v; this.audio.setVolume(v); this.saveSettings(); },
      setMusicVolume: v => { this.settings.musicVolume = v; this.music.setVolume(v); this.saveSettings(); },
      setRadioStation: id => { this.music.setStation(id); this.#saveRadio(); },
      setRadioSong: id => { this.music.setSong(id); this.#saveRadio(); },
      nextSong: () => this.nextSong(),
      setGraphicsQuality: quality => this.setGraphicsPreset(quality),
      setShadowQuality: quality => this.updateGraphics({ shadowQuality: quality }),
      setResolutionScale: scale => this.updateGraphics({ resolutionScale: scale }),
      setLowering: fraction => { this.setLowering(fraction); this.saveSettings(); },
      setDiagnostics: visible => { this.settings.diagnostics = visible; this.diagnostics.setVisible(visible); this.menu.refresh(); this.saveSettings(); },
      setRenderDistance: distance => this.updateGraphics({ renderDistance: distance }),
      setFirstPerson: first => this.setFirstPerson(first),
      setSpeedEffects: level => this.updateGraphics({ speedEffects: level }),
    });
    this.iface = new Interface(this);
    this.social = new SocialSystem(this);        // amigos, presença, convites e disputas combinadas
    this.gamepadController = new GamepadController(this, this.input, () => this.#availableActions());
    this.gamepadNavigator = this.gamepadController.navigator;
    this.wheelController = new WheelController(this, this.input, this.gamepadController, () => this.#availableActions());
    this.input.onGamepadChange = pad => this.gamepadController.onConnection(pad);
    this.input.wheel.onChange = pad => {
      const status = $('controller-status');
      if (pad) {
        status.hidden = false;
        status.textContent = 'Volante conectado: ' + deviceName(pad);
        const prof = this.input.wheel.profile;
        if (!(prof && (prof.steer || prof.throttle || prof.brake))) this.hud.message('Volante sem calibração neste site: Menu → Controles → Calibrar (ou importe o perfil)', 6);
      }
      else status.hidden = true;
    };
    this.input.onSourceChange = () => {
      this.updateHelp();
      this.gamepadController.onSourceChange();
      this.hud.showHelp();
    };
    this.gpsMap = new GpsMap(this);
    this.vehicleCustomization = new VehicleCustomization({
      canvas: this.renderer.canvas,
      getCamera: () => this.cameraController.camera,
      getVehicle: () => this.vehicle,
      getPlayerBody: () => this.player.body,
      onInteract: action => {
        this.toggleOpening(action);
      },
      onOpenChange: open => {
        this.input.releaseAll();
        this.player.firstPerson.setEnabled(!open && this.playing && !this.player.inVehicle && !this.paused && !this.gpsMap.open);
      },
    });
    this.#bindInput();
    this.touch = new TouchControls(this);
    // 1ª pessoa no toque: arrastar o dedo para a direita olha para a direita (e para cima, olha para
    // cima), no mesmo sentido da câmera de fora. A pé o arrasto gira a mira, como o mouse preso no
    // computador; no banco do carro, a olhada em volta (que volta sozinha para a frente). O mouse
    // continua como era.
    this.cameraController.onDrag = (dx, dy, e) => {
      const cam = this.cameraController, fp = this.player.firstPerson;
      // Android, a pé em 3ª pessoa: o dedo gira a mira, e o jogador anda para onde a câmera olha
      const walking = appBridge.android && fp.enabled && !this.workshop.active;
      if (!walking && (e.pointerType === 'mouse' || cam.mode !== CameraMode.COCKPIT || this.workshop.active)) return false;
      if (fp.enabled) {
        fp.yaw -= dx * TOUCH_LOOK;
        fp.pitch = Math.max(-1.55, Math.min(1.55, fp.pitch - dy * TOUCH_LOOK));
        return true;
      }
      if ((!this.player.inVehicle || this.boating.active) && !this.aviation.active) return false;
      cam.lookYaw -= dx * 0.006;
      cam.lookPitch = Math.max(-0.35, Math.min(0.9, cam.lookPitch - dy * 0.004));
      return true;
    };
    // app Android: indo para segundo plano (ligação, tela desligada) o jogo pausa e o som para
    if (appBridge.inApp) document.addEventListener('visibilitychange', () => { if (document.hidden && this.playing) this.pause(); });

    $('bmodo').addEventListener('pointerdown', e => { e.preventDefault(); this.setDriveMode(!this.settings.driftMode, true); });
    $('editMode').addEventListener('pointerdown', e => {
      e.preventDefault();
      e.stopPropagation();
      if (!this.player.inVehicle) this.setEditMode(!this.editMode);
    });
    addEventListener('resize', () => this.resize());
    this.resize();
  }

  // ------------------------------------------------------------------ acesso rápido
  get vehicle() { return this.vehicles.vehicle; }
  get controller() { return this.vehicles.controller; }
  get vehicleReady() { return !!this.vehicles.vehicle; }
  get vehicleColors() { const cfg = vehicleConfig(this.vehicleId); return [...cfg.colors, ...FINISHES.map(f => f.hex)]; }
  /**
   * Chave do carro em uso nos pedidos ao servidor e no perfil (oficina, combustível, nitro): online, o id dele
   * na conta (o jogador pode ter dois carros do mesmo modelo); offline, o modelo.
   */
  get carKey() { return (this.session?.loggedIn && this.session.profile.selectedCar) || this.vehicleId; }
  get playing() { return this.started && this.vehicleReady && !this.paused && !this.covered; }

  /** Tela da peixaria, da garagem ou da concessionária aberta (o jogo fica parado atrás dela). */
  get panelOpen() { return !!(this.gym?.open || this.aviation?.open || this.social?.ui.modal || this.fishShop?.open || this.garages?.open || this.dealer?.open || this.motoShop?.open || this.guru?.open || this.trail?.open || this.race?.panel.open || this.freight?.panel.open || this.delivery?.panel.open); }

  /** A bordo de um barco ou avião: nem no carro nem a pé. */
  get aboard() { return !!(this.boating?.active || this.aviation?.active); }

  /** Posição seguida pela câmera, minimapa, GPS e sombras (o carro ou o jogador a pé). */
  get focus() {
    if (this.aviation?.active) return this.aviation.state;
    if (this.boating?.active) return this.boating.state;
    if (this.gym?.active) return this.gym.exteriorFocus;
    if (this.club?.active) return this.club.exteriorFocus;   // dentro da boate: minimapa, GPS e sombras ficam na porta
    if (this.residence?.active) return this.residence.exteriorFocus;   // dentro do prédio: na garagem
    if (this.garages?.active) return this.garages.exteriorFocus;       // dentro do galpão: na porta dele
    return this.player.focus(this.controller ? this.controller.state : ORIGIN);
  }

  // ------------------------------------------------------------------ inicialização
  async load() {
    this.hud.setDriveModeButton(this.settings.driftMode);
    this.setNight(this.settings.night);
    this.iface.loading('Carregando\u2026');
    characterLibrary.load();                 // em paralelo com o mapa e o carro
    try {
      await this.selectMap(this.settings.mapId, { initial: true });
    } catch (err) {
      console.error(err);
      if (this.settings.mapId !== GAME.defaultMap) {
        this.settings.mapId = GAME.defaultMap;
        await this.selectMap(GAME.defaultMap, { initial: true });
      }
    }
    this.menu.refresh();
    this.loop.start();
    try {
      await this.vehicles.spawn(this.vehicleId);
    } catch (err) {
      this.iface.loading('Erro ao carregar o modelo 3D.');
      console.error(err);
      return;
    }
    this.#setupVehicle(null);
    this.showroom.show(this.vehicle);
    this.iface.loading(false);
    if (this.benchmark) {   // benchmark: direto para o jogo, sem conta
      this.session.offline = true;
      await this.benchmark.start(this);
      return;
    }
    await this.#boot();
  }

  /** Já está logado (cookie válido)? Senão, tela de login; sem servidor, oferece jogar offline. */
  async #boot() {
    if (!this.api.available) return this.enterOffline();   // aberto por file:// ou cópia do app
    this.loadAuthOptions();
    try {
      await this.#afterLogin(await this.api.me());
    } catch (err) {
      if (err.status === 401) this.iface.showAuth('', false, err.code === 'session_expired' ? 'Sua sessão venceu. Entre de novo.' : '');
      else this.iface.showAuth('Servidor indisponível. Você pode jogar offline, sem salvar progresso.', true);
    }
  }

  /** Com ou sem e-mail: o que o servidor permite no cadastro e na recuperação de senha. */
  async loadAuthOptions() {
    try { this.iface.setMail((await this.api.authOptions()).email); } catch { /* sem resposta: segue como estava */ }
  }

  /** Entrar com e-mail ou nome de usuário (chamado pela tela de login). */
  async authenticate(login, password) {
    await this.#afterLogin(await this.api.login(login, password));
  }

  /** A sessão acabou no servidor (vencida, encerrada em outro aparelho ou senha trocada): volta para a entrada dizendo por quê. */
  sessionEnded(message = 'Sua sessão terminou. Entre de novo.') {
    if (!this.session.loggedIn) return;
    this.#leaveAccount();
    this.iface.showAuth('', false, message);
  }

  /** Um pedido foi recusado por falta de sessão. Na partida, quem avisa é o aviso de conexão, com "Entrar de novo". */
  #sessionRefused(err) {
    if (!this.session.loggedIn) return;
    if (!this.started) this.sessionEnded(err.code === 'session_expired' ? 'Sua sessão venceu. Entre de novo.' : undefined);
    else if (!this.reconnector.active) this.reconnector.start(() => this.#probe());
  }

  /** Sai da partida e esquece os dados da conta neste navegador. */
  #leaveAccount() {
    if (this.started) this.exitToMenu();
    this.social.stop();
    this.mp.disconnect();
    this.freight.reset();
    this.delivery.reset();
    this.session.profile = null;
    this.trailer.load(null);
    this.iface.account.clear();
  }

  // ------------------------------------------------------------------ conta sem internet (app Android)
  /** Jogando na conta guardada no aparelho: sem salas, amigos nem lojas; o que se ganha vai para a fila. */
  get offlineAccount() { return !!this.api.local; }

  #setupOffline() {
    this.offline = null;
    if (!OfflineStore.usable) return;
    const remote = async (path, body) => {
      if (!appBridge.offlineBundle) return this.api.background(path, body);
      const { status, text } = await appBridge.post(path, body);   // cópia do app: outro site, quem fala com o servidor é o app
      let data = null;
      try { data = JSON.parse(text); } catch { /* resposta que não é do jogo (servidor subindo) */ }
      if (status !== 200 || !data) throw new ApiError(status, data?.error || 'offline', data?.message || 'Servidor indisponível.');
      return data;
    };
    this.offline = new OfflineAccount({
      store: new OfflineStore(window.BRDriftApp), remote, local: false,
      tell: (text, kind) => this.iface.toast(text, kind),
      onState: () => this.iface?.renderPending(),
      onSynced: profile => {
        if (!this.session.loggedIn || this.session.profile.playerId !== profile.playerId) return;
        if (this.started) this.session.setCoins(profile.coins);
        else this.session.set(profile);
      },
    });
    this.offlineTaxi = new OfflineTaxi({
      where: () => {
        const ctrl = this.controller;
        if (!ctrl || this.traveling || !this.world.mapId) return null;
        return { map: this.world.mapId, x: ctrl.state.x, z: ctrl.state.z, speed: ctrl.speedMs, onFoot: !this.player.inVehicle };
      },
      send: m => this.taxi.handle(m),
      done: ride => this.offline.server.taxiDone(ride),
      cfg: () => this.offline.server.copy.rules.taxi, xp: () => this.offline.server.copy.taxi.xp,
      name: () => this.session.profile?.username || 'Você',
    });
    this.api.onRequest = (method, path) => this.offline.requested(method, path);
    this.offline.watch(() => appBridge.networkUp);
  }

  /** App online com a conta guardada: quando a conexão cai, dá para continuar nela pela cópia do app. */
  get #canPlayOffline() { return appBridge.canGoOffline && !!this.offline?.saved; }

  /** Entra na conta guardada no aparelho. false: ninguém entrou nela ainda. */
  async #enterSavedAccount() {
    const profile = this.offline?.restore();
    if (!profile) return false;
    this.offline.local = true;
    this.api.local = this.offline.server;
    await this.#afterLogin(profile);
    return true;
  }

  /** Cidade em que o jogador continua sem internet: onde ele parou ou, na primeira vez, Salto. */
  get offlineCity() {
    const map = this.session.profile?.position?.map;
    return TUNNEL_MAPS.includes(map) ? map : 'salto';
  }

  /** "Jogar na cidade" sem internet: o jogo aberto da sala global, só com o jogador, valendo moedas. */
  async playCity() {
    const map = this.offlineCity, at = this.session.profile?.position;
    await this.#startMatch(map, null, 'offline');
    if (at?.map === map) this.#restorePosition(at);
    this.offlineTaxi.start();
    this.taxi.start();
  }

  async #afterLogin(profile) {
    const local = this.offlineAccount;
    this.session.offline = false;
    this.iface.setOffline(false);
    this.iface.setNoInternet(local);
    if (!this.session.catalog || local) this.session.catalog = await this.api.catalog();
    if (!local) profile = await this.offline?.signedIn(profile, this.session.catalog) || profile;   // o que foi jogado sem internet entra antes
    this.session.set(profile);
    this.trailer.load(profile.trailer);
    this.freight.restore();                      // contrato de frete que ficou em andamento
    this.delivery.restore();                     // carreira de entregador e o pedido que ficou em andamento
    this.player.setIdentity(profile.username);   // aparência do personagem: a mesma que os outros calculam pelo nome
    this.setEditMode(false, true);   // online, a pintura é feita (e paga) na oficina
    if (!local) this.social.start();
    if (profile.needsStarter) return this.iface.show('starter');
    await this.#useProfileCar();
    this.iface.show('hub');
  }

  async chooseStarter(carId) {
    this.session.set(await this.api.chooseStarter(carId));
    await this.#useProfileCar();
    this.iface.show('hub');
    this.iface.toast(`Bem-vindo! O ${VEHICLES[carId].name} agora é seu.`, 'ok');
  }

  async #useProfileCar() {
    const car = this.session.selected;
    if (car && car.carId !== this.vehicleId) await this.selectVehicle(car.carId);
    else this.applyProfileLook();
  }

  /** Desfaz uma prévia de skin: a aparência que o carro tem de verdade. */
  restoreLook() {
    if (this.session.loggedIn) this.applyProfileLook();
    else this.vehicle?.setSkin(this.trail.worn), this.trail.worn || this.setColor(this.settings.colorIndex);
  }

  /** Pintura e altura compradas (online) aplicadas ao seu carro. */
  applyProfileLook() {
    if (this.session.loggedIn && this.vehicle) this.vehicle.applyLook(this.session.look(this.carKey));
    else if (this.vehicle) {
      const neon = this.settings.neon[this.vehicleId];
      this.vehicle.setNeon(neon?.enabled || false, neon?.color || DEFAULT_NEON_COLOR);
      if (this.trail.worn) this.vehicle.setSkin(this.trail.worn);
      this.vehicle.setFairyLights(this.settings.fairyLights[this.vehicleId]);
    }
    this.applyTuning();
  }

  /**
   * Desempenho do que está instalado no carro em uso (conta online ou navegador): motor trocado, turbo, nitro,
   * peças de motor e de chassi, e o rebaixamento (muda o centro de gravidade).
   */
  tuningSetup(key = this.carKey) {
    if (this.session?.loggedIn) return this.session.look(key) || {};
    const t = this.settings.tuning[key] || {};
    return { ...t, lowering: this.settings.lowering?.[key] ?? 0 };
  }

  applyTuning() {
    const ctrl = this.controller;
    if (!ctrl || !this.vehicleId || !this.nitro) return;
    const setup = this.tuningSetup();
    ctrl.tuning = tuningFor(this.vehicles.config, setup);
    this.trailer?.refreshPhysics();                  // caminhão engatado: a física do conjunto com o chassi novo
    this.fuel?.retune?.(this.vehicles.config, setup); // consumo do motor instalado
    this.vehicle?.setThrusters(setup.thrusters);     // turbinas dos ultra propulsores (caminhão)
    this.vehicle?.setEngine(setup);                  // o motor que aparece com o capô aberto
    if (this.nitro.carId !== this.carKey) this.nitro.useCar(this.carKey, this.vehicles.config);
    else if (!this.nitro.active) this.nitro.reload();
  }

  /**
   * Pega um carro guardado na garagem onde o jogador está (o servidor guarda o carro em uso nela, se couber).
   * O modelo novo é carregado no lugar do anterior; com dois carros do mesmo modelo, só a aparência muda.
   */
  async takeCar(carKey, garage) {
    this.session.set(await this.api.selectCar(carKey, garage));
    const car = this.session.selected;
    if (!car) return;
    if (car.carId !== this.vehicleId || !this.vehicle) await this.selectVehicle(car.carId);
    else if (this.started) this.fuel.useCar(this.carKey, this.vehicles.config);
    this.onLookChanged();
  }

  /** Depois da oficina ou de trocar de carro: atualiza o carro e avisa a sala. */
  onLookChanged() {
    this.applyProfileLook();
    this.mp.announceLook();
  }

  /** Sem servidor: a conta guardada no app ou, se ninguém entrou neste aparelho, o jogo livre sem salvar. */
  async enterOffline() {
    if (await this.#enterSavedAccount()) return;
    this.session.offline = true;
    this.nitro.stop();
    if (isMotorcycle(this.vehicleId)) this.selectVehicle(this.settings.vehicleId);   // as motos são da conta
    queueMicrotask(() => this.applyTuning());   // offline: turbo e nitro do navegador
    this.player.setIdentity(null);
    this.iface.setOffline(true);
    $('chip-name').textContent = 'Modo offline';
    $('chip-avatar').textContent = '?';
    $('logout').hidden = !this.api.available;   // sem servidor (file:// ou cópia do app) não há conta para sair
    this.delivery.restore();                    // offline: carreira de entregador salva no navegador
    this.iface.show('hub');
  }

  async logout() {
    const loggedIn = this.session.loggedIn;
    this.#leaveAccount();
    this.offline?.signedOut();
    let notice = '';
    try { await this.api.logout(); } catch (err) {
      // o cookie é HttpOnly: sem o servidor não há como apagá-lo, e o jogador precisa saber
      if (loggedIn && err.status !== 401) notice = 'Sem resposta do servidor: a sessão continua aberta neste aparelho. Com internet, entre e saia de novo.';
    }
    this.iface.showAuth('', false, notice);
  }

  // ------------------------------------------------------------------ partidas
  /** Treino sozinho (online também vale moedas). */
  async playSolo(mapId, at = null) {
    await this.#startMatch(mapId, null, 'solo');
    if (at?.map === mapId) this.#restorePosition(at);
  }

  /**
   * Sala global, privada ou de convidados: conecta, entra e monta o mapa da sala.
   * near: { map, x, z, h } chega ao lado do amigo que convidou; at: volta para esta posição; party: disputa entre amigos
   * (larga na pista, sem gastar combustível e sem mexer na posição salva da conta).
   */
  async playRoom(roomId, password, { near = null, at = null, party = false } = {}) {
    if (!this.session.loggedIn) throw new Error('Entre na sua conta para jogar online.');
    this.iface.loading('Conectando\u2026');
    let welcome;
    try {
      welcome = await this.mp.join(roomId, password);
    } catch (err) {
      this.iface.loading(false);
      throw err;
    }
    this.remote.clear();
    // volta para onde parou da última vez (mesmo mapa da sala, ou o outro lado do túnel)
    if (this.started && this.matchRoom) this.#savePosition();
    const saved = party ? null : near ? { map: near.map } : at || this.session.profile?.position, map = this.#resumeMap(welcome.room.map, saved);
    this.remote.setLocalMap(map);
    try {
      await this.#startMatch(map, welcome.room, party ? 'party' : 'room');
      this.club.setSharedInfo(welcome.club);
    } catch (err) {
      this.mp.leave();
      this.club.setSharedInfo(null);
      throw err;
    }
    this.roomKey = { id: roomId, password };      // para voltar sozinho se a conexão cair
    if (near) this.#joinBeside(near.map === map ? near : null);
    else if (saved?.map === map) this.#restorePosition(saved);
    if (!this.mp.inRoom) return void this.#connectionLost();   // caiu enquanto o mapa carregava
    this.#syncRoom(welcome, map);
  }

  /** Convite aceito: o carro chega uns metros atrás do amigo, na rua mais perto. */
  #joinBeside(p) {
    const s = this.controller.state;
    if (p && Number.isFinite(p.x) && !this.world.map.isOutside?.(p.x, p.z, false)) {
      s.x = p.x - Math.sin(p.h) * 9, s.z = p.z - Math.cos(p.h) * 9, s.h = p.h;
      s.groundY = undefined;
      this.world.map.spawn(s, true);
      this.controller.resetMotion();
      this.boundary.reset();
    }
    this.enterVehicle();
  }

  /** Carro numa vaga de largada ({ x, z, y, h }), com o motor ligado e o jogador ao volante. */
  placeCar(slot, floors = false) {
    const s = this.controller.state;
    if (!this.player.inVehicle) this.enterVehicle();
    s.x = slot.x, s.z = slot.z, s.h = slot.h;
    s.groundY = floors ? slot.y : undefined;     // prédio: na vaga do andar certo
    this.controller.resetMotion();
    if (!this.controller.engineOn) this.controller.engineOn = true;
    this.cameraController.heading = slot.h;
    this.boundary.reset();
    if (this.trailer.coupled) this.trailer.recouple(false);
  }

  /** Onde estou agora, para poder voltar depois de uma disputa. */
  whereAmI() {
    if (!this.started || !this.controller) return { kind: 'menu' };
    const position = this.#position();
    if (this.matchRoom && this.roomKey) return { kind: 'room', ...this.roomKey, name: this.matchRoom.name, position };
    return { kind: 'solo', map: this.world.mapId, position };
  }

  /** Acabou de entrar (ou voltar) na sala com o mapa já montado: diz onde está e recebe barco, jogadores e táxi. */
  #syncRoom(welcome, map) {
    if (map !== welcome.room.map) this.mp.announceMap(map);
    this.remote.setBoat(this.boating.boat);
    this.boating.setSharedInfo(welcome.boat);
    this.remote.setBoatSeats(welcome.boat);
    for (const p of welcome.players) this.remote.add(p);
    this.aviation.onRoom(welcome.players);
    this.taxi.start();                          // botões do Modo Táxi (o servidor manda o estado compartilhado)
  }

  // ------------------------------------------------------------------ conexão perdida
  /** A sala caiu: a partida continua no mesmo lugar, só com o jogador, enquanto o jogo tenta voltar. */
  #connectionLost() {
    if (!this.matchRoom || this.reconnector.state?.status === 'failed') return;
    const ended = this.taxi.busy ? 'A corrida de táxi foi cancelada: a conexão caiu' : null;
    this.nitro.stop();
    this.taxi.stop(true);
    const racing = this.race.onConnectionLost();  // a minha corrida continua; as outras somem com a sala
    if (this.player.inPassengerSeat) this.player.exitPassenger(this.world.map, false);
    if (this.vehicle) this.vehicle.root.visible = true;
    this.boating.setSharedInfo(null);
    this.remote.clear();
    this.aviation.remote.clear();
    if (ended || racing) this.iface.toast(ended || 'A conexão caiu: continue correndo, a sua vaga está guardada');
    this.reconnector.stop();                      // (podia estar só conferindo a internet)
    this.reconnector.start(current => this.#rejoin(current));
  }

  /** Um pedido falhou ou o navegador ficou sem rede: numa sala, confere o WebSocket; no treino, espera a internet voltar. */
  #networkTrouble() {
    if (!this.started || !this.session.loggedIn || this.offlineAccount || this.reconnector.active) return;
    if (this.matchRoom) this.mp.check();
    else this.reconnector.start(() => this.#probe());
  }

  /** O servidor responde e a sessão vale? */
  async #probe() {
    try {
      const profile = await this.api.me(8000);
      this.session.setCoins(profile.coins);
    } catch (err) {
      if (err.status === 401) throw Object.assign(new Error('Sua sessão expirou. Entre na sua conta de novo.'), { fatal: true, action: LOGIN_AGAIN });
      throw err;
    }
  }

  /** Uma tentativa de voltar para a mesma sala, sem remontar o mapa nem mexer no carro. */
  async #rejoin(current) {
    await this.#probe();
    if (!current()) return;
    let welcome;
    try {
      welcome = await this.mp.join(this.roomKey.id, this.roomKey.password);
    } catch (err) {
      if (err.code === 'room_not_found' || err.code === 'wrong_password')
        throw Object.assign(new Error('A sala foi encerrada enquanto você estava sem conexão.'), { fatal: true });
      if (err.code === 'room_full') err.reason = 'A sala está cheia: esperando uma vaga…';
      throw err;
    }
    if (!current()) return void this.mp.leave();  // saiu da partida nesse meio-tempo
    const map = this.world.mapId;
    this.matchRoom = welcome.room;
    this.remote.clear();
    this.club.setSharedInfo(welcome.club);
    this.#syncRoom(welcome, map);
    if (this.club.active) this.mp.announceMap('club');
    if (this.gym.active) this.gym.link();
    this.remote.setLocalMap(this.club.active ? 'club' : this.gym.active ? this.gym.mapName : map);
    this.#savePosition();
    this.fuel.flush();
  }

  /** Mapa para voltar numa sala: o salvo, se for o da sala ou estiver ligado a ele pelo túnel. */
  #resumeMap(roomMap, saved) {
    if (!saved || saved.map === roomMap) return roomMap;
    return TUNNEL_MAPS.includes(saved.map) && TUNNEL_MAPS.includes(roomMap) ? saved.map : roomMap;
  }

  /** A posição fica guardada na conta: nas salas (menos nas disputas) e na cidade sem internet. */
  get keepsPosition() { return (!!this.matchRoom && this.mode !== 'party') || this.mode === 'offline'; }

  /** Posição online agora: mapa, carro e, se estiver a pé, onde está (no barco: onde desceu do pier). */
  #onlinePosition() {
    if (!this.keepsPosition || !this.session.loggedIn || !this.started || !this.controller || !this.world.mapId) return null;
    return this.#position();
  }

  #position() {
    const s = this.controller.state, onFoot = !this.player.inVehicle;
    const b = this.aviation.active ? this.aviation.groundSpot      // voando: o pátio do aeroporto
      : this.club.active ? this.club.exteriorFocus   // na boate: a calçada da porta
      : this.gym.active ? this.gym.exteriorFocus
      : this.residence.active ? this.residence.exteriorFocus : this.garages.active ? this.garages.exteriorFocus : this.player.body;   // no prédio: a garagem
    return { map: this.world.mapId, carX: s.x, carZ: s.z, carH: s.h, onFoot, x: onFoot ? b.x : s.x, z: onFoot ? b.z : s.z, h: onFoot ? b.h : s.h };
  }

  /** Grava a posição online na conta (ao sair da sala, ao fechar a aba e a cada 15 s). */
  #savePosition(keepalive = false) {
    const pos = this.#onlinePosition();
    if (!pos) return;
    this.session.profile.position = { ...pos, savedAt: new Date().toISOString() };
    this.offline?.profileChanged(this.session.profile);
    this.api.savePosition(pos, keepalive).catch(() => {});
  }

  /** Põe o carro (e o jogador a pé, se ele estava a pé) onde estavam quando saiu da sala. */
  #restorePosition(p) {
    const map = this.world.map, s = this.controller.state;
    if (map.isOutside?.(p.carX, p.carZ, false)) return;   // fora da área jogável (mapa mudou?): largada normal
    s.x = p.carX, s.z = p.carZ, s.h = p.carH;
    s.groundY = undefined;
    this.controller.resetMotion();
    if (p.onFoot && !map.isOutside?.(p.x, p.z, true)) {
      const b = this.player.body;
      b.x = p.x, b.z = p.z, b.h = p.h, b.vx = b.vz = b.vy = 0;
      b.y = map.surfaceHeight?.(p.x, p.z) ?? 0;
      this.player.character.standIn(this.scene, b.x, b.z, b.h, b.y);
      this.player.firstPerson.reset(b.h);
      this.cameraController.heading = b.h;
    } else {
      this.enterVehicle();
    }
    if (p.onFoot) this.garages.restoreStored();   // o carro ficou guardado num galpão: continua sem carro
    this.boundary.reset();
    if (this.trailer.coupled) this.trailer.recouple(false);   // o cavalo voltou para onde parou: a carreta engatada vai atrás
    this.positionTimer = SAVE_POSITION_EVERY;
    this.hud.message('Você voltou de onde parou', 3);
  }

  async #startMatch(mapId, room, mode) {
    if (this.started) this.#endMatch(!!room);
    this.iface.loading('Montando o mapa\u2026');
    try {
      await this.mapJob?.catch(() => {});         // o mapa da abertura ainda pode estar sendo montado
      await this.selectMap(mapId);
      await this.prewarming;                      // a partida só começa com os shaders prontos
    } finally {
      this.iface.loading(false);
    }
    this.matchRoom = room;
    this.mode = mode;
    this.#useDayCycle(!!room);
    this.showroom.release(this.scene);
    this.#spawnVehicle(false, true);
    this.start();
    this.freight.restore();                     // retoma o frete em andamento (servidor)
    this.aviation.onMatchStart();               // aviões e hangares da conta; um que tenha ficado fora volta para o hangar
    this.delivery.onMatchStart();               // movimento dos restaurantes e o GPS do pedido em andamento
    this.fuel.useCar(this.carKey, this.vehicles.config);
    this.fuel.setEnabled(this.#fuelOn(this.world.map));
    this.world.map.stations?.setPrice(this.fuel.price);
  }

  /** Texto da partida atual (pausa e menu). */
  matchDescription() {
    const map = MAP_NAMES[this.world.mapId] || '';
    if (this.mode === 'offline') return `Sem internet · ${map}`;
    if (!this.matchRoom) return `Treino solo · ${map}`;
    const room = this.matchRoom.isPrivate ? `Sala "${this.matchRoom.name}"` : 'Sala global';
    const here = this.remote.countHere + 1, all = this.remote.count + 1;
    return `${room} · ${map} · ${here} jogador(es)` + (all > here ? ` aqui, ${all} na sala` : '');
  }

  /** joined: a sala nova já me recebeu (e me tirou da antiga): sair agora seria sair dela. */
  #endMatch(joined = false) {
    this.reconnector.stop();
    this.roomKey = null;
    this.freight.reset();                         // o contrato fica guardado no servidor (volta ao entrar de novo)
    this.delivery.endMatch();                     // o pedido continua (servidor ou navegador); só some da tela
    this.#savePosition();                       // na conta: guarda onde parou
    if (this.player.inPassengerSeat) this.player.exitPassenger(this.world.map, false);
    if (this.vehicle) this.vehicle.root.visible = true;
    this.gym.reset();
    this.club.reset();                          // estava na boate: volta para a rua antes de tudo
    this.residence.reset();                     // estava no prédio: volta para a garagem
    this.workshop.reset();                      // estava na oficina: o carro volta para o pátio
    if (!joined) this.mp.leave();
    this.club.setSharedInfo(null);
    this.remote.clear();
    const online = !!this.matchRoom;
    this.matchRoom = null;
    if (online) this.#useDayCycle(false);
    this.offlineTaxi?.stop();
    this.taxi.stop();
    this.race.reset();
    this.race.events.clear();
    this.race.rivals.remove();
    this.refuel.reset();
    this.fishing.reset();
    this.fishShop.reset();
    this.garages.reset();
    this.dealer.reset();
    this.motoShop.reset();
    this.guru.reset();
    this.trail.stop();
    this.aviation.reset();
    this.boating.reset();
    this.fuel.setEnabled(false);
    this.mode = null;
    this.started = false;
    this.paused = false;
    this.drift.reset();
    this.hud.hide();
    this.music.stop();
    this.setInterfaceHidden(false);             // a próxima partida começa com a interface à vista
    if (this.gpsMap.open) this.gpsMap.hide();
    this.input.releaseAll();
    this.audio.suspend();
    this.vehicleCustomization.close();
    if (this.player.firstPerson.pointerLocked) this.player.firstPerson.exitPointerLock();
    if (!this.player.inVehicle) this.player.enter(this.vehicle, this.controller, false);
    this.controller.stopEngine();
    this.controller.resetMotion();
    this.vehicle.openings.reset();
    this.controller.externalPower = true;       // de volta ao estúdio do menu: luzes e neon de vitrine
    this.vehicle.applyElectrics(this.controller);
  }

  /**
   * Carro entrou no túnel: viaja para o outro mapa (nas salas online também: a sala continua a mesma e
   * você passa a ver quem está do outro lado). O táxi com passageiro precisa terminar a corrida antes.
   */
  #enterTunnel(tunnel) {
    // sem internet o mapa do outro lado não carregaria
    if (this.trail.running) this.trail.stop();
    const reason = this.reconnector.active ? 'Sem conexão: o túnel abre quando a internet voltar'
      : this.taxi.busy ? 'Termine a corrida antes de pegar o túnel'
        : this.social.match.onTrack ? 'Durante a disputa ninguém sai da pista' : null;
    if (!reason) return void this.travelTo(tunnel.to, tunnel);
    const s = this.controller.state, p = tunnel.world(0, 8);   // volta para a boca do túnel
    s.x = p.x, s.z = p.z;
    s.vx *= -0.2, s.vz *= -0.2;
    this.hud.message(reason, 3);
  }

  /** Preparo e guarda dos mapas (core/streaming/): report() mostra o que está pronto, guardado e quanto custou. */
  get streamer() { return this.world.streamer; }

  /** Nome da cidade ou pista, para os avisos. */
  mapName(id) { return MAP_NAMES[id] || id; }

  /** Tela escura que clareia: some com um salto de posição (resgate). */
  flashScreen() {
    $('fade').animate([{ opacity: 1 }, { opacity: 0 }], { duration: 900, easing: 'ease-out' });
  }

  /** O jogador foi levado para longe com a cidade ainda indo para a GPU: tudo parado e a tela preta até o novo lugar estar pronto. */
  async #settleHere({ x, z, h }) {
    const el = $('fade');
    this.covered = true;
    fade(el, 1, 1, 1);
    try {
      await this.world.streamer.settle({ x, z, h });
    } catch { /* outra viagem ou o fim da partida passou na frente */ } finally {
      if (!this.traveling) this.covered = false;
      fade(el, 1, 0, QUICK_FADE_MS * 2);
    }
  }

  /** Distância de visão de agora (voando alto se vê mais longe que a das opções, com o detalhe reduzido). */
  setViewDistance(distance) {
    this.environment.setRenderDistance(distance);
    this.cameraController.setRenderDistance(distance);
    this.applyWorldDetail();
  }

  /** O carro (com a carreta, se engatada) numa vaga, desligado e sem ninguém. */
  parkCarAt(spot) {
    const ctrl = this.controller, s = ctrl.state;
    s.x = spot.x, s.z = spot.z, s.h = spot.h, s.groundY = undefined;
    ctrl.resetMotion(), ctrl.stopEngine();
    if (this.trailer.coupled) this.trailer.recouple(false);
  }

  /**
   * Voo para outra cidade: a mesma viagem do túnel, mas quem põe o avião no ar e tira a tela da frente é a Aviation
   * (endTravel). Retorna false se o mapa não carregou.
   */
  async flyTo(mapId) {
    const t0 = performance.now(), el = $('travel');
    this.traveling = true;
    $('travel-name').textContent = 'Em voo para';
    $('travel-to').textContent = MAP_NAMES[mapId] || mapId;
    el.classList.add('voo');
    el.hidden = false;
    requestAnimationFrame(() => el.classList.add('on'));
    this.paused = true;
    this.world.streamer.begin(mapId, true);
    this.input.releaseAll();
    this.refuel.reset(), this.fishing.reset(), this.fishShop.reset();
    try {
      this.fuel.flush();                         // em segundo plano: a viagem não espera o servidor
      await new Promise(r => setTimeout(r, 380));
      this.covered = true;
      await this.selectMap(mapId);
      this.#afterTravel(mapId);
      await new Promise(r => setTimeout(r, Math.max(0, TRAVEL_MIN_MS - (performance.now() - t0))));   // o nome do destino dá para ler
      return true;
    } catch (err) {
      console.error(err);
      return false;
    }
  }

  endTravel(message) {
    const el = $('travel');
    this.covered = this.paused = false;
    this.loop.resetClock();
    el.classList.remove('on');
    setTimeout(() => { el.hidden = true, el.classList.remove('voo'); }, 380);
    this.traveling = false;
    this.hud.message(message, 4);
  }

  /** Depois de trocar de cidade: combustível, serviços, marcas no chão e o aviso à sala. */
  #afterTravel(mapId) {
    const map = this.world.map;
    this.fuel.setEnabled(this.#fuelOn(map));
    map.stations?.setPrice(this.fuel.price);
    this.taxi.onMapChanged();
    this.trailer.onMapChanged();                 // engatada, a carreta atravessa o túnel atrás do cavalo (e a carga junto); parada, fica
    this.freight.onMapChanged();
    this.delivery.onMapChanged();
    this.skidMarks.clear();
    this.smoke.clear();
    if (this.matchRoom) this.mp.announceMap(mapId), this.remote.setLocalMap(mapId);   // sala: avisa os outros
  }

  /** Viagem pelo túnel: tela de carregamento, monta o outro mapa e o carro sai pelo túnel de lá, andando. */
  async travelTo(mapId, tunnel) {
    if (this.traveling || this.loadingMap) return;
    this.traveling = true;
    const ctrl = this.controller, speed = Math.min(Math.max(ctrl.state.vf, 4), 22), engine = ctrl.engineOn, gear = Math.max(ctrl.gear, 1);
    // o mapa do outro lado já está pronto: só um piscar, com o carro andando; senão, a tela da viagem até ele ficar
    const quick = !!tunnel?.contains && this.world.streamer.isReady(mapId), el = $('travel');
    if (quick) await fade($('fade'), 0, 1, QUICK_FADE_MS);
    else {
      $('travel-name').textContent = tunnel?.name || 'Túnel';
      $('travel-to').textContent = MAP_NAMES[mapId] || mapId;
      el.hidden = false;
      requestAnimationFrame(() => el.classList.add('on'));
      this.input.releaseAll();
    }
    this.paused = true;                         // congela a física enquanto a tela cobre tudo
    this.world.streamer.begin(mapId, !tunnel?.contains);      // guincho, provas e disputas põem o carro longe do túnel
    this.refuel.reset();
    this.fishing.reset();
    this.fishShop.reset();
    this.boating.reset();
    this.fuel.flush();                            // grava em segundo plano: a viagem não espera o servidor
    if (!quick) await new Promise(r => setTimeout(r, 380)), this.covered = true;
    const from = this.world.mapId;                // sai pelo túnel que leva de volta para cá
    try {
      await this.selectMap(mapId);
      const map = this.world.map, arrival = map.tunnelArrival?.(from);
      if (arrival) {
        const s = ctrl.state;
        ctrl.resetMotion();
        ctrl.gear = gear;                          // sai do túnel na mesma marcha, sem estourar o giro
        s.x = arrival.x, s.z = arrival.z, s.h = arrival.h;
        s.vx = Math.sin(s.h) * speed, s.vz = Math.cos(s.h) * speed, s.vf = speed;
        this.cameraController.heading = s.h;
      }
      if (engine && !ctrl.engineOn) ctrl.engineOn = true;
      this.#afterTravel(mapId);
    } catch (err) {
      console.error(err);
      this.iface.toast('Não foi possível atravessar o túnel.');
    } finally {
      this.covered = this.paused = false;
      this.loop.resetClock();
      if (quick) fade($('fade'), 1, 0, QUICK_FADE_MS * 2);
      else el.classList.remove('on'), setTimeout(() => { el.hidden = true; }, 380);
      this.traveling = false;
      // chegou com o tanque na reserva num mapa com posto: o GPS já mostra o mais perto
      const guided = this.fuel.inReserve && !this.fuel.empty && this.refuel.guideToNearest();
      this.hud.message(guided ? 'Combustível na reserva: o GPS mostra o posto mais perto'
        : this.world.map?.welcome || 'Bem-vindo a ' + (MAP_NAMES[this.world.mapId] || ''), guided ? 4 : 3);
    }
  }

  /**
   * Combustível: gasta nas salas online e no táxi, nos mapas com posto e na rodovia (cujo guincho leva ao
   * posto de Salto); o circuito (sem posto) e o treino solo não gastam.
   */
  #fuelOn(map) {
    return this.mode !== 'solo' && this.mode !== 'party' && !!(map?.stations || map?.usesFuel);
  }

  /** Pane seca num mapa sem posto (a rodovia): o guincho atravessa o túnel e deixa o carro no posto mais perto de lá. */
  async towAcross(mapId) {
    await this.travelTo(mapId, { name: 'Guincho' });
    if (this.world.mapId === mapId) this.refuel.tow();
  }

  /** Volta ao menu principal (sai da sala, se estiver em uma). */
  exitToMenu() {
    this.#endMatch();
    this.showroom.show(this.vehicle);
    this.iface.tab = 'play';
    this.iface.show('hub');
  }

  /** Drift terminado: online, o servidor confere e paga em moedas. */
  async #bankDrift(points, duration) {
    this.hud.driftBanked(points);
    if (!this.session.loggedIn || this.mode === 'solo') return;   // treino solo não vale moedas
    try {
      const r = await this.api.bankDrift(points, duration);
      this.session.setCoins(r.coins);
      this.hud.setCoins(r.coins);
      this.iface.toast(`Drift de ${points.toLocaleString('pt-BR')} pts: +${r.coinsEarned} moedas${r.newRecord ? ' · novo recorde!' : ''}`, 'gold');
    } catch (err) {
      const kept = err.status === 0 && this.offline?.bankLost(points, duration);   // a internet caiu: o app guarda e envia depois
      this.iface.toast(kept ? `Sem conexão: drift guardado (+${kept.coinsEarned} moedas quando a internet voltar)` : 'Drift não registrado: ' + err.message, kept ? 'gold' : '');
    }
  }

  /**
   * Bits do estado enviado à sala: freio, ré, faróis, setas, motor, porta aberta e, do personagem,
   * a pé / no ar / escondido e ocupante do barco.
   */
  #stateFlags(ctrl) {
    if (this.boating.role === 'pilot') return STATE_FLAGS.BOAT_PILOT;
    if (this.boating.role === 'passenger') return STATE_FLAGS.BOAT_PASSENGER;
    const s = ctrl.state, onFoot = !this.player.inVehicle;
    return (s.brake ? STATE_FLAGS.BRAKE : 0) | (s.reverse ? STATE_FLAGS.REVERSE : 0) | (ctrl.activeLights << STATE_FLAGS.LIGHTS_SHIFT)
      | (ctrl.indicators & 1 ? STATE_FLAGS.IND_L : 0) | (ctrl.indicators & 2 ? STATE_FLAGS.IND_R : 0) | (ctrl.engineOn ? STATE_FLAGS.ENGINE : 0)
      | (onFoot && !this.boating.active ? STATE_FLAGS.ON_FOOT : 0) | (onFoot && !this.boating.active && !this.player.body.grounded ? STATE_FLAGS.AIR : 0)
      | (this.vehicle?.openings.flags || 0) | (this.aboard || this.garages.active ? STATE_FLAGS.HIDDEN : 0)
      | (this.garages.stored ? STATE_FLAGS.NO_CAR : 0)
      | (this.social.match.watching ? STATE_FLAGS.HIDDEN | STATE_FLAGS.NO_CAR : 0)   // drift individual, esperando a vez: fora da pista
      | (!onFoot && this.nitro.roomFlag ? STATE_FLAGS.NITRO : 0) | (!onFoot && ctrl.throttle > 0.05 ? STATE_FLAGS.THROTTLE : 0)
      | (!onFoot && this.thrusters.armed ? STATE_FLAGS.JET_ON : 0) | (!onFoot && this.thrusters.firing ? STATE_FLAGS.JET : 0)
      | (this.garages.stored ? 0 : smokeBits(this.tireHeat.level));
  }

  /**
   * Valores enviados à sala. Dirigindo (9): [x, z, h, vx, vz, esterço, arfagem, rolagem, vel. longitudinal].
   * A pé (8): o carro estacionado [x, z, h] + o personagem [x, z, y, direção do corpo, velocidade com sinal].
   */
  /** Carreta e carga no fim do estado (ver RigNet): sem carreta, nada é enviado. */
  #netRig(v) {
    const t = this.trailer;
    if (!t.root || !t.cfg || !t.here || this.garages.stored || this.boating.active) return;
    const cargo = this.freight.cargo;
    v.push(encodeRig(t.coupled, cargo?.variant, cargo?.count || 0), t.state.x, t.state.z, t.state.h);
  }

  #netState(ctrl) {
    const s = ctrl.state, v = this.netValues;
    v[0] = s.x; v[1] = s.z; v[2] = s.h;
    if (this.player.inVehicle || this.boating.active) {
      v.length = 10;
      v[3] = s.vx; v[4] = s.vz; v[5] = s.steer; v[6] = s.pitch; v[7] = s.roll; v[8] = s.vf;
      v[9] = s.groundY || 0;                     // altura do piso (andares do estacionamento vertical)
    } else {
      // dentro do prédio os outros veem o jogador na garagem, diante da porta (o interior não existe para eles)
      const b = this.residence.active ? this.residence.exteriorFocus : this.garages.active ? this.garages.exteriorFocus : this.player.body, c = this.player.character;
      v.length = 9;
      v[3] = b.x; v[4] = b.z; v[5] = b.y || 0; v[6] = c.netYaw; v[7] = c.netSpeed;
      v[8] = s.groundY || 0;                     // altura do piso do carro parado
    }
    this.#netRig(v);
    return v;
  }

  /** Liga o carro recém-carregado ao jogo (câmbio, mensagens, cor, marcas de pneu, posição, banco). */
  #setupVehicle(keep) {
    const ctrl = this.controller, cfg = this.vehicles.config;
    ctrl.manual = this.settings.manualGearbox;
    ctrl.onMessage = (text, seconds) => this.hud.message(text, seconds);
    ctrl.onBlink = on => this.audio.playBlink(on);
    ctrl.setDriftMode(this.settings.driftMode);
    if (this.environment.night && !ctrl.lightsMode) ctrl.lightsMode = 1;
    if (this.session?.loggedIn) this.applyProfileLook();
    else {
      this.setColor(this.settings.colorIndex);
      this.setLowering(this.settings.lowering[this.vehicleId] ?? 0);
      const neon = this.settings.neon[this.vehicleId];
      this.vehicle?.setNeon(neon?.enabled || false, neon?.color || DEFAULT_NEON_COLOR);
      this.vehicle?.setFairyLights(this.settings.fairyLights[this.vehicleId]);
    }
    this.vehicle?.setNeonNight(!!this.environment.night);
    this.skidMarks.setWheelPoints(cfg.tireContacts);
    this.tireHeat.reset();
    this.applyTuning();
    if (keep) {
      Object.assign(ctrl.state, keep);
      ctrl.resetMotion();
      this.cameraController.heading = keep.h;
    } else {
      this.#spawnVehicle(false, true);
    }
    if (this.player.inVehicle) this.player.sitIn(this.vehicle);
    this.trailer.setup(this.vehicleId);
    const lights = this.vehicle?.headlights.length;
    if (this.started && lights === this.warmLights) {         // o cenário já está pronto para estes faróis: falta só o carro
      this.vehicle.lod.prepare();
      this.vehicleWarm = this.world.prepareInStreet('carro novo', this.vehicle.root, LANE.NOW);
    } else this.vehicleWarm = null, this.prewarmShaders();
  }

  /**
   * Troca de carro (menu). O novo modelo é carregado sob demanda; o anterior é descartado e liberado
   * da memória. O carro novo aparece no mesmo lugar e, se o jogador estava dentro, ele continua sentado.
   */
  async selectVehicle(id) {
    if (!vehicleConfig(id) || (id === this.vehicleId && this.vehicle) || this.loadingVehicle) return;
    this.loadingVehicle = true;
    this.workshop?.reset();
    const st = this.controller?.state;
    const keep = st ? { x: st.x, z: st.z, h: st.h } : null;
    // só se demorar: com o modelo já na memória a troca leva menos do que ler o aviso
    const slow = setTimeout(() => this.iface.loading('Carregando ' + vehicleConfig(id).name + '\u2026'), this.started ? 300 : 0);
    try {
      this.player.character.detach();   // o personagem não pode ser descartado junto com o carro antigo
      this.taxi.detachPassenger();
      await this.vehicles.spawn(id);
      this.vehicleId = id;
      if (VEHICLES[id]) this.settings.vehicleId = id;   // sem conta só há carros: a moto não fica como o último usado
      this.#setupVehicle(keep);
      if (this.started) this.fuel.useCar(this.carKey, this.vehicles.config);   // cada carro tem o seu tanque
      const b = this.player.body;
      const room = this.gym.active ? this.gym.scene : this.club.active ? this.club.scene : this.residence.active ? this.residence.scene : this.garages.active ? this.garages.scene : this.scene;
      if (!this.player.inVehicle) this.player.character.standIn(room, b.x, b.z, b.h, b.y);
      if (this.aviation.active) this.aviation.reseat();
      if (!this.started) this.showroom.show(this.vehicle);
      this.saveSettings();
      this.menu.refresh();
    } catch (err) {
      console.error(err);
      this.iface.toast('Erro ao carregar o modelo 3D.');
      if (this.vehicle && this.player.inVehicle) this.player.sitIn(this.vehicle);
    } finally {
      clearTimeout(slow);
      this.loadingVehicle = false;
      this.iface.loading(false);
    }
  }

  #bindInput() {
    const input = this.input;
    input.isPlaying = () => this.playing;
    input.interceptor = (code, e) => {
      if (this.social.ui.modal) {               // perfil ou resultado da disputa: Esc fecha
        if (code === 'Escape') e.preventDefault(), this.social.ui.closeModal();
        return code !== 'Enter' && code !== 'Tab' && code !== 'Space';
      }
      if (this.fishShop.open) {                 // tela da peixaria/caixa: Esc fecha, o resto não mexe no jogo
        if (code === 'Escape') e.preventDefault(), this.fishShop.close();
        return true;
      }
      if (this.delivery.panel.open) {           // painel do restaurante ou resultado da entrega: Esc fecha
        if (code === 'Escape') e.preventDefault(), this.delivery.panel.closeRestaurant(), this.delivery.panel.closeResult();
        return true;
      }
      if (this.trail.open) {                    // resultado do desafio ou conquista: Esc fecha
        if (code === 'Escape') e.preventDefault(), this.trail.hud.escape();
        return code !== 'Enter' && code !== 'Tab' && code !== 'Space';
      }
      if (this.guru.open) {                     // avaliação do Guru do Drift: Esc fecha
        if (code === 'Escape') e.preventDefault(), this.guru.panel.close();
        return true;
      }
      if (this.motoShop.open) {
        if (code === 'Escape') e.preventDefault(), this.motoShop.panel.close();
        return code !== 'Enter' && code !== 'Tab' && code !== 'Space';
      }
      if (this.aviation.open) {                 // loja de aviões ou hangar
        if (code === 'Escape') e.preventDefault(), this.aviation.closePanels();
        return code !== 'Enter' && code !== 'Tab' && code !== 'Space';
      }
      if (this.gym.open) {
        if (code === 'Escape') e.preventDefault(), this.gym.panel.close();
        return code !== 'Enter' && code !== 'Tab' && code !== 'Space';
      }
      if (this.garages.open || this.dealer.open || this.race.panel.open || this.freight.panel.open) {   // garagem, concessionária, corrida e fretes: o mesmo
        if (code === 'Escape') e.preventDefault(), this.garages.closePanels(), this.dealer.panel.close(), this.race.panel.close(), this.freight.panel.close();
        return true;
      }
      if (this.gpsMap.open) {
        if (code === 'Escape' || input.bindings.map.includes(code)) e.preventDefault(), this.gpsMap.hide();
        return true;
      }
      if (this.menu.capture) {
        e.preventDefault();
        this.menu.captureKey(code);
        return true;
      }
      return false;
    };
    input.onEscape = () => {
      if (this.traveling) return;                 // atravessando o túnel
      if (this.workshop.active) {                 // oficina: Esc sai do serviço (entrando/saindo, espera)
        this.workshop.exit();
        return;
      }
      if (this.vehicleCustomization.open) {
        this.vehicleCustomization.close();
        return;
      }
      if (!this.player.inVehicle && this.player.firstPerson.pointerLocked) {
        this.player.firstPerson.exitPointerLock();
        return;
      }
      if (this.iface.stepBack() || this.menu.handleEscape() || !this.started) return;   // gaveta do menu aberta: Esc fecha só ela
      if (!this.paused) this.pause();
      else if (this.iface.screen === 'hub') this.iface.showPause(this.matchDescription());   // opções abertas na pausa
      else this.resume();
    };
    const ctrl = () => this.controller, ground = fn => () => { if (!this.aviation.active) fn(); };   // comandos do carro não valem no avião
    input.on('sigL', ground(() => ctrl().toggleIndicator(1)));
    input.on('sigR', ground(() => ctrl().toggleIndicator(2)));
    input.on('hazard', ground(() => ctrl().toggleIndicator(3)));
    input.on('lights', ground(() => ctrl().cycleLights()));
    input.on('night', () => this.toggleNight());
    input.on('cabine', () => this.toggleCabinLight());
    input.on('cam', () => this.toggleCamera());
    input.on('vooTrem', () => { if (!this.aviation.stopped) this.aviation.toggleGear(); });
    input.on('vooDestino', () => this.aviation.nextDestination());
    input.on('reset', ground(() => {
      if (this.garages.active || this.garages.stored) return this.hud.message('Seu carro está guardado na garagem', 2);
      if (this.race.recover() || this.social.match.hold) return;
      if (!this.workshop.active && !this.player.inPassengerSeat) this.#spawnVehicle(true);
    }));
    input.on('carreta', () => { if (this.playing && this.player.inVehicle) this.trailer.toggle(); });
    input.on('jato', ground(() => this.thrusters.toggle()));
    input.on('pesca', () => this.fishing.press());   // no barco ou na margem: lança, recolhe, fisga
    input.on('map', () => { if (!this.vehicleCustomization.open && !this.workshop.active) this.gpsMap.show(this.focus); });
    input.on('paint', ground(() => this.#freePaint()));
    input.on('up', () => { if (this.player.inVehicle) ctrl().shiftUp(); });
    input.on('dn', () => { if (this.player.inVehicle) ctrl().shiftDown(); });
    input.on('man', ground(() => ctrl().toggleGearbox()));
    input.on('acao', () => this.primaryAction());
    input.on('partida', () => this.toggleIgnition());
    input.on('abertura', () => this.#useOpening());
    input.on('aceitar', () => this.social.ui.answerFirst(true));
    input.on('recusar', () => this.social.ui.answerFirst(false));
    input.on('diag', () => { this.settings.diagnostics = this.diagnostics.toggle(); this.saveSettings(); });
    input.on('hud', () => this.setInterfaceHidden(!this.interfaceHidden));
    input.on('radioEstacao', () => this.nextStation());
    input.on('radioMusica', () => this.nextSong());
    input.on('modo', ground(() => this.setDriveMode(!this.settings.driftMode, true)));
    input.on('edit', () => { if (!this.player.inVehicle && !this.session.loggedIn) this.setEditMode(!this.editMode); });
  }

  /**
   * Botão Voltar do Android: faz o mesmo que o Esc (fecha mapa, peixaria, oficina, pausa/continua).
   * Fora do jogo volta para a aba "Jogar". Retorna false quando não havia nada a fechar (o app pode sair).
   */
  appBack() {
    if (this.panelOpen || this.gpsMap.open || this.menu.capture) {
      this.input.interceptor('Escape', { preventDefault() {} });
      return true;
    }
    if (this.started) {
      this.input.onEscape();
      return true;
    }
    if (this.iface.stepBack()) return true;
    if (this.iface.screen === 'hub' && this.iface.tab !== 'play') {
      this.iface.showTab('play');
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ fluxo de partida
  start() {
    if (document.body.classList.contains('touch') && !appBridge.inApp) {   // o app Android já é tela cheia
      try {
        const p = document.documentElement.requestFullscreen?.();
        p?.then(() => screen.orientation?.lock?.('landscape')).catch(() => {});
      } catch { /* tela cheia não suportada */ }
    }
    this.started = true;
    this.paused = false;
    this.iface.hide();
    this.hud.show();
    this.hud.showCoins(this.session.loggedIn && this.mode !== 'solo' ? this.session.coins : null);
    this.drift.reset();
    this.audio.init();
    this.player.exit(this.vehicle, this.controller, this.world.map, false);
    this.player.firstPerson.reset(this.player.body.h);
    this.player.firstPerson.setEnabled(true);
    this.cameraController.heading = this.player.body.h;
    this.cameraController.mode = this.defaultCameraMode;
    this.updateHelp();
    this.hud.message(this.#startHint(true), 4);
    this.hud.fadeHelpLater();
  }

  pause() {
    this.paused = true;
    this.vehicleCustomization.close();
    this.pausedAt = performance.now();
    this.input.releaseAll();
    this.saveSettings();
    this.iface.showPause(this.matchDescription());
    this.audio.suspend();
  }

  resume() {
    this.paused = false;
    this.world.map.shiftTimers(performance.now() - this.pausedAt);
    this.iface.hide();
    this.audio.resume();
    this.loop.resetClock();
  }

  /** "Reiniciar": volta à largada, dentro do carro, com as voltas zeradas. */
  restart() {
    if (this.player.inPassengerSeat) {
      this.hud.message('Saia do veículo para reiniciar', 1.5);
      return;
    }
    this.gym.reset();
    this.club.reset();
    this.residence.reset();
    this.workshop.reset();
    this.garages.reset();
    this.aviation.reset();
    if (this.race.busy) this.race.leave();
    if (this.social.match.hold) return this.resume();       // esperando a largada ou a vez: já está no lugar
    this.#spawnVehicle(false);
    if (!this.player.inVehicle) this.enterVehicle();
    this.#resetLaps('0:00.000');
    this.resume();
  }

  /** Coloca o carro na largada (ou na pista/rua mais próxima) e zera o movimento. */
  #spawnVehicle(nearCurrent, keepTrailer = false) {
    if (this.player.inPassengerSeat) return;
    const ctrl = this.controller;
    if (!ctrl) return;
    this.world.map.spawn(ctrl.state, nearCurrent);
    const debug = !nearCurrent && new URLSearchParams(location.search).get('debug');
    if (debug === 'club' && this.world.map.club) {
      const spot = clubWorldPoint(0, -5);   // ?debug=club: larga no pátio da boate, de frente para a porta
      ctrl.state.x = spot.x;
      ctrl.state.z = spot.z;
      ctrl.state.h = CLUB_HEADING_TO_BUILDING;
    } else if (debug === 'academia' && this.world.map.gym) {
      Object.assign(ctrl.state, this.world.map.gym.parkingSpot);   // ?debug=academia: numa vaga da academia
    } else if (debug === 'oficina' && this.world.map.workshop) {
      const shop = this.world.map.workshop.frame ?? CITY_FRAME, spot = shop.worldPoint(0, -4);   // ?debug=oficina: larga no pátio da oficina, de frente para o portão
      ctrl.state.x = spot.x;
      ctrl.state.z = spot.z;
      ctrl.state.h = shop.headingInto;
    } else if (debug === 'casa' && this.world.map.residence) {
      const spot = residenceWorldPoint(RESIDENCE_DEBUG_SPOT.u, RESIDENCE_DEBUG_SPOT.v);   // ?debug=casa: na rua, diante do portão do prédio
      ctrl.state.x = spot.x;
      ctrl.state.z = spot.z;
      ctrl.state.h = RESIDENCE_HEADING;
    }
    ctrl.resetMotion();
    this.cameraController.heading = ctrl.state.h;
    this.trailer.respawn(keepTrailer);
  }

  #resetLaps(timerText) {
    this.world.map.resetLaps();
    this.shownLap = 1;
    this.hud.setLap(1);
    this.hud.setTimerText(timerText);
  }

  // ------------------------------------------------------------------ mapa
  async selectMap(id, options) {
    if (this.world.mapId === id || this.loadingMap) return;
    return this.mapJob = this.#loadMap(id, options);
  }

  async #loadMap(id, { initial = false } = {}) {
    if (this.world.mapId) this.race.onMapChanged();
    this.loadingMap = true;
    try {
      const map = await this.world.setMap(id, { travel: this.traveling });
      this.lighting.setAtmosphere(map.atmosphere || null);
      await this.traffic.setMap(map);
      this.remote.setBoat(map.coast?.vessel || null);
      this.gym.setMap(map);
      this.club.setMap(map);
      this.residence.setMap(map);
      this.workshop.setMap(map);
      this.garages.setMap(map);
      this.dealer.setMap(map);
      this.motoShop.setMap(map);
      this.guru.setMap(map);
      this.aviation.setMap(map);
      if (this.trail.running) this.trail.stop();   // saiu da pista no meio do desafio
      this.environment.setRenderDistance(this.settings.renderDistance);
      this.applyWorldDetail();
      this.settings.mapId = id;
      map.onLap = text => {
        this.hud.message(text);
        this.hud.setBest(map.best);
      };
      if (map.gps) map.gps.onArrive = () => this.hud.message('Voc\xEA chegou ao destino!', 3);
      map.overlay = (g, P, scale, full) => this.race.drawOverlay(g, P, scale, full);   // corrida: percurso, checkpoint e NPCs
      map.parking?.connect({ acquire: id => this.vehicles.acquireModel(id), release: id => this.vehicles.releaseModel(id) });
      this.hud.setMapMode(map);
      this.hud.setDestination(map.gps);   // some ao sair da cidade
      this.hud.setBest(map.best);
      this.skidMarks.clear();
      this.smoke.clear();
      this.#resetLaps(map.gps ? '' : '0:00.000');
      this.#spawnVehicle(false, true);
      this.updateHelp();
      if (!this.world.warm) await this.prewarmShaders();   // preparado antes da hora: já está na GPU
      if (!initial) this.saveSettings(), this.menu.refresh();
    } finally {
      this.loadingMap = false;
    }
  }

  // ------------------------------------------------------------------ opções
  setDriveMode(drift, announce) {
    if (this.vehicle?.isMotorcycle && announce) return void this.hud.message('O modo drift é só dos carros', 2);
    this.settings.driftMode = drift;
    this.controller?.setDriftMode(drift);
    this.hud.setDriveModeButton(drift);
    if (announce) this.hud.message(drift ? 'Modo drift: tra\xE7\xE3o livre, carro solto' : 'Modo normal: controle de tra\xE7\xE3o e estabilidade ligados', 2.2);
    this.saveSettings();
    this.menu.refresh();
  }

  /** Dia ou noite escolhidos pelo jogador (no modo online vale o ciclo do servidor e a escolha só fica guardada). */
  setNight(night) {
    this.settings.night = night;
    this.vehicle?.setNeonNight(!!night);
    this.remote?.setNeonNight(!!night);
    if (this.matchRoom) return;
    this.environment.setNight(night);
    this.lighting.setNight(night);
    this.world.map?.setNight(night);              // inclui a boate (letreiro, postes e carros estacionados)
    this.applyWorldDetail();
    if (night && this.controller && !this.controller.lightsMode) this.controller.lightsMode = 1;   // acende os faróis
  }

  toggleNight() {
    if (this.matchRoom) return this.hud.message('No modo online o dia e a noite seguem o relógio do servidor', 2.5);
    this.setNight(!this.settings.night);
  }

  /**
   * Modo online: hora do dia pelo relógio do servidor, igual para todos, num ciclo de 20 minutos.
   * O céu, a neblina e o sol mudam aos poucos; janelas, postes e faróis acendem ao escurecer.
   */
  #updateDayCycle() {
    const now = this.mp.serverNow(), hour = hourAt(now), d = daylight(hour);
    this.environment.setDaylight(d.light, d.tint, d.sun, d.glow, moonPhase(now));
    this.lighting.setDaylight(d.light, d.tint);
    this.world.map?.airport?.setDaylight(d.light, d.tint);
    const night = this.environment.night, ctrl = this.controller;
    if (night !== this.cycleNight) {
      const first = this.cycleNight === undefined;
      this.cycleNight = night;
      this.vehicle?.setNeonNight(night);
      this.remote?.setNeonNight(night);
      this.world.map?.setNight(night);
      this.applyWorldDetail();
      if (ctrl && night && !ctrl.lightsMode) ctrl.lightsMode = 1, this.cycleLights = true;   // escureceu: faróis
      else if (ctrl && !night && !first && this.cycleLights && ctrl.lightsMode === 1) ctrl.lightsMode = 0;   // amanheceu
      if (!night) this.cycleLights = false;
    }
    const text = clockText(hour);
    if (text !== this.clockShown) this.clockShown = text, this.hud.setClock(text);
  }

  /** Liga (sala online) ou desliga o ciclo de dia e noite; fora dele volta o dia/noite escolhido. */
  #useDayCycle(on) {
    this.cycleNight = undefined;
    this.cycleLights = false;
    this.clockShown = null;
    if (on) this.#updateDayCycle();
    else this.world.map?.airport?.setDaylight(null), this.hud.setClock(null), this.setNight(this.settings.night);
    this.menu.refresh();
  }

  /** Rebaixamento do carro atual: fração de 0 (original) a 1 (máximo permitido para o carro). */
  setLowering(fraction) {
    this.settings.lowering[this.vehicleId] = Math.min(Math.max(fraction, 0), 1);
    const max = vehicleConfig(this.vehicleId).suspension?.maxDrop ?? 0;
    this.vehicle?.setRideHeight(this.settings.lowering[this.vehicleId] * max);
    this.menu?.refreshLowering?.();
    if (!this.session?.loggedIn) this.applyTuning();   // offline: o rebaixamento baixa o centro de gravidade
  }

  /** Rebaixamento atual em centímetros (para o menu). */
  get loweringCm() {
    const max = vehicleConfig(this.vehicleId).suspension?.maxDrop ?? 0;
    return Math.round((this.settings.lowering[this.vehicleId] ?? 0) * max * 100);
  }

  /** Tecla P / botão 🎨: troca de cor grátis só no modo offline; online, a pintura é na oficina. */
  #freePaint() {
    if (this.session.loggedIn) return this.hud.message('Pinte o carro na oficina: Auto Mecânica (Salto de Pirapora e Monte Aurora) ou Drift Garage (Rodovia do Mar), ícone da chave no mapa', 3);
    this.setColor(this.settings.colorIndex + 1);
  }

  setColor(index) {
    const n = this.vehicleColors.length;
    this.settings.colorIndex = ((index % n) + n) % n;
    this.vehicle?.setColor(withType(this.vehicleColors[this.settings.colorIndex], this.settings.paintType));
    if (!this.session?.loggedIn && this.trail?.worn) this.vehicle?.setSkin(this.trail.worn);
  }

  /** Predefinição Baixa/Média/Alta: ajusta todos os itens gráficos (cada um pode ser mudado depois). */
  setGraphicsPreset(quality) {
    const preset = GRAPHICS_PRESETS[quality];
    this.updateGraphics({
      graphicsQuality: quality, shadowQuality: quality, renderDistance: preset.renderDistance, resolutionScale: 1,
      speedEffects: quality === 'low' ? 'low' : 'high',
    });
  }

  /** Muda itens gráficos, aplica, atualiza o menu e salva. */
  updateGraphics(changes) {
    Object.assign(this.settings, changes);
    this.applyGraphics();
    this.menu.refresh();
    this.saveSettings();
  }

  /** Aplica as opções gráficas atuais ao renderizador, sombras, distância e detalhes do mapa. */
  applyGraphics() {
    const s = this.settings, gl = this.renderer.renderer;
    this.renderer.setQuality(s.graphicsQuality);
    this.renderer.setResolutionScale(s.resolutionScale);
    this.speedFx.setQuality(s.speedEffects);
    this.lighting.setShadowQuality(s.shadowQuality);
    if (gl.shadowMap.enabled !== s.shadows) {
      gl.shadowMap.enabled = s.shadows;
      this.scene.traverse(o => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; });   // shaders com/sem sombra
      if (this.started !== undefined) queueMicrotask(() => this.prewarmShaders());
    }
    this.environment.setRenderDistance(s.renderDistance);
    this.cameraController.setRenderDistance(s.renderDistance);
    characterManager.setViewDistance(s.renderDistance);
    this.resize();
    this.applyWorldDetail();
  }

  /**
   * Compila de antemão as duas variantes dos shaders (faróis acesos e apagados), do cenário, do carro e das pessoas. Os
   * holofotes ficam invisíveis quando apagados para economizar GPU; sem isso, acender os faróis pela primeira vez
   * recompilaria todos os materiais e travaria o jogo por um instante. Nada disso aparece: só um pixel é desenhado.
   */
  prewarmShaders() {
    return this.prewarming = this.#prewarm();
  }

  async #prewarm() {
    const vehicle = this.vehicle;
    if (!vehicle) return;
    this.warmLights = vehicle.headlights.length;
    const camera = this.cameraController.camera, lights = vehicle.headlights, gl = this.renderer.renderer;
    const token = this.prewarmToken = (this.prewarmToken || 0) + 1;
    const stale = () => token !== this.prewarmToken || this.vehicle !== vehicle;
    /** Roda fn com os faróis acesos/apagados e com o carro (ele pode estar no estúdio dos menus) e as pessoas na cena; deixa tudo como estava. */
    const staged = (on, fn) => {
      const visible = lights.map(l => l.visible), cast = shaderCast(camera, this.world.map?.unseenMaterials);
      const home = vehicle.root.parent;
      for (const l of lights) l.visible = on;
      if (home !== this.scene) this.scene.add(vehicle.root);
      if (cast) this.scene.add(cast);
      try { return fn(); } finally {
        cast?.removeFromParent();
        if (home !== this.scene) home ? home.add(vehicle.root) : vehicle.root.removeFromParent();
        lights.forEach((l, i) => (l.visible = visible[i]));
      }
    };
    await characterLibrary.loading?.catch(() => {});
    if (!this.started) await this.showroom.shown();      // o driver atende por ordem de chegada: primeiro o carro do menu
    if (stale()) return;
    const map = this.world.map, moved = () => this.world.map !== map;
    // 1. o driver compila tudo o que falta, em paralelo, sem prender a tela de carregamento
    vehicle.lod.prepare();
    const jobs = [true, false].map(on => staged(on, () => this.renderer.compile(this.scene, camera)));
    await Promise.race([Promise.all(jobs), new Promise(r => setTimeout(r, COMPILE_LIMIT_MS))]);
    // 2. um quadro completo em cada estado: texturas, geometrias e as variantes das sombras, que compile() não cobre.
    // Cada etapa roda num quadro diferente: em vez de uma tarefa longa que congela a tela, são várias curtas.
    // o carro completo, o fundido de perto e o de longe (CarLod.js) usam shaders diferentes
    for (const on of [true, false]) for (const level of [-1, 0, 4]) {
      await nextFrame();                         // depois da imagem deste quadro, que continua na tela
      if (stale()) return;
      if (moved()) return this.#prewarm();       // uma cidade entrou na cena durante a espera: desenhá-la agora compilaria tudo de uma vez (até 8 s parado)
      staged(on, () => {
        vehicle.lod.forced = level;
        gl.setScissor(0, 0, 1, 1);
        gl.setScissorTest(true);
        this.renderer.render(this.scene, camera);
        gl.setScissorTest(false);
        vehicle.lod.forced = null;
      });
    }
    await nextFrame();
    if (stale()) return;
    this.speedFx.prewarm();                      // sem travada ao passar de 125 km/h ou ligar o nitro
    await nextFrame();
    if (stale()) return;
    this.flames.prewarm(this.renderer.renderer, camera);
    this.smoke.prewarm(this.renderer.renderer, camera, this.scene);
  }

  /**
   * Distância de visão (o que está além da neblina total não é desenhado), LOD e sombras do mapa,
   * conforme as opções gráficas.
   */
  applyWorldDetail() {
    this.world?.map?.setDetail?.(this.worldDetail);
  }

  get worldDetail() {
    const preset = GRAPHICS_PRESETS[this.settings.graphicsQuality] || GRAPHICS_PRESETS.medium;
    return {
      viewDistance: this.environment.scene.fog.far,
      lodDistance: preset.lodDistance,
      farDensity: preset.farDensity,
      shadows: this.settings.shadows,
    };
  }

  saveSettings() {
    if (this.benchmark) return;   // o benchmark muda mapa/horário sem alterar as preferências do jogador
    if (this.controller) this.settings.manualGearbox = this.controller.manual;   // T troca o câmbio durante o jogo
    this.settings.save();
  }

  updateHelp() {
    this.keyLabelsVersion = (this.keyLabelsVersion + 1) & 0xffff;
    this.input.context.driving = !!((this.player?.inVehicle && !this.workshop?.active)
      || (this.boating?.active && this.boating.role === 'pilot'));
    this.input.context.boating = !!this.boating?.active;
    this.input.context.fishing = !!this.fishing?.onShore;
    this.gamepadController?.sync();
    const k = a => this.input.label(a), city = !!this.world.map?.gps;
    if (this.input.source === 'wheel' && this.input.wheel.active) {
      this.hud.setHelp(this.wheelController?.help() || '');
      return;
    }
    if (this.input.source === 'gamepad' && this.input.gamepad) {
      this.hud.setHelp(this.gamepadController.help());
      return;
    }
    if (this.gym?.active) {
      this.hud.setHelp(`${k('accel')} ${k('left')} ${k('brake')} ${k('right')} andar · ${k('run')} correr · ${k('acao')} usar o aparelho / encerrar · na barra, segure ${k('accel')} ou ${k('hb')} para subir e solte para descer · ${k('cam')} câmera · Esc menu`);
      return;
    }
    if (this.aviation?.active) {
      this.hud.setHelp(`${k('vooPotMais')}/${k('vooPotMenos')} potência · ${k('vooSobe')}/${k('vooDesce')} nariz · ${k('vooEsq')}/${k('vooDir')} rolagem · ${k('vooLemeE')}/${k('vooLemeD')} leme · ${k('vooFreio')} freio · ` +
        (this.aviation.plane?.flight.config.gear.retract ? k('vooTrem') + ' trem · ' : '') + `${k('vooDestino')} destino · ${k('cam')} câmera · ${k('acao')} sair (parado) · ${k('map')} mapa · Esc menu`);
      return;
    }
    if (this.boating?.active) {
      const boatControls = this.boating.role === 'pilot'
        ? k('accel') + '/' + k('brake') + ' motor · ' + k('left') + '/' + k('right') + ' leme · '
        : 'Passageiro · sem controles de pilotagem · ';
      this.hud.setHelp(boatControls + k('pesca') + ' pescar · ' + k('acao') + ' sair (encostado no pier ou na areia) · ' + k('map') + ' mapa · Esc menu');
      return;
    }
    if (this.fishing?.onShore) {
      this.hud.setHelp(k('pesca') + ' recolher, fisgar e (segurando) puxar a linha · andar recolhe a linha · ' + k('map') + ' mapa · Esc menu');
      return;
    }
    const customize = this.player && !this.player.inVehicle
      ? (this.editMode ? ' \xB7 Mire numa pe\xE7a e clique para personalizar' : ' \xB7 Clique numa porta ou no capô para abrir/fechar')
      : '';
    this.hud.setHelp(k('cam') + ' c\xE2mera \xB7 ' + k('reset') + (city ? ' voltar \xE0 rua \xB7 ' : ' voltar \xE0 pista \xB7 ') + k('lights') + ' far\xF3is \xB7 ' + (this.player?.inVehicle && !this.vehicle?.isMotorcycle ? k('cabine') + ' luz interna \xB7 ' : '') +
      k('man') + ' manual \xB7 ' + k('acao') + ' porta/entrar/sair \xB7 ' + k('abertura') + ' abrir/fechar portas e capô \xB7 ' + k('partida') + ' partida \xB7 ' +
      (this.nitro?.kit && this.player?.inVehicle ? k('nitro') + ' nitro \xB7 ' : '') +
      (this.controller?.tuning?.thrusters && this.player?.inVehicle ? k('jato') + ' ultra propulsores \xB7 ' : '') +
      (this.player && !this.player.inVehicle ? k('edit') + ' edição \xB7 ' : '') + (city ? k('map') + ' mapa/GPS \xB7 ' : this.world.map?.fullMapView ? k('map') + ' mapa \xB7 ' : '') + k('hud') + ' ocultar interface' + customize + ' \xB7 Esc menu');
  }

  /**
   * Tecla 9: tela limpa, só o jogo. Esconde HUD, botões (inclusive os de toque), nomes dos jogadores,
   * avisos e o painel de desempenho; telas abertas de propósito (pausa, oficina, mapa, peixaria,
   * resultado do táxi) continuam aparecendo. Ver body.ui-hidden em hud.css.
   */
  setInterfaceHidden(hidden) {
    this.interfaceHidden = hidden;
    document.body.classList.toggle('ui-hidden', hidden);
  }

  setEditMode(enabled, silent = false) {
    if (this.vehicleCustomization.open) this.vehicleCustomization.close();
    this.editMode = enabled;
    this.vehicleCustomization.setEditMode(enabled);
    const button = $('editMode');
    button.textContent = enabled ? 'Edição: ligada' : 'Edição: desligada';
    button.setAttribute('aria-pressed', String(enabled));
    this.updateHelp();
    if (!silent) this.hud.message(enabled ? 'Modo edição ativado' : 'Modo edição desativado', 1.5);
  }

  // ------------------------------------------------------------------ jogador e porta
  toggleIgnition() {
    if (this.garages.seated) return void this.garages.ignite();   // carro da garagem: sai com ele
    if (!this.player.inVehicle || !this.vehicleReady || this.workshop.active) return;
    if (!this.controller.engineOn && this.fuel.empty) {
      this.hud.message('Sem combustível! Chame o guincho', 3);
      return;
    }
    const blocked = !this.controller.engineOn && this.vehicle.openings.blocking;
    if (blocked) return void this.hud.message(`Feche antes: ${blocked.name} aberta`, 2.5);
    if (this.controller.toggleIgnition()) this.audio.playStarter();
  }

  /** Câmera ao começar, entrar ou sair do carro: no Android, a escolhida pelo jogador (3ª pessoa de fábrica); no computador, a interna. */
  get defaultCameraMode() {
    return appBridge.android && !this.settings.firstPersonCamera ? CameraMode.CHASE : CameraMode.COCKPIT;
  }

  /** Câmera ao voltar de onde ela é forçada (oficina, garagem, avião): a de antes; no Android, a escolhida. */
  cameraModeAfter(saved) { return appBridge.android ? this.defaultCameraMode : saved; }

  /** Troca de câmera (tecla, controle, volante). No Android a escolha fica salva. */
  toggleCamera() {
    this.cameraController.toggleMode();
    if (!appBridge.android) return;
    this.settings.firstPersonCamera = this.cameraController.mode === CameraMode.COCKPIT;
    this.menu.refresh();
    this.saveSettings();
  }

  /** Opções do Android: primeira ou terceira pessoa. */
  setFirstPerson(first) {
    this.settings.firstPersonCamera = first;
    if (!this.workshop.active) this.cameraController.mode = this.defaultCameraMode;
    this.menu.refresh();
    this.saveSettings();
  }

  /** Dirigindo o próprio carro com a câmera interna? */
  get inCockpit() {
    return !!this.player?.inVehicle && !this.player.inPassengerSeat && !this.aboard && !this.garages.active && !this.workshop.active
      && this.cameraController.mode === CameraMode.COCKPIT;
  }

  /** Luz interna: liga e desliga de dentro do carro. Trocar de câmera não mexe nela (de fora, vê-se pelos vidros). */
  toggleCabinLight() {
    if (!this.player?.inVehicle || this.player.inPassengerSeat || !this.vehicleReady || !this.controller) return;
    if (this.vehicle.isMotorcycle) return;
    if (!this.inCockpit) return void this.hud.message(`Luz interna: use a câmera interna (${this.input.label('cam')})`, 2);
    this.controller.cabinLight = !this.controller.cabinLight;
    this.hud.message(this.controller.cabinLight ? 'Luz interna ligada' : 'Luz interna desligada', 1.2);
  }

  /** Quem sai do carro com a luz interna acesa a vê apagar sozinha depois de alguns segundos. */
  #updateCabinLight(dt) {
    const ctrl = this.controller;
    this.cabinTimer = ctrl?.cabinLight && !this.player.inVehicle ? (this.cabinTimer || 0) + dt : 0;
    if (this.cabinTimer > CABIN_LIGHT_AFTER_EXIT) ctrl.cabinLight = false;
    const cabin = this.vehicle?.isMotorcycle ? null : this.vehicle;
    updateCabinLight(cabin, !!ctrl?.cabinLight && !!cabin, this.inCockpit && !!cabin, dt);
  }

  /** Abre ou fecha uma porta, o capô… (o carro precisa estar parado). */
  toggleOpening(id) {
    const o = this.vehicle?.openings.get(id);
    if (!o || this.garages.stored || this.workshop.active) return;
    if (this.controller.speedMs > 1.2) return void this.hud.message('Pare o carro primeiro', 1.5);
    o.target = o.open ? 0 : 1;
    this.audio.playOpening?.(o.kind, o.open);
  }

  /** Tecla de abrir e fechar: a pé, a porta ou o capô mais perto; sentado, a própria porta. */
  #useOpening() {
    if (!this.playing || this.panelOpen || this.aboard || this.player.inPassengerSeat) return;
    if (this.player.inVehicle) return void this.toggleOpening('fl');
    if (this.gym.active || this.club.active || this.residence.active || this.garages.active || this.garages.stored) return;
    const near = this.vehicle.openings.nearest(this.player.body, this.controller.state);
    if (near) this.toggleOpening(near.id);
  }

  enterVehicle() {
    if (this.player.inPassengerSeat || this.garages.stored || this.garages.active) return;   // o carro está guardado
    if (this.vehicle.openings.blocking) return void this.hud.message('Baixe a cabine para entrar', 2);
    this.vehicleCustomization.close();
    this.player.enter(this.vehicle, this.controller);
    this.player.firstPerson.setEnabled(false);
    this.cameraController.mode = this.defaultCameraMode;
    this.cameraController.reset(this.controller.state.h);
    this.updateHelp();
    this.hud.message(this.#startHint(false), 3);
  }

  /** Dica da partida: no celular é o botão "Dar partida" (ações à direita); no teclado, a tecla. */
  #startHint(onFoot) {
    if (this.gamepadController.active) return onFoot ? (this.vehicle?.isMotorcycle ? 'Ⓨ sobe na moto' : 'Ⓨ entra no carro') : 'RT ou ' + this.input.label('partida') + ' dá partida';
    if (this.wheelController.active && onFoot) return (this.input.wheel.label('vehicle') || this.input.label('acao')) + (this.vehicle?.isMotorcycle ? ' sobe na moto' : ' entra no carro');
    if (!document.body.classList.contains('touch')) return 'Pressione ' + this.input.label('partida') + ' para dar partida';
    return (onFoot ? (this.vehicle?.isMotorcycle ? 'Suba na moto e toque em' : 'Entre no carro e toque em') : 'Toque em') + ' “Dar partida”';
  }

  exitVehicle() {
    if (this.player.exit(this.vehicle, this.controller, this.world.map)) {
      this.player.firstPerson.reset(this.player.body.h);
      this.player.firstPerson.setEnabled(true);
      this.cameraController.mode = this.defaultCameraMode;
      this.cameraController.reset(this.player.body.h);
      this.updateHelp();
    }
  }

  runAction(id) {
    if (!this.playing) return;
    if (id.startsWith('academia-')) return void this.gym.run(id);
    if (id === 'club-entrar') return void this.club.enter();
    if (id === 'club-sair') return void this.club.exit();
    if (id === 'oficina-entrar') return void this.workshop.enter();
    if (id === 'oficina-sair') return void this.workshop.exit();
    if (id.startsWith('residencia-')) return void this.residence.run(id);
    if (id.startsWith('garagem')) return void this.garages.run(id);
    if (id === 'concessionaria') return void this.dealer.run();
    if (id.startsWith('loja-motos')) return void this.motoShop.run(id);
    if (id === 'guru' || id === 'guru-pistas') return void this.guru.run(id);
    if (id.startsWith('aviao-')) return void this.aviation.run(id);
    if (id.startsWith('frete')) return void this.freight.runAction(id);
    if (id.startsWith('entrega')) return void this.delivery.runAction(id);
    if (id.startsWith('corrida')) return void this.race.run(id);
    if (this.workshop.active) return;
    if (id === 'abrir' || id === 'fechar') this.toggleOpening('fl');
    else if (id.startsWith('abertura:')) this.toggleOpening(id.slice(9));
    else if (id === 'entrar') this.enterVehicle();
    else if (id === 'sair') this.exitVehicle();
    else if (id === 'entrar-passageiro') {
      const target = this.remote.findPassengerTarget(this.player.body);
      if (target) this.mp.requestPassengerSeat(target.id);
    } else if (id === 'sair-passageiro') this.mp.leavePassengerSeat();
    else if (id === 'taxi-embarcar') this.taxi.board();
    else if (id === 'partida') this.toggleIgnition();
    else if (id === 'map') this.gpsMap.show(this.focus);
    else if (id === 'cam') this.toggleCamera();
    else if (id === 'cabine') this.toggleCabinLight();
    else if (id === 'reset') this.aviation.active || this.race.recover() || this.social.match.hold || this.#spawnVehicle(true);
    else if (id === 'convite-sim' || id === 'convite-nao') this.social.ui.answerFirst(id === 'convite-sim');
    else if (id === 'paint') this.#freePaint();
    else if (id === 'acao') this.primaryAction();
    else if (id === 'guincho') this.refuel.tow();
    else if (id === 'carreta') this.trailer.toggle();
    else if (id === 'barco') this.boating.board();
    else if (id === 'descer') this.boating.leave();
    else if (id === 'pescar') this.fishing.press();
    else if (id === 'pescar-margem') this.fishing.castFromShore();
    else if (id === 'vender') this.fishShop.show('sell');
    else if (id === 'parar') this.refuel.stopFilling();
  }

  /** Tecla de ação: abre a porta, entra ou sai, conforme a situação. */
  primaryAction() {
    const action = this.#availableActions().find(a => a[0] && a[0] !== 'partida');
    if (action) this.runAction(action[0]);
  }

  #availableActions() {
    if (this.panelOpen) return [];               // peixaria, garagem ou concessionária abertas: só o painel
    if (this.social.match.hold) return [];       // na vaga (ou assistindo a quem está na vez): ninguém desce do carro
    if (this.aviation.active) return this.aviation.actions();
    const key = this.input.label('acao');
    if (this.gym.active) return this.gym.actions();
    const clubAction = this.club.availableAction();   // ENTRAR (na porta da boate) ou SAIR (dentro dela)
    if (this.club.active) return clubAction ? [clubAction] : [];
    const home = this.residence.availableAction();    // portões, ENTRAR (porta do prédio, do apto 4) ou SAIR
    if (this.residence.active) return home ? [home] : [];
    if (this.garages.active) return this.garages.actions();   // galpão: entrar num carro, partida, sair a pé
    const shop = this.workshop.availableAction();     // ENTRAR NA OFICINA (de carro, no portão) ou SAIR dela
    if (this.workshop.active) return shop ? [shop] : [];
    if (this.boating.active) {
      const fish = this.fishing.action();
      return [['descer', this.boating.landing() ? 'SAIR DO BARCO' : 'Encoste para sair', key], ...(fish ? [fish] : [])];
    }
    const list = this.garages.stored ? [] : this.player.availableActions(this.vehicle, this.controller, label => this.input.label(label));
    if (this.player.inPassengerSeat) return list;
    const fish = this.fishing.action();
    if (this.fishing.onShore) return fish ? [fish] : [];   // com a linha na água: só a pesca (andar recolhe)
    const passengerTarget = !this.player.inVehicle && this.mp.inRoom ? this.remote.findPassengerTarget(this.player.body) : null;
    const taxiAction = this.taxi.action();   // embarcar o passageiro NPC que espera ao lado
    if (taxiAction) list.unshift([taxiAction[0], taxiAction[1], key]);
    if (passengerTarget) list.unshift(['entrar-passageiro', passengerTarget.vehicle.isMotorcycle ? 'SUBIR NA GARUPA' : 'ENTRAR COMO PASSAGEIRO', key]);
    if (this.boating.canBoard()) list.unshift(['barco', this.boating.boardLabel, key]);
    if (this.fishShop.canSell()) list.unshift(['vender', 'Vender peixes', key]);
    // corrida: o painel da largada vem na frente (como o portão da garagem); largar/sair ficam no fim (a tecla de
    // ação continua saindo do carro)
    for (const a of this.race.actions()) a[0] === 'corrida-painel' ? list.unshift([a[0], a[1], key]) : list.push([a[0], a[1], '']);
    if (this.gamepadController.active || this.wheelController.active) list.push(...this.social.ui.actions());   // convite: no mouse e no toque, os botões do aviso
    const garage = this.garages.outsideAction(), dealer = this.dealer.availableAction() || this.motoShop.availableAction();
    if (dealer) list.unshift(dealer);
    const guru = this.guru.availableAction();
    if (guru) guru[2] ? list.unshift(guru) : list.push(guru);
    if (garage) list.unshift(garage), list.push(...this.garages.transportAction(garage));
    if (this.refuel.filling) list.push(['parar', 'Parar de abastecer', '']);
    if (this.#needsTow()) list.push(['guincho', 'Chamar guincho', '']);
    const hitch = this.trailer.action();   // caminhão: engatar / desengatar a carreta
    if (hitch) list.push([hitch[0], hitch[1], hitch[0] ? this.input.label('carreta') : '']);
    const freight = this.freight.action();   // Central de Fretes (centro de carga) ou DESCARREGAR (centro de descarga)
    if (freight) list.unshift([freight[0], freight[1], freight[0] ? key : '']);
    const delivery = this.delivery.action();   // restaurante (painel), retirar ou entregar o pedido, aceitar a oferta
    if (delivery) list.unshift([delivery[0], delivery[1], delivery[0] ? key : '']);
    if (fish) list.push([fish[0], fish[1], list.some(a => a[0]) ? '' : key]);   // na margem: a tecla de ação, se não houver outra coisa ali
    if (clubAction) list.unshift(clubAction);
    list.unshift(...this.gym.actions());
    if (shop) list.unshift(shop);
    // portão: no fim da lista (a tecla de ação continua entrando/saindo do carro); porta do prédio: na frente
    list.unshift(...this.aviation.actions());
    if (home) this.residence.gateAction ? list.push(home) : list.unshift(home);
    return list;
  }

  #needsTow() {
    const map = this.world.map;
    return this.player.inVehicle && this.fuel.empty && this.controller.speedMs < 1 && !!(map?.stations || map?.towTo) && !this.traveling;
  }

  // ------------------------------------------------------------------ quadro
  resize() {
    this.renderer.setSize(innerWidth, innerHeight);
    this.cameraController.setAspect(innerWidth / innerHeight);
    this.showroom?.setAspect(innerWidth, innerHeight);
  }

  frame(dt, now) {
    const began = performance.now();
    const monitor = this.monitor, bench = this.benchmark;
    if (bench?.running) dt = bench.fixedDt;
    this.input.update();
    this.input.context.driving = !!((this.player.inVehicle && !this.workshop.active)
      || (this.boating.active && this.boating.role === 'pilot'));
    this.input.context.boating = !!this.boating.active;
    this.input.context.fishing = this.fishing.onShore;
    this.gamepadController.update(dt);
    this.wheelController.update(dt);
    const map = this.world.map, ctrl = this.controller, vehicle = this.vehicle;
    if (ctrl) ctrl.externalPower = !this.started || !!this.workshop.active;   // estúdio e oficina alimentam o carro
    if (!map) return;
    monitor.frameStart(now);
    if (this.matchRoom && this.started) this.#updateDayCycle();
    if (!this.started) {   // menus: só o estúdio com o carro (o cenário do jogo nem é desenhado)
      this.showroom.update(dt);
      characterManager.update(dt, this.showroom.camera);   // motorista no carro do estúdio
      monitor.begin('render');
      this.showroom.render(this.renderer.renderer);
      monitor.end('render');
      monitor.frameEnd();
      return;
    }
    this.#updateMusic(dt);
    const exploring = !this.player.inVehicle && !this.player.inPassengerSeat && !this.aboard && this.started && !this.paused && !this.gpsMap.open && !this.panelOpen;
    const inGym = this.gym.active, inClub = this.club.active, inHome = this.residence.active, inGarage = this.garages.active, indoors = inGym || inClub || inHome || inGarage;
    this.vehicleCustomization.setActive(exploring && !indoors);   // na boate e no prédio o carro ficou na rua
    this.player.firstPerson.setEnabled(exploring && !this.vehicleCustomization.open);
    const showEdit = exploring && !indoors && !this.session.loggedIn;   // online, a pintura é paga na oficina
    if (showEdit !== this.exploringShown) this.exploringShown = showEdit, this.editModeButton.hidden = !showEdit;

    if (this.playing && !this.gpsMap.open && !this.panelOpen) {
      monitor.begin('physics');
      const driving = this.player.inVehicle && !this.workshop.active;
      const padNitro = this.input.nitroButtonDown(driving, ctrl.speedMs * 3.6);
      this.nitro.update(dt, ctrl, driving && (this.input.isDown('nitro') || padNitro), driving && this.input.value('accel') > 0.05);
      this.thrusters.update(dt, ctrl);
      // o jogador na rua (no carro ou a pé) é obstáculo para o trânsito; dentro da boate, do prédio, do galpão ou no barco, não
      const inside = this.gym.active || this.club.active || this.residence.active || this.garages.active || this.aboard;
      this.traffic.update(dt, this.focus, inside ? null : this.player.inVehicle ? ctrl.state : this.player.body);
      this.#stepPhysics(dt, map);
      this.trailer.update(dt);
      this.freight.update(dt);
      if (bench?.running) bench.afterPhysics();
      if (this.remote.count && !this.garages.stored && !this.social.match.watching) this.remote.collideLocal(ctrl.state, this.vehicles.config);
      this.drift.update(dt, ctrl, this.player.inVehicle && !vehicle.isMotorcycle);
      this.trail.update(dt);
      this.fuel.update(dt, ctrl);
      if (this.keepsPosition && (this.positionTimer = (this.positionTimer ?? SAVE_POSITION_EVERY) - dt) <= 0) {
        this.positionTimer = SAVE_POSITION_EVERY;
        this.#savePosition();
      }
      if (this.player.inVehicle && !this.traveling) {
        const tunnel = map.tunnelAt?.(ctrl.state);
        if (tunnel) this.#enterTunnel(tunnel);
      }
      monitor.end('physics');
      monitor.begin('world');
      if (!this.player.inVehicle && !this.player.inPassengerSeat && !this.aboard && !this.gym.busy && !this.gym.controlling && !this.club.busy && !this.residence.busy
        && !this.garages.busy && !this.garages.seated) {   // tela escura (ou sentado num carro da garagem): parado
        const room = this.gym.active ? this.gym : this.club.active ? this.club : this.residence.active ? this.residence : this.garages.active ? this.garages : null;
        const own = room ? room.farVehicle : this.garages.stored ? this.garages.farVehicle : ctrl.state;   // carro guardado: não está no mundo
        this.player.update(dt, this.input, room ? room.collisionMap : map, own, this.vehicles.config,
          this.cameraController.camera, this.cameraController.mode === CameraMode.COCKPIT);
        if (!room) this.traffic.collideBody(this.player.body), this.race.rivals.collideBody(this.player.body);
        if (this.remote.count && !room) this.remote.collideBody(this.player.body);   // carros parados e pessoas da sala
        if (!room) this.aviation.collide(this.player.body, 0.35);
      }
      this.club.update(dt);
      this.residence.update(dt);
      this.workshop.update(dt);
      this.boating.update(dt);
      this.aviation.update(dt);
      this.fishing.update(dt);
      this.fishShop.update(dt);
      if (!indoors && !this.aviation.active) this.boundary.update(dt);
      ctrl.updateEngine(dt);
      const extra = (this.refuel.filling ? 128 : 0) | (this.#needsTow() ? 256 : 0) | (this.boating.canBoard() ? 512 : 0)
        | (this.boating.active ? 1024 : 0) | (this.boating.landing() ? 2048 : 0);
      const fishKey = (this.fishing.action()?.[1] || '') + this.fishing.state + (this.fishShop.canSell() ? 'vender' : '');
      const home = this.residence.availableAction();
      const clubKey = this.gym.actionsKey() + (this.club.availableAction()?.[0] || '') + (this.workshop.availableAction()?.[0] || '') + (this.workshop.phase || '')
        + (home ? home[0] + home[1] : '') + this.garages.actions().map(a => a[0] + a[1]).join() + (this.dealer.availableAction()?.[0] || this.motoShop.availableAction()?.[0] || '') + (this.guru.availableAction()?.[0] || '') + this.race.actionsKey() + this.social.ui.actionsKey;
      const passengerTarget = !this.player.inVehicle && !this.player.inPassengerSeat && this.mp.inRoom
        ? this.remote.findPassengerTarget(this.player.body)?.id || '' : '';
      this.hud.updateActions((this.player.actionsKey(vehicle, ctrl) | extra | (this.keyLabelsVersion << 12))
        + '|' + this.player.openingKey(vehicle, ctrl) + '|' + fishKey + '|' + clubKey + '|passenger:' + passengerTarget + '|taxi:' + (this.taxi.action() ? 1 : 0) + '|frete:' + (this.freight.action()?.[1] || '') + '|entrega:' + this.delivery.actionKey()
        + '|aviao:' + this.aviation.actionsKey() + '|volante:' + this.wheelController.actionsKey + '|boat:' + this.boating.pilotId + ':' + this.boating.passengers.length, this.availableActionsBuilder);
      const focus = this.focus;
      if (map.gps) map.gps.update(focus, dt), this.hud.setDestination(map.gps);
      if (this.mode === 'offline') this.offlineTaxi.update(dt);
      this.taxi.update(dt);
      this.delivery.update(dt);
      this.race.update(dt);
      this.social.update(dt);
      this.refuel.update(dt);
      map.updateLife?.(dt, this, focus);
      this.skidMarks.update(ctrl.state, map);
      if (this.workshop.active || this.garages.stored) this.tireHeat.reset();
      else {
        this.tireHeat.update(ctrl, dt);
        this.smoke.emitCar(ctrl, this.vehicles.config.tireContacts, ctrl.state, this.tireHeat, this.pavedAt, dt);
      }
      this.hud.setTimerText(map.timerText(now, focus));
      if (map.currentLap !== undefined && map.currentLap !== this.shownLap) this.shownLap = map.currentLap, this.hud.setLap(this.shownLap);
      this.hud.draw(ctrl, map, focus, this.remote, this.fuel, this.nitro);
      this.thrusters.hud(ctrl, this.player.inVehicle);
      this.hud.setDrift(this.drift);
      const a = this.audioContext, cam = this.cameraController.camera.position;
      a.engineLevel = ctrl.engineSound, a.throttle = ctrl.throttle, a.engineOn = ctrl.engineOn, a.skid = this.skidMarks.intensity, a.sound = ctrl.chassis?.sound || this.vehicles.config.sound;
      a.boost = ctrl.boostFrac, a.nitro = ctrl.nitroLevel, a.remoteNitro = this.remote.count ? this.remote.nitroLoudness(cam.x, cam.z) : 0;
      a.jet = this.thrusters.loudness;
      this.audio.update(a);
      if (ctrl.blowOffs !== this.blowOffsHeard) {        // tirou o pé com o turbo cheio
        if (this.blowOffsHeard !== undefined) this.audio.playBlowOff(ctrl.blowOffBar);
        this.blowOffsHeard = ctrl.blowOffs;
      }
      if (ctrl.nitroOn && !this.nitroHeard) this.audio.playNitroStart();
      this.nitroHeard = ctrl.nitroOn;
      this.hud.tick(dt);
    } else if (this.nitro.active) {
      this.nitro.stop();                         // pausa, mapa aberto, menus: o nitro desliga
    }

    if (vehicle) {
      this.thrusters.visuals(vehicle, ctrl, dt);
      vehicle.update(dt, ctrl);
      if (ctrl.nitroLevel > 0.02) this.flames.emit(vehicle, this.vehicles.config.tuning?.exhaust, ctrl.state, ctrl.nitroLevel, dt);
      // 1ª pessoa (a pé ou no carro): a câmera fica na cabeça, então o personagem local só projeta sombra
      const firstPerson = !this.boating.active && this.cameraController.mode === CameraMode.COCKPIT && this.started && !this.paused;
      this.player.setView(firstPerson ? 'shadow' : 'full');
      this.player.tick(dt);
      this.hud.setCarPanel(this.player.inVehicle || !this.started);   // painel do carro só dentro dele
      ctrl.updateIndicators(dt);
      this.hud.setSignals(ctrl);
    }
    if (this.started) {                          // garagens e concessionária: portões, carros expostos, vendedor, vitrine
      this.gym.update(dt);                       // corre também na pausa: a disputa não para para ninguém
      this.garages.update(dt);
      this.dealer.update(dt);
      this.motoShop.update(dt);
      this.guru.update(dt);
      this.aviation.updateScene(dt);
    }
    this.remote.update(dt);
    this.smoke.update(dt, this.cameraController.camera, this.environment.daylight, this.environment.tint);
    this.player.syncPassengerBody();
    // mapa do GPS aberto: redesenha 10x por segundo para os outros jogadores andarem nele
    if (this.gpsMap.open && this.remote.count && (this.gpsRedraw = (this.gpsRedraw || 0) - dt) <= 0) this.gpsRedraw = 0.1, this.gpsMap.draw();
    if (this.mp.inRoom && ctrl) this.mp.sendState(now, this.#netState(ctrl), this.#stateFlags(ctrl));

    const c = this.cameraContext;
    c.menuOpen = !this.playing;
    c.vehicleState = ctrl ? ctrl.state : ORIGIN;
    c.vehicleModel = vehicle ? vehicle.model : null;
    c.cockpitOffset = vehicleConfig(this.vehicleId).cockpitCamera;
    c.onFoot = !this.player.inVehicle && !this.aboard;
    c.flight = this.aviation.active ? this.aviation.cameraContext : null;
    c.forceChase = this.boating.active;           // barco: sempre a câmera de fora, mais afastada
    const watched = this.social.match.watched;    // drift individual: a câmera acompanha quem está na vez
    c.watching = !!watched;
    if (watched) c.vehicleState = watched, c.forceChase = true, c.onFoot = false, c.chaseDistance = undefined, c.chaseLookY = undefined;
    else if (this.boating.active) c.vehicleState = this.boating.state, c.chaseDistance = 13, c.chaseLookY = 1.8;
    else {   // caminhão: câmera mais longe (mais ainda com a carreta engatada)
      const cam = vehicleConfig(this.vehicleId).camera;
      c.chaseDistance = cam && (this.trailer.coupled ? cam.chaseDistanceCoupled : cam.chaseDistance);
      c.chaseLookY = cam?.lookY;
    }
    c.playerBody = this.gym.training ? this.gym.cameraBody : this.player.body;
    c.ceilingRef = c.onFoot ? this.player.body.y : c.vehicleState.groundY;
    c.ceilingAt ||= (x, z) => this.world.map?.ceilingAt?.(x, z, c.ceilingRef) ?? Infinity;
    c.terrainAt ||= (x, z) => this.world.map?.terrain?.heightAt(x, z, c.ceilingRef) ?? 0;   // relevo (0 nos mapas planos)
    c.fpsYaw = this.player.firstPerson.yaw;
    c.fpsPitch = this.player.firstPerson.pitch;
    c.fpsEye = this.player.firstPerson.getCameraPosition(this.player.body);
    this.garages.cameraContext(c);                 // sentado num carro da garagem: a câmera é a dele
    this.gamepadController.updateCamera(dt);
    this.#updateSpeedFx(dt);
    c.fovKick = this.speedFx.fovKick;
    this.cameraController.update(dt, c);
    this.flames.update(dt, this.cameraController.camera, this.renderer.canvas.height);
    if (inGym) this.gym.constrainCamera(this.cameraController.camera);
    else if (inClub) this.club.constrainCamera(this.cameraController.camera);
    else if (inGarage) this.garages.constrainCamera(this.cameraController.camera);
    else this.residence.constrainCamera(this.cameraController.camera);   // dentro do prédio; na garagem, abaixo da laje
    if (this.workshop.active) this.workshop.updateCamera(this.cameraController.camera, dt);
    if (this.trail.open) this.trail.hud.camera(this.cameraController.camera, ctrl.state);   // conquista: gira em volta do carro
    characterManager.update(dt, this.cameraController.camera);   // animações, LOD, mãos no volante
    this.vehicleCustomization.update(dt);
    const focus = watched || this.focus;
    if (!indoors && !this.traveling && !this.covered && this.world.streamer.leapt(focus)) this.#settleHere(focus);
    this.environment.followCamera(this.cameraController.camera, dt);
    if (!indoors && !this.covered) map.updateView?.(this.cameraController.camera, focus);   // na boate e no prédio a cidade não é desenhada
    updateCityLight(map?.lamps ?? null, focus, this.environment, dt);
    this.#updateCabinLight(dt);
    this.lighting.follow(focus.x, focus.z, map?.terrain?.heightAt(focus.x, focus.z, focus.groundY ?? focus.y) ?? 0);
    this.remote.updateLabels(this.playing && !this.gpsMap.open && (!indoors || inGym));
    if (this.playing && !this.gpsMap.open && !this.panelOpen) monitor.end('world');
    if (map.tunnels && this.player.inVehicle && this.playing && !indoors) this.world.streamer.watch(dt, map, ctrl.state);
    this.world.tick(performance.now() - began, dt * 1000);
    monitor.begin('render');
    const studio = this.aviation.shop.studio || this.motoShop.studio;       // loja de aviões aberta: o estúdio no lugar do mundo
    if (this.covered) { /* a tela da viagem tapa tudo: a montagem do outro mapa fica com a GPU inteira */ }
    else if (studio) studio.render(this.renderer.renderer);
    else inGym && this.gym.beforeRender(this.cameraController.camera), this.renderer.render(inGym ? this.gym.scene : inClub ? this.club.scene : inHome ? this.residence.scene : inGarage ? this.garages.scene : this.scene, this.cameraController.camera);
    monitor.end('render');
    monitor.frameEnd();
    bench?.endFrame();
  }

  #saveRadio() {
    this.settings.radioStation = this.music.station;
    this.settings.radioSong = this.music.song;
    this.menu.refresh();
    this.saveSettings();
  }

  /** Tecla do rádio: passa para a estação seguinte. */
  nextStation() {
    const ids = Object.keys(RADIO_STATIONS), id = ids[(ids.indexOf(this.music.station) + 1) % ids.length];
    this.hud.message('📻 ' + (id === 'off' ? 'Rádio desligado' : RADIO_STATIONS[id]), 2.5);
    this.music.setStation(id);                  // com música tocando, o nome dela substitui este aviso
    this.#saveRadio();
  }

  nextSong() {
    if (this.music.silent) return this.hud.message(this.music.station === 'off' ? '📻 Rádio desligado' : '📻 Rádio sem volume', 2.5);
    this.music.next();
    this.#saveRadio();
  }

  /** Rádio: nas pistas e dentro do carro; na boate, no prédio ou num galpão, silêncio. */
  #updateMusic(dt) {
    const f = this.focus, indoors = this.gym.active || this.club.active || this.residence.active || this.garages.active;
    const place = indoors || this.traveling ? null : musicAt(this.world.map, f.x, f.z, this.music.place);
    const inCar = !indoors && (this.player.inVehicle || this.player.inPassengerSeat);
    this.music.update(dt, place, inCar, this.playing && !document.hidden);
  }

  /**
   * Efeitos de velocidade da câmera: pela velocidade do carro em que você está (dirigindo ou de carona) e
   * pelo nitro dele. A pé, no barco, na oficina e nos menus, voltam suavemente a zero.
   */
  #updateSpeedFx(dt) {
    let kmh = 0, nitro = 0, vx = 0, vz = 0;
    if (this.playing && !this.workshop.active && !this.aboard) {
      if (this.player.inVehicle) {
        const ctrl = this.controller, s = ctrl.state;
        kmh = ctrl.speedMs * 3.6, nitro = ctrl.nitroLevel, vx = s.vx, vz = s.vz;
      } else if (this.player.inPassengerSeat) {
        const p = this.remote.players.get(this.player.passengerDriverId);
        if (p) {
          const s = p.proxy.state;
          kmh = Math.abs(s.vf) * 3.6, nitro = p.nitroLevel, vx = Math.sin(s.h) * s.vf, vz = Math.cos(s.h) * s.vf;
        }
      }
    }
    this.speedFx.update(dt, kmh, nitro, this.cameraController.camera, vx, vz);
  }

  /** Física em passos fixos (~8,5 ms) para ficar estável em qualquer taxa de quadros. */
  #stepPhysics(dt, map) {
    if (this.workshop.active) return;           // na oficina o carro é movido pela própria oficina
    if (this.garages.stored) return;            // carro guardado num galpão: fora do mundo
    const ctrl = this.controller, input = this.input, driving = this.player.inVehicle, inp = this.physicsInput;
    const held = this.race.frozen || this.trail.phase === 'count' || this.freight.holding || this.social.match.hold;               // no grid até o "VAI": pode acelerar parado (giro), mas não sai
    inp.accel = driving ? input.value('accel') : 0;      // com o motor desligado a física ignora os pedais de torque
    inp.brake = driving ? input.value('brake') : 0;
    inp.handbrake = !driving || held || input.isDown('hb');
    // teclado e botões ◀ ▶ da tela de toque (o analógico do controle entra com a sensibilidade dele)
    const keyboardSteer = (input.held('right') ? 1 : 0) - (input.held('left') ? 1 : 0);
    const wheel = driving && input.wheel.active && input.wheel.out.hasSteer ? input.wheel : null;
    inp.steer = driving
      ? Math.max(-1, Math.min(1, keyboardSteer + input.axis('leftX') * this.settings.gamepadSteeringSensitivity + (wheel ? wheel.out.steer : 0)))
      : 0;
    // volante: esterço direto, sem o filtro do teclado; a influência da velocidade e a ajuda vêm do perfil
    inp.steerDirect = !!wheel && input.wheel.steering(input.source, keyboardSteer);
    inp.digitalPedal = input.source === 'keyboard' && !(wheel && wheel.out.throttle > 0);      // tecla e botão da tela: o pedal afunda aos poucos no modo drift
    // com o volante a ré é uma marcha escolhida pelo jogador, mesmo no câmbio automático (nada de freio = ré)
    inp.manualReverse = driving && input.wheel.active && input.source === 'wheel';
    if (wheel) {
      const t = wheel.profile.tuning;
      inp.speedSens = t.speedSensitivity, inp.assist = t.assist, inp.steerMax = t.steerLockDeg * Math.PI / 180, inp.smoothing = t.smoothing;
    }
    const steps = Math.ceil(dt / GAME.physicsStep);
    const st = ctrl.state;
    for (let i = 0; i < steps; i++) {
      const px = st.x, pz = st.z, ph = st.h;
      PhysicsSystem.step(ctrl, inp, map, dt / steps);
      if (driving) this.traffic.collideVehicle(st, this.vehicles.config);
      if (driving) this.aviation.collide(st, 1.3);
      this.race.collide(st, this.vehicles.config.bodyHalfSize);
      if (held) st.vx = st.vz = st.vf = st.r = 0;
      // proteção: um contato inválido (NaN) nunca leva o carro, e a câmera junto, para fora do mundo (tela preta)
      if (!Number.isFinite(st.x + st.z + st.h + st.vx + st.vz + st.r)) st.x = px, st.z = pz, st.h = ph, st.vx = st.vz = st.vf = st.r = 0;
    }
  }
}

const ORIGIN = { x: 0, z: 0, h: 0, vx: 0, vz: 0 };
const TOUCH_LOOK = 0.0055;   // rad por pixel arrastado: um arrasto de ~300 px (um terço da tela) gira uns 90°
