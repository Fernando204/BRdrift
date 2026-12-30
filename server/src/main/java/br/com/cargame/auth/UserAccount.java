package br.com.cargame.auth;

import br.com.cargame.aviation.OwnedAircraft;
import br.com.cargame.delivery.ActiveDelivery;
import br.com.cargame.delivery.DeliveryCareer;
import br.com.cargame.fish.CaughtFish;
import br.com.cargame.fish.FishBite;
import br.com.cargame.freight.ActiveFreight;
import br.com.cargame.freight.SavedTrailer;
import br.com.cargame.garage.OwnedCar;
import br.com.cargame.offline.OfflinePass;
import br.com.cargame.taxi.TaxiRideRecord;
import br.com.cargame.trail.TrailRun;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.data.annotation.Id;
import org.springframework.data.annotation.Version;
import org.springframework.data.mongodb.core.index.Indexed;
import org.springframework.data.mongodb.core.mapping.Document;

/**
 * Conta do jogador (coleção "users"): credenciais, moedas, recordes e a garagem.
 * Os carros ficam dentro do próprio documento, então comprar, pintar ou mexer na suspensão
 * grava um único documento de uma vez (atômico no MongoDB, sem transação).
 */
@Document("users")
public class UserAccount {
    @Id
    private String id;

    /** Nome como o jogador digitou (exibido). */
    private String username;

    /** Nome em minúsculas, com índice único: "Fulano" e "fulano" não coexistem. */
    @Indexed(unique = true)
    private String usernameKey;

    private String passwordHash;
    private Instant passwordChangedAt;

    /**
     * E-mail confirmado. Contas antigas (só usuário e senha) não têm estes campos no banco: null quer dizer "sem e-mail".
     * emailKey é o endereço em minúsculas, com índice único e esparso (quem não tem o campo não entra no índice).
     */
    private String email;
    @Indexed(unique = true, sparse = true)
    private String emailKey;
    private Instant emailVerifiedAt;
    /** Endereço informado e ainda não confirmado. Não é único: só quem abrir o link do e-mail fica com o endereço. */
    private String pendingEmail;
    @Indexed(sparse = true)
    private String pendingEmailKey;
    /** Conta criada com e-mail: entra pelo e-mail e só depois de confirmar. false (ou ausente): conta antiga. */
    private boolean emailSignup;

    private long coins;
    private String selectedCar;

    @Indexed
    private long bestDrift;
    private long totalDriftPoints;
    private Instant lastDriftBankAt;
    private long taxiRides;
    private long taxiCoins;
    private Instant lastTaxiAt;
    /** Carreira de taxista: XP acumulado, distância e tempo transportando passageiros, melhor corrida e histórico. */
    private long taxiXp;
    private long taxiMeters;
    private long taxiSeconds;
    private long taxiBestRideXp;
    private String lastTaxiRideId;
    private List<TaxiRideRecord> taxiHistory = new ArrayList<>();
    /** Corridas de rua: concluídas, vitórias, pódios, moedas ganhas e a última paga (id do evento: paga uma vez só). */
    private long raceFinishes;
    private long raceWins;
    private long racePodiums;
    private long raceCoins;
    private String lastRaceEventId;
    /** Transporte de cargas: o contrato em andamento (null: nenhum) e o que já entregou. */
    private ActiveFreight freightActive;
    /** Onde a carreta ficou (null: nunca saiu do lugar de origem, engatada). */
    private SavedTrailer savedTrailer;
    private long freightDeliveries;
    private long freightTons;
    private long freightCoins;
    /** Entregas de comida: carreira de entregador e o pedido em andamento (ver delivery/DeliveryService). */
    private DeliveryCareer delivery;
    private ActiveDelivery deliveryActive;
    /** Onde estava no modo online ao sair (null: nunca jogou online). */
    private SavedPosition lastPosition;
    /** Caixa térmica: peixes pescados ainda não vendidos (limite em game.fishing.box-size). */
    private List<CaughtFish> fishBox = new ArrayList<>();
    /** Linha na água (peixe sorteado ao lançar); null: nada na linha. */
    private FishBite fishBite;
    private Instant lastCastAt;
    /** Trilha do Guru do Drift: último nível concluído, melhor pontuação de cada um, skins exclusivas ganhas e o desafio em andamento. */
    private int trailLevel;
    private Map<String, Long> trailBest = new LinkedHashMap<>();
    private List<String> skins = new ArrayList<>();
    private TrailRun trailRun;
    private Instant createdAt = Instant.now();
    /** ID público (social/PlayerIds): sorteado uma vez, único e sem rota para trocar. */
    @Indexed(unique = true, sparse = true)
    private String playerId;
    private Instant lastSeenAt;

    /** Carros do jogador, na ordem em que foram conseguidos (cada um guardado numa das garagens). */
    private List<OwnedCar> cars = new ArrayList<>();

    /** Garagens do jogador (ids de catalog.json); null em contas antigas: recebem as iniciais ao carregar o perfil. */
    private List<String> garages;

    /** Aviação: aviões, hangares comprados (ninguém começa com nenhum) e o avião que está fora do hangar (null: nenhum). */
    private List<OwnedAircraft> aircraft = new ArrayList<>();
    private List<String> hangars = new ArrayList<>();
    private String aircraftOut;

    /** Concessionária: ciclo (dia do jogo) das compras abaixo e as vagas da vitrine já compradas nele. */
    private long dealerCycle;
    private List<Integer> dealerBought = new ArrayList<>();

    /** Aparelhos que podem jogar nesta conta sem internet e até onde o que jogaram já entrou nela (OfflineService). */
    private List<OfflinePass> offlinePasses = new ArrayList<>();

    /** Bloqueio otimista: duas compras simultâneas não gastam o mesmo saldo. */
    @Version
    private Long version;

    protected UserAccount() {}

    public UserAccount(String username, String passwordHash) {
        this.username = username;
        this.usernameKey = username.toLowerCase();
        this.passwordHash = passwordHash;
    }

    /** Conta nova: nasce com o e-mail por confirmar. */
    public static UserAccount withEmail(String username, String passwordHash, String email) {
        UserAccount u = new UserAccount(username, passwordHash);
        u.emailSignup = true;
        u.setPendingEmail(email);
        return u;
    }

    public String getId() { return id; }
    public String getUsername() { return username; }
    public String getPlayerId() { return playerId; }
    /** Só vale na primeira vez: depois de sorteado, o ID não muda. */
    public void assignPlayerId(String id) { if (playerId == null) playerId = id; }
    public Instant getLastSeenAt() { return lastSeenAt; }
    public Instant getCreatedAt() { return createdAt; }
    public String getPasswordHash() { return passwordHash; }
    public void changePassword(String hash) { this.passwordHash = hash; this.passwordChangedAt = Instant.now(); }
    public Instant getPasswordChangedAt() { return passwordChangedAt; }
    public String getEmail() { return email; }
    public String getEmailKey() { return emailKey; }
    public Instant getEmailVerifiedAt() { return emailVerifiedAt; }
    public String getPendingEmail() { return pendingEmail; }
    public String getPendingEmailKey() { return pendingEmailKey; }
    public boolean isEmailSignup() { return emailSignup; }
    /** Conta nova que ainda não abriu o link do e-mail: não entra no jogo. */
    public boolean awaitingConfirmation() { return emailSignup && emailKey == null; }

    public void setPendingEmail(String address) {
        this.pendingEmail = address;
        this.pendingEmailKey = address == null ? null : EmailAddress.key(address);
    }

    public void confirmEmail(String address) {
        this.email = address;
        this.emailKey = EmailAddress.key(address);
        this.emailVerifiedAt = Instant.now();
        setPendingEmail(null);
    }

    /** "verified", "pending" (falta abrir o link) ou "none" (conta antiga sem e-mail). */
    public String emailStatus() { return emailKey != null ? "verified" : pendingEmailKey != null ? "pending" : "none"; }
    public long getCoins() { return coins; }
    public void setCoins(long coins) { this.coins = coins; }
    public String getSelectedCar() { return selectedCar; }
    public void setSelectedCar(String selectedCar) { this.selectedCar = selectedCar; }
    public long getBestDrift() { return bestDrift; }
    public void setBestDrift(long bestDrift) { this.bestDrift = bestDrift; }
    public long getTotalDriftPoints() { return totalDriftPoints; }
    public void setTotalDriftPoints(long totalDriftPoints) { this.totalDriftPoints = totalDriftPoints; }
    public Instant getLastDriftBankAt() { return lastDriftBankAt; }
    public void setLastDriftBankAt(Instant lastDriftBankAt) { this.lastDriftBankAt = lastDriftBankAt; }
    public long getTaxiRides() { return taxiRides; }
    public void setTaxiRides(long taxiRides) { this.taxiRides = taxiRides; }
    public long getTaxiCoins() { return taxiCoins; }
    public void setTaxiCoins(long taxiCoins) { this.taxiCoins = taxiCoins; }
    public Instant getLastTaxiAt() { return lastTaxiAt; }
    public void setLastTaxiAt(Instant lastTaxiAt) { this.lastTaxiAt = lastTaxiAt; }
    public long getTaxiXp() { return taxiXp; }
    public void setTaxiXp(long v) { this.taxiXp = v; }
    public long getTaxiMeters() { return taxiMeters; }
    public void setTaxiMeters(long v) { this.taxiMeters = v; }
    public long getTaxiSeconds() { return taxiSeconds; }
    public void setTaxiSeconds(long v) { this.taxiSeconds = v; }
    public long getTaxiBestRideXp() { return taxiBestRideXp; }
    public void setTaxiBestRideXp(long v) { this.taxiBestRideXp = v; }
    public String getLastTaxiRideId() { return lastTaxiRideId; }
    public void setLastTaxiRideId(String v) { this.lastTaxiRideId = v; }
    public long getRaceFinishes() { return raceFinishes; }
    public void setRaceFinishes(long v) { this.raceFinishes = v; }
    public long getRaceWins() { return raceWins; }
    public void setRaceWins(long v) { this.raceWins = v; }
    public long getRacePodiums() { return racePodiums; }
    public void setRacePodiums(long v) { this.racePodiums = v; }
    public long getRaceCoins() { return raceCoins; }
    public void setRaceCoins(long v) { this.raceCoins = v; }
    public String getLastRaceEventId() { return lastRaceEventId; }
    public void setLastRaceEventId(String v) { this.lastRaceEventId = v; }
    public List<TaxiRideRecord> getTaxiHistory() { return taxiHistory == null ? (taxiHistory = new ArrayList<>()) : taxiHistory; }
    public SavedPosition getLastPosition() { return lastPosition; }
    public void setLastPosition(SavedPosition lastPosition) { this.lastPosition = lastPosition; }
    public SavedTrailer getSavedTrailer() { return savedTrailer; }
    public void setSavedTrailer(SavedTrailer t) { this.savedTrailer = t; }
    public ActiveFreight getFreightActive() { return freightActive; }
    public void setFreightActive(ActiveFreight f) { this.freightActive = f; }
    public long getFreightDeliveries() { return freightDeliveries; }
    public long getFreightTons() { return freightTons; }
    public long getFreightCoins() { return freightCoins; }
    public void addFreightDelivery(long tons, long coins) { freightDeliveries++; freightTons += tons; freightCoins += coins; }
    public DeliveryCareer getDelivery() { return delivery; }
    public void setDelivery(DeliveryCareer delivery) { this.delivery = delivery; }
    public ActiveDelivery getDeliveryActive() { return deliveryActive; }
    public void setDeliveryActive(ActiveDelivery deliveryActive) { this.deliveryActive = deliveryActive; }
    public List<CaughtFish> getFishBox() { return fishBox == null ? (fishBox = new ArrayList<>()) : fishBox; }
    public FishBite getFishBite() { return fishBite; }
    public void setFishBite(FishBite fishBite) { this.fishBite = fishBite; }
    public Instant getLastCastAt() { return lastCastAt; }
    public void setLastCastAt(Instant lastCastAt) { this.lastCastAt = lastCastAt; }

    public List<OfflinePass> getOfflinePasses() { return offlinePasses == null ? (offlinePasses = new ArrayList<>()) : offlinePasses; }
    public int getTrailLevel() { return trailLevel; }
    public void setTrailLevel(int trailLevel) { this.trailLevel = trailLevel; }
    public Map<String, Long> getTrailBest() { return trailBest == null ? (trailBest = new LinkedHashMap<>()) : trailBest; }
    public long trailBest(int level) { return getTrailBest().getOrDefault("n" + level, 0L); }
    public void setTrailBest(int level, long points) { getTrailBest().put("n" + level, points); }
    public List<String> getSkins() { return skins == null ? (skins = new ArrayList<>()) : skins; }
    public TrailRun getTrailRun() { return trailRun; }
    public void setTrailRun(TrailRun trailRun) { this.trailRun = trailRun; }

    public List<OwnedCar> getCars() { return cars; }

    public List<String> getGarages() { return garages; }
    public void setGarages(List<String> garages) { this.garages = garages == null ? null : new ArrayList<>(garages); }
    public List<OwnedAircraft> getAircraft() { return aircraft == null ? (aircraft = new ArrayList<>()) : aircraft; }
    public List<String> getHangars() { return hangars == null ? (hangars = new ArrayList<>()) : hangars; }
    public String getAircraftOut() { return aircraftOut; }
    public void setAircraftOut(String aircraftOut) { this.aircraftOut = aircraftOut; }
    public long getDealerCycle() { return dealerCycle; }
    public void setDealerCycle(long dealerCycle) { this.dealerCycle = dealerCycle; }
    public List<Integer> getDealerBought() { return dealerBought == null ? (dealerBought = new ArrayList<>()) : dealerBought; }

    /**
     * Carro pela chave que o jogo manda: o id do carro (o normal) ou, em pedidos antigos, o modelo
     * (o primeiro carro desse modelo).
     */
    public Optional<OwnedCar> car(String key) {
        if (key == null) return Optional.empty();
        return cars.stream().filter(c -> key.equals(c.getId())).findFirst()
                .or(() -> cars.stream().filter(c -> key.equals(c.getCarId())).findFirst());
    }

    /** Carros guardados numa garagem (o carro em uso conta na garagem dele). As motos têm as próprias vagas. */
    public long carsIn(String garage) { return countIn(garage, false); }

    /** Carros (ou motos) guardados numa garagem. */
    public long countIn(String garage, boolean motorcycles) {
        return cars.stream().filter(c -> c.isMotorcycle() == motorcycles && garage.equals(c.getGarage())).count();
    }

    /** Primeira vaga livre de carro (ou de moto) da garagem (a do veículo em uso fica reservada), ou -1 se não há. */
    public int freeBay(String garage, int capacity, boolean motorcycles) {
        for (int bay = 0; bay < capacity; bay++) {
            final int b = bay;
            if (cars.stream().noneMatch(c -> c.isMotorcycle() == motorcycles && garage.equals(c.getGarage()) && c.getBay() != null && c.getBay() == b)) return bay;
        }
        return -1;
    }

    /** Guarda o carro (ou a moto) na primeira vaga livre do tipo dele (quem chama já conferiu que há vaga). */
    public void park(OwnedCar car, String garage, int capacity) {
        car.setGarage(null);
        car.park(garage, Math.max(0, freeBay(garage, capacity, car.isMotorcycle())));
    }
}
