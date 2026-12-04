package br.com.cargame.auth;

import br.com.cargame.fish.CaughtFish;
import br.com.cargame.fish.FishBite;
import br.com.cargame.garage.OwnedCar;
import br.com.cargame.taxi.TaxiRideRecord;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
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
    /** Onde estava no modo online ao sair (null: nunca jogou online). */
    private SavedPosition lastPosition;
    /** Caixa térmica: peixes pescados ainda não vendidos (limite em game.fishing.box-size). */
    private List<CaughtFish> fishBox = new ArrayList<>();
    /** Linha na água (peixe sorteado ao lançar); null: nada na linha. */
    private FishBite fishBite;
    private Instant lastCastAt;
    private Instant createdAt = Instant.now();

    /** Carros da garagem, na ordem em que foram conseguidos. */
    private List<OwnedCar> cars = new ArrayList<>();

    /** Bloqueio otimista: duas compras simultâneas não gastam o mesmo saldo. */
    @Version
    private Long version;

    protected UserAccount() {}

    public UserAccount(String username, String passwordHash) {
        this.username = username;
        this.usernameKey = username.toLowerCase();
        this.passwordHash = passwordHash;
    }

    public String getId() { return id; }
    public String getUsername() { return username; }
    public String getPasswordHash() { return passwordHash; }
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
    public List<TaxiRideRecord> getTaxiHistory() { return taxiHistory == null ? (taxiHistory = new ArrayList<>()) : taxiHistory; }
    public SavedPosition getLastPosition() { return lastPosition; }
    public void setLastPosition(SavedPosition lastPosition) { this.lastPosition = lastPosition; }
    public List<CaughtFish> getFishBox() { return fishBox == null ? (fishBox = new ArrayList<>()) : fishBox; }
    public FishBite getFishBite() { return fishBite; }
    public void setFishBite(FishBite fishBite) { this.fishBite = fishBite; }
    public Instant getLastCastAt() { return lastCastAt; }
    public void setLastCastAt(Instant lastCastAt) { this.lastCastAt = lastCastAt; }

    public List<OwnedCar> getCars() { return cars; }

    public Optional<OwnedCar> car(String carId) {
        return cars.stream().filter(c -> c.getCarId().equals(carId)).findFirst();
    }
}
