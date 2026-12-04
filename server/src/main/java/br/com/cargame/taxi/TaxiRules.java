package br.com.cargame.taxi;

import br.com.cargame.config.GameProperties;
import java.util.List;

/**
 * Regras puras do táxi (sem banco nem rede): nível pelo XP, tarifa e XP de uma corrida.
 * Tudo vem de game.taxi no application.yml.
 */
public final class TaxiRules {
    private final GameProperties.Taxi cfg;

    public TaxiRules(GameProperties.Taxi cfg) {
        this.cfg = cfg;
    }

    public GameProperties.Taxi config() { return cfg; }

    public List<GameProperties.Taxi.Level> levels() { return cfg.levels(); }

    /** Nível (1..N) de quem tem esse XP acumulado. */
    public int levelFor(long xp) {
        int level = 1;
        for (int i = 0; i < cfg.levels().size(); i++) if (xp >= cfg.levels().get(i).minXp()) level = i + 1;
        return level;
    }

    public GameProperties.Taxi.Level level(int level) {
        return cfg.levels().get(Math.max(1, Math.min(cfg.levels().size(), level)) - 1);
    }

    /** XP em que começa o próximo nível; 0 no nível máximo. */
    public long nextLevelXp(int level) {
        return level >= cfg.levels().size() ? 0 : cfg.levels().get(level).minXp();
    }

    /** Tarifa do nível em moedas por km. */
    public double coinsPerKm(int level) {
        return level(level).reaisPerKm() * cfg.coinsPerReal();
    }

    /** Valor da corrida em moedas: tarifa do nível (no início da corrida) × quilômetros. */
    public long fare(int level, double meters) {
        return Math.max(1, (long) Math.floor(coinsPerKm(level) * meters / 1000.0));
    }

    /** Rota prevista (linha reta × desvio médio das ruas). */
    public double plannedMeters(double straightMeters) {
        return straightMeters * cfg.routeDetour();
    }

    /** Tempo previsto da corrida, em segundos. */
    public double estimatedSeconds(double plannedMeters) {
        return plannedMeters / cfg.avgSpeed();
    }

    /**
     * XP da corrida: base por distância (fixo + por km, com teto) e bônus de velocidade proporcional a ela.
     * O bônus mede o tempo real contra o previsto da rota (e nunca passa de speedBonusMax): chegar 50% mais
     * rápido que o previsto já dá o bônus máximo. Corridas muito lentas perdem uma parte do XP.
     */
    public long xp(double billableMeters, double plannedMeters, double seconds) {
        GameProperties.Taxi.Xp x = cfg.xp();
        double km = Math.min(x.maxKm(), billableMeters / 1000.0);
        double base = x.flat() + x.perKm() * km;
        double secs = Math.max(seconds, billableMeters / cfg.maxAverageSpeed());   // nunca mais rápido que o limite do jogo
        double efficiency = estimatedSeconds(plannedMeters) / Math.max(1, secs);   // >1: mais rápido que o previsto
        double bonus = Math.max(0, Math.min(1, (efficiency - 1) / 0.5)) * x.speedBonusMax();
        double factor = 1 + bonus;
        if (efficiency < 0.5) factor *= 1 - x.slowPenalty();
        return Math.round(base * factor);
    }

    /** Teto de XP de uma corrida desse tamanho (base + bônus máximo): usado na estimativa mostrada. */
    public long maxXp(double billableMeters) {
        GameProperties.Taxi.Xp x = cfg.xp();
        return Math.round((x.flat() + x.perKm() * Math.min(x.maxKm(), billableMeters / 1000.0)) * (1 + x.speedBonusMax()));
    }
}
