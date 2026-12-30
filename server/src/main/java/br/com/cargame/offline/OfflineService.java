package br.com.cargame.offline;

import br.com.cargame.auth.SavedPosition;
import br.com.cargame.auth.UserAccount;
import br.com.cargame.auth.UserAccountRepository;
import br.com.cargame.common.ApiException;
import br.com.cargame.common.Retry;
import br.com.cargame.config.GameProperties;
import br.com.cargame.delivery.DeliveryRules;
import br.com.cargame.delivery.DeliveryService;
import br.com.cargame.freight.FreightRules;
import br.com.cargame.freight.FreightService;
import br.com.cargame.freight.SavedTrailer;
import br.com.cargame.freight.TrailerController;
import br.com.cargame.fuel.FuelService;
import br.com.cargame.garage.GarageService;
import br.com.cargame.garage.OwnedCar;
import br.com.cargame.garage.ProfileService;
import br.com.cargame.position.PositionController;
import br.com.cargame.position.PositionService;
import br.com.cargame.race.RaceCatalog;
import br.com.cargame.race.RaceService;
import br.com.cargame.score.DriftService;
import br.com.cargame.taxi.TaxiRules;
import br.com.cargame.taxi.TaxiService;
import br.com.cargame.taxi.TaxiSpots;
import br.com.cargame.trail.TrailRun;
import br.com.cargame.trail.TrailService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * Conta jogada sem internet. O aparelho guarda uma cópia da conta (Copy) e uma fila numerada do que o jogador fez; com
 * internet, a fila chega aqui e cada atividade é refeita na ordem, com as mesmas regras e limites do jogo online, na hora em
 * que aconteceu. Quem calcula moedas, XP e prazos continua sendo o servidor: a fila diz o que foi feito, nunca quanto vale.
 *
 * O relógio do aparelho pode estar errado: a hora de cada atividade é contada para trás a partir da chegada da fila e nunca
 * sai do intervalo entre a última sincronização e agora, sempre em ordem. Assim ninguém recebe por mais tempo do que passou.
 *
 * Tudo é aplicado numa conta em memória e gravado de uma vez, junto com o número da última atividade (OfflinePass): se a
 * resposta se perder e a fila vier de novo, o que já entrou é ignorado.
 */
@Service
public class OfflineService {
    private static final Logger log = LoggerFactory.getLogger(OfflineService.class);
    static final int MAX_DEVICES = 6, MAX_ENTRIES = 500;
    /** Folga entre atividades seguidas: o relógio do aparelho é lido em milissegundos e as medidas são arredondadas. */
    private static final Duration SLACK = Duration.ofSeconds(2);
    /** Os rivais são sorteados no aparelho: diferença aceita entre as contas dele e as daqui. */
    private static final double NPC_TOLERANCE = 0.02;
    private static final int NPCS = 5;

    private final UserAccountRepository users;
    private final ProfileService profiles;
    private final DriftService drifts;
    private final TaxiService taxis;
    private final TaxiSpots spots;
    private final RaceService races;
    private final FreightService freights;
    private final DeliveryService deliveries;
    private final TrailService trail;
    private final FuelService fuel;
    private final GarageService garage;
    private final PositionService positions;
    private final GameProperties props;
    private final ObjectMapper json;
    private Clock clock = Clock.systemUTC();

    public OfflineService(UserAccountRepository users, ProfileService profiles, DriftService drifts, TaxiService taxis, TaxiSpots spots,
                          RaceService races, FreightService freights, DeliveryService deliveries, TrailService trail, FuelService fuel,
                          GarageService garage, PositionService positions, GameProperties props, ObjectMapper json) {
        this.users = users;
        this.profiles = profiles;
        this.drifts = drifts;
        this.taxis = taxis;
        this.spots = spots;
        this.races = races;
        this.freights = freights;
        this.deliveries = deliveries;
        this.trail = trail;
        this.fuel = fuel;
        this.garage = garage;
        this.positions = positions;
        this.props = props;
        this.json = json;
    }

    /** Relógio do serviço (os testes avançam o tempo). */
    public void setClock(Clock clock) { this.clock = clock; }

    /** Números de que o jogo precisa para calcular os ganhos sem o servidor. */
    public record Rules(double coinsPerPoint, int maxDriftSeconds, int maxDriftPointsPerSecond, double fuelPricePerLiter, double courtesyLiters,
                        GameProperties.Taxi taxi) {}

    /** Cópia da conta para o aparelho. seq: a última atividade da fila dele que já está na conta. */
    public record Copy(long seq, long serverNow, ProfileService.Profile profile, TaxiService.Career taxi, DeliveryService.State delivery,
                       FreightService.Active freight, RaceService.Records races, Rules rules) {}

    /** Fila do aparelho. now: o relógio dele ao enviar; cada item: { seq, at, k: tipo, ... }. */
    public record Queue(String device, long now, List<JsonNode> entries) {}

    public record Refused(long seq, String kind, String message) {}

    /** coins: quanto a conta mudou com esta fila. */
    public record Synced(int applied, long coins, List<Refused> refused, Copy copy) {}

    public Copy pass(String userId, String device, boolean renew) {
        checkDevice(device);
        profiles.account(userId);                          // contas antigas ganham aqui o formato novo
        UserAccount saved = Retry.onConflict(() -> {
            UserAccount u = user(userId);
            Instant now = clock.instant();
            OfflinePass pass = find(u, device);
            if (pass == null) {
                List<OfflinePass> all = u.getOfflinePasses();
                while (all.size() >= MAX_DEVICES) all.remove(all.stream().min(Comparator.comparing(OfflinePass::getSeenAt)).orElseThrow());
                all.add(new OfflinePass(device, now));
            } else {
                pass.setSeenAt(now);
                if (renew) pass.renew(now);
            }
            return users.save(u);
        });
        return copy(saved, device);
    }

    public Synced sync(String userId, Queue queue) {
        checkDevice(queue.device());
        List<JsonNode> entries = queue.entries() == null ? List.of() : queue.entries();
        if (entries.size() > MAX_ENTRIES) throw ApiException.badRequest("offline_queue", "Fila grande demais: envie em partes.");
        profiles.account(userId);
        Replay done = Retry.onConflict(() -> {
            Replay r = new Replay(user(userId), queue);
            r.run(entries);
            r.user = users.save(r.user);                   // tudo de uma vez, com o número da última atividade (@Version)
            return r;
        });
        for (RaceService.Settlement s : done.raced) races.record(done.user, s, 0);
        if (!done.refused.isEmpty()) log.info("Fila offline: {} atividades recusadas de {}: {}", done.refused.size(), entries.size(), done.refused);
        return new Synced(done.applied, done.user.getCoins() - done.coinsBefore, done.refused, copy(done.user, queue.device()));
    }

    private Copy copy(UserAccount u, String device) {
        GameProperties.Economy e = props.economy();
        return new Copy(find(u, device).getLastSeq(), clock.instant().toEpochMilli(), profiles.profile(u), taxis.career(u), deliveries.state(u, null),
                freights.active(u), races.records(u.getId()), new Rules(e.coinsPerPoint(), e.maxDriftSeconds(), e.maxDriftPointsPerSecond(),
                props.fuel().pricePerLiter(), props.fuel().courtesyLiters(), props.taxi()));
    }

    private UserAccount user(String id) {
        return users.findById(id).orElseThrow(() -> ApiException.unauthorized("Sessão inválida."));
    }

    private static OfflinePass find(UserAccount u, String device) {
        return u.getOfflinePasses().stream().filter(p -> p.getDevice().equals(device)).findFirst().orElse(null);
    }

    private static void checkDevice(String device) {
        if (device == null || !device.matches("[A-Za-z0-9-]{8,64}")) throw ApiException.badRequest("offline_device", "Aparelho inválido.");
    }

    /** Uma fila sendo refeita na conta. */
    private final class Replay {
        UserAccount user;
        final OfflinePass pass;
        final Instant now = clock.instant();
        final long deviceNow, coinsBefore;
        final List<Refused> refused = new ArrayList<>();
        final List<RaceService.Settlement> raced = new ArrayList<>();
        int applied;

        Replay(UserAccount user, Queue queue) {
            this.user = user;
            this.pass = find(user, queue.device());
            if (pass == null) throw ApiException.conflict("offline_pass", "Este aparelho não está mais autorizado a jogar sem internet nesta conta.");
            this.deviceNow = queue.now();
            this.coinsBefore = user.getCoins();
        }

        void run(List<JsonNode> entries) {
            pass.setSeenAt(now);
            for (JsonNode e : entries) {
                long seq = e.path("seq").asLong(0);
                if (seq <= pass.getLastSeq()) continue;    // já entrou numa fila anterior
                Instant at = when(e.path("at").asLong(deviceNow));
                String kind = e.path("k").asText("");
                try {
                    apply(kind, e, at);
                    applied++;
                } catch (ApiException x) {
                    refused.add(new Refused(seq, kind, x.getMessage()));
                } catch (RuntimeException x) {             // item que não dá para ler: não pode prender o resto da fila
                    refused.add(new Refused(seq, kind, "Atividade inválida."));
                }
                pass.advance(seq, at);
            }
        }

        private Instant when(long deviceTime) {
            Instant at = now.minusMillis(Math.max(0, Math.min(deviceNow - deviceTime, Duration.ofDays(3650).toMillis())));
            return at.isBefore(pass.getFrom()) ? pass.getFrom() : at;
        }

        private void apply(String kind, JsonNode e, Instant at) {
            switch (kind) {
                case "drift" -> {
                    // live: jogando online com a conexão caída; o pedido pode ter chegado sem a resposta voltar (não paga duas vezes)
                    Instant previous = e.path("live").asBoolean() ? user.getLastDriftBankAt() : pass.getDriftUntil();
                    drifts.bank(user, e.path("points").asLong(), e.path("durationMs").asLong(), previous, at);
                    pass.setDriftUntil(at);
                    if (user.getLastDriftBankAt() == null || user.getLastDriftBankAt().isBefore(at)) user.setLastDriftBankAt(at);
                }
                case "taxi" -> taxi(e, at);
                case "race" -> race(e, at);
                case "freight-accept" -> freights.accept(user, read(e, "contract", FreightRules.Contract.class), at);
                case "freight-deliver" -> freights.deliver(user, text(e, "id"), e.path("stop").asInt(-1), at);
                case "freight-abandon" -> freights.abandon(user, text(e, "id"));
                case "delivery-accept" -> {
                    DeliveryRules.Order order = read(e, "order", DeliveryRules.Order.class);
                    // a lista muda pelo relógio do aparelho, que pode estar errado: a rodada é a que o pedido diz (o id não se repete)
                    deliveries.accept(user, order, at, order.cycle() * 1000L * deliveries.rules().table().cycleSeconds());
                }
                case "delivery-pickup" -> deliveries.pickup(user, text(e, "id"), at);
                case "delivery-deliver" -> deliveries.deliver(user, text(e, "id"), e.path("impacts").asInt(0), at);
                case "delivery-cancel" -> deliveries.cancel(user, text(e, "id"));
                case "trail-start" -> trail.start(user, e.path("level").asInt(), at);
                case "trail-finish" -> {
                    TrailRun run = user.getTrailRun();     // o id da largada nasceu aqui, não no aparelho
                    TrailService.Report r = read(e, "report", TrailService.Report.class);
                    trail.finish(user, new TrailService.Report(run == null ? null : run.id(), r.points(), r.single(), r.combo(), r.drifts(), r.hold(),
                            r.angleSecs(), r.speedSecs(), r.crashes()), at);
                }
                case "skin" -> trail.applySkin(user, text(e, "carId"), text(e, "skin"));
                case "fuel" -> fuel.report(user, text(e, "carId"), number(e, "liters"), number(e, "odometerKm"));
                case "refill" -> fuel.refill(user, text(e, "carId"), e.path("currentLiters").asDouble(-1), e.path("liters").asDouble(0));
                case "nitro" -> nitro(e);
                case "select" -> garage.select(user, text(e, "carId"), text(e, "garage"));
                case "store" -> garage.store(user, text(e, "garage"));
                case "position" -> {
                    PositionController.PositionRequest p = read(e, "position", PositionController.PositionRequest.class);
                    SavedPosition saved = positions.check(p.map(), p.carX(), p.carZ(), p.carH(), p.onFoot(), p.x(), p.z(), p.h(), at);
                    if (user.getLastPosition() == null || !user.getLastPosition().savedAt().isAfter(at)) user.setLastPosition(saved);
                }
                case "trailer" -> {
                    SavedTrailer saved = TrailerController.check(read(e, "trailer", TrailerController.TrailerRequest.class), at);
                    if (user.getSavedTrailer() == null || !user.getSavedTrailer().savedAt().isAfter(at)) user.setSavedTrailer(saved);
                }
                default -> throw ApiException.badRequest("offline_kind", "Atividade desconhecida.");
            }
        }

        /** Corrida ou táxi de `millis` que terminou em `at`: precisa caber depois da anterior. */
        private void occupy(long millis, Instant at) {
            if (at.minusMillis(millis).isBefore(pass.getWorkUntil().minus(SLACK)))
                throw ApiException.badRequest("offline_time", "Não houve tempo para esta corrida desde a anterior.");
        }

        /** Táxi com passageiro NPC: os pontos são do catálogo; a distância em linha reta e a tarifa são calculadas aqui. */
        private void taxi(JsonNode e, Instant at) {
            List<TaxiSpots.Spot> all = spots.all(text(e, "map"));
            TaxiSpots.Spot from = spot(all, e.path("from").asInt(-1)), to = spot(all, e.path("to").asInt(-1));
            TaxiRules rules = taxis.rules();
            double straight = Math.hypot(to.rx() - from.x(), to.rz() - from.z()), planned = rules.plannedMeters(straight), traveled = e.path("meters").asDouble(0);
            if (planned > props.taxi().maxRideMeters()) throw ApiException.badRequest("invalid_ride", "Distância da corrida inválida.");
            if (!(traveled >= straight * 0.8 - 30)) throw ApiException.badRequest("invalid_ride", "Corrida inválida: a distância percorrida não confere.");
            long seconds = Math.max(1, e.path("seconds").asLong(0));
            occupy(seconds * 1000, at);
            double billable = Math.max(straight, Math.min(traveled, planned * 1.35));
            taxis.settle(user, new TaxiService.Settlement(rideId(e), user.getId(), null, "npc", billable, planned, seconds,
                    rules.levelFor(user.getTaxiXp())), at);
            pass.setWorkUntil(at);
        }

        private TaxiSpots.Spot spot(List<TaxiSpots.Spot> all, int id) {
            return all.stream().filter(s -> s.id() == id).findFirst()
                    .orElseThrow(() -> ApiException.badRequest("invalid_ride", "Ponto de táxi desconhecido."));
        }

        /** Corrida de rua contra NPCs: os tempos dos checkpoints são conferidos como na sala (RoomRace). */
        private void race(JsonNode e, Instant at) {
            GameProperties.Race cfg = props.race();
            RaceCatalog.Race race = races.catalog().find(text(e, "race")).orElseThrow(() -> ApiException.badRequest("unknown_race", "Corrida desconhecida."));
            if (race.friends()) throw ApiException.badRequest("unknown_race", "Corrida desconhecida.");
            OwnedCar car = user.car(user.getSelectedCar()).orElseThrow(() -> ApiException.badRequest("no_car", "Você não está usando nenhum veículo."));
            if (car.isMotorcycle()) throw ApiException.badRequest("car_only", "As corridas são só de carro.");
            long[] times = longs(e.path("times"));
            if (times.length != race.totalCheckpoints()) throw ApiException.badRequest("invalid_race", "Faltam checkpoints na corrida.");
            for (int k = 0; k < times.length; k++) {
                double[][] cps = race.checkpoints();
                double[] cp = cps[k % cps.length], prev = k == 0 ? race.start() : cps[(k - 1) % cps.length];
                double seconds = (times[k] - (k == 0 ? 0 : times[k - 1])) / 1000.0;
                if (Math.hypot(cp[0] - prev[0], cp[1] - prev[1]) / Math.max(0.05, seconds) > cfg.maxCheckpointSpeed())
                    throw ApiException.badRequest("invalid_race", "Tempo impossível entre os checkpoints.");
            }
            long ms = times[times.length - 1], score = race.drift() ? Math.max(0, e.path("score").asLong(0)) : 0;
            if (ms < race.parFor(car.getCarId()) * cfg.minParFactor() * 1000) throw ApiException.badRequest("invalid_race", "Tempo de corrida impossível.");
            if (score > ms / 1000.0 * props.economy().maxDriftPointsPerSecond()) throw ApiException.badRequest("invalid_race", "Pontuação de drift inválida.");
            occupy(ms, at);
            int place = race.npcs() ? place(race, car, ms, longs(e.path("npcs"))) : 1;
            int prize = race.prizeFor(race.npcs() ? place : race.medal(car.getCarId(), ms, score));
            RaceService.Settlement s = new RaceService.Settlement(rideId(e), user.getId(), race.id(), car.getCarId(), ms, place, prize, true, score);
            races.pay(user, s);
            raced.add(s);
            pass.setWorkUntil(at);
        }

        /** Colocação contra os rivais sorteados no aparelho, cada um dentro do ritmo que ele poderia ter (RoomRace.launch). */
        private int place(RaceCatalog.Race race, OwnedCar car, long ms, long[] npcs) {
            GameProperties.Race cfg = props.race();
            var classes = races.catalog().classes();
            double par = classes.rivalPar(race, car.getCarId(), classes.note(ProfileService.look(car))) * 1000, span = cfg.npcPaceMax() - cfg.npcPaceMin();
            int place = 1;
            for (int j = 0; j < NPCS; j++) {
                double low = par * (cfg.npcPaceMin() + span * (j + 0.15) / NPCS) * (1 - NPC_TOLERANCE);
                double high = par * (cfg.npcPaceMin() + span * (j + 0.85) / NPCS) * (1 + NPC_TOLERANCE);
                double finish = j < npcs.length ? Math.max(low, Math.min(high, npcs[j])) : low;
                if (finish < ms) place++;
            }
            return place;
        }

        private void nitro(JsonNode e) {
            OwnedCar car = user.car(text(e, "carId")).orElseThrow(() -> ApiException.badRequest("not_owned", "Você não tem esse carro."));
            double left = e.path("charge").asDouble(-1);
            if (left < 0) throw ApiException.badRequest("invalid_nitro", "Carga de nitro inválida.");
            if (car.isNitroKit() && left < car.nitroCharge()) car.setNitro(Math.round(left * 1000) / 1000.0);   // só desce
        }

        private String rideId(JsonNode e) { return "off-" + pass.getDevice() + "-" + e.path("seq").asLong(); }
    }

    private static String text(JsonNode e, String field) {
        JsonNode v = e.get(field);
        return v == null || v.isNull() ? null : v.asText();
    }

    private static Double number(JsonNode e, String field) {
        JsonNode v = e.get(field);
        return v == null || !v.isNumber() ? null : v.asDouble();
    }

    private static long[] longs(JsonNode list) {
        long[] out = new long[Math.min(list.size(), 1000)];
        for (int i = 0; i < out.length; i++) out[i] = list.get(i).asLong(-1);
        return out;
    }

    private <T> T read(JsonNode e, String field, Class<T> type) {
        JsonNode v = e.get(field);
        if (v == null || !v.isObject()) throw new IllegalArgumentException(field);
        try {
            return json.treeToValue(v, type);
        } catch (com.fasterxml.jackson.core.JsonProcessingException x) {
            throw new IllegalArgumentException(x);
        }
    }
}
