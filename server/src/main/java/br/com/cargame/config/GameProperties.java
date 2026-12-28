package br.com.cargame.config;

import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;

/** Configurações do jogo (application.yml, prefixo "game"). */
@ConfigurationProperties(prefix = "game")
public record GameProperties(String staticDir, Session session, Economy economy, Rooms rooms, Taxi taxi, Fuel fuel, Fishing fishing, Race race) {

    /** days: sem jogar por este tempo, a sessão vence; maxDays: depois disto é preciso entrar de novo, mesmo jogando todo dia. */
    public record Session(String cookieName, int days, int maxDays) {}

    public record Economy(
            int carPrice,
            int paintPartPrice,
            double fullPaintDiscount,
            int suspensionPricePerCm,
            double coinsPerPoint,
            int maxDriftPointsPerSecond,
            int maxDriftSeconds) {}

    public record Rooms(String globalMap, int globalMaxPlayers, int privateMaxPlayers) {}

    /**
     * Modo táxi multiplayer: carreira de 5 níveis (XP mínimo e tarifa por km de cada um), conversão de R$ em moedas,
     * regras de XP e limites para o servidor conferir cada corrida. Tudo ajustável em application.yml.
     */
    public record Taxi(List<Level> levels, double coinsPerReal, double routeDetour, double avgSpeed, double maxAverageSpeed,
                       int minRideMeters, int maxRideMeters, int maxMinutes, int pickupMaxMinutes, int requestSeconds,
                       int boardRadius, int arriveRadius, int maxNpcs, int npcsPerPlayer, int spawnSeconds, int minRequestCoins,
                       Xp xp) {
        public record Level(String name, long minXp, double reaisPerKm) {}

        /** XP: flat + perKm × km (até maxKm); bônus de velocidade até speedBonusMax sobre o tempo previsto. */
        public record Xp(double flat, double perKm, double maxKm, double speedBonusMax, double slowPenalty) {}
    }

    /** Combustível: preço do litro, nível de um carro recém-chegado e a "cortesia" em pane seca sem moedas. */
    public record Fuel(double pricePerLiter, double startFraction, double courtesyLiters) {}

    /** Pesca: quantos peixes cabem na caixa térmica. */
    public record Fishing(int boxSize) {}

    /**
     * Corridas de rua (percursos em races.json): espera para os outros entrarem, contagem até a largada, ritmo dos
     * pilotos NPC (multiplicador do tempo de referência do carro mais rápido do grid) e os limites que o servidor
     * confere em cada corrida.
     */
    public record Race(int lobbySeconds, int countdownMs, double npcPaceMin, double npcPaceMax, double joinRadius,
                       int onFootSeconds, int stallSeconds, double minParFactor, double maxCheckpointSpeed, int maxPlayers,
                       int recordsPerRace, int awaySeconds) {}
}
