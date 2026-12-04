package br.com.cargame.taxi;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import br.com.cargame.config.GameProperties;
import java.util.List;
import org.junit.jupiter.api.Test;

/** Níveis, tarifa e XP da carreira de taxista (regras puras, sem banco). */
public class TaxiRulesTest {
    public static GameProperties.Taxi config() {
        return new GameProperties.Taxi(List.of(
                new GameProperties.Taxi.Level("Novato", 0, 8), new GameProperties.Taxi.Level("Iniciante", 1500, 10),
                new GameProperties.Taxi.Level("Profissional", 5000, 13), new GameProperties.Taxi.Level("Especialista", 12000, 16),
                new GameProperties.Taxi.Level("Elite", 25000, 20)),
                5, 1.3, 11, 45, 250, 4500, 30, 10, 90, 14, 16, 14, 2, 7, 10,
                new GameProperties.Taxi.Xp(25, 75, 8, 0.35, 0.2));
    }

    private final TaxiRules rules = new TaxiRules(config());

    @Test
    void nivelPeloXpAcumulado() {
        assertEquals(1, rules.levelFor(0));
        assertEquals(1, rules.levelFor(1499));
        assertEquals(2, rules.levelFor(1500));
        assertEquals(3, rules.levelFor(5000));
        assertEquals(4, rules.levelFor(12000));
        assertEquals(5, rules.levelFor(25000));
        assertEquals(5, rules.levelFor(999999));
        assertEquals(1500, rules.nextLevelXp(1));
        assertEquals(0, rules.nextLevelXp(5));
    }

    @Test
    void tarifaPorKmCresceComONivel() {
        // 2 km: R$ 16 / 20 / 26 / 32 / 40 por 2 km, a 5 moedas por real
        assertEquals(80, rules.fare(1, 2000));
        assertEquals(100, rules.fare(2, 2000));
        assertEquals(130, rules.fare(3, 2000));
        assertEquals(160, rules.fare(4, 2000));
        assertEquals(200, rules.fare(5, 2000));
        long previous = 0;
        for (int level = 1; level <= 5; level++) {
            assertTrue(rules.fare(level, 3000) > previous);
            previous = rules.fare(level, 3000);
        }
    }

    @Test
    void xpBaseCresceComADistanciaEBonusTemTeto() {
        double planned = 2000 * 1.3;
        long normal = rules.xp(2000, planned, rules.estimatedSeconds(planned));            // no tempo previsto: só a base
        assertEquals(25 + 75 * 2, normal);
        long fast = rules.xp(2000, planned, rules.estimatedSeconds(planned) / 1.5);        // 50% mais rápido: bônus máximo
        assertEquals(Math.round(175 * 1.35), fast);
        long absurd = rules.xp(2000, planned, 1);                                          // velocidade absurda: não passa do teto
        assertTrue(absurd <= fast);
        assertTrue(rules.xp(4000, 5200, rules.estimatedSeconds(5200)) > normal * 1.5);      // corrida longa vale bem mais
    }

    @Test
    void corridaCurtaRapidaNaoDaXpExagerado() {
        double planned = 350 * 1.3;
        long shortFast = rules.xp(350, planned, 5);
        long longNormal = rules.xp(3000, 3900, rules.estimatedSeconds(3900));
        assertTrue(shortFast < 80, "XP da corrida curta: " + shortFast);
        assertTrue(longNormal > shortFast * 3);
    }

    @Test
    void corridaMuitoLentaPerdeXp() {
        double planned = 2000 * 1.3;
        assertTrue(rules.xp(2000, planned, rules.estimatedSeconds(planned) * 3) < rules.xp(2000, planned, rules.estimatedSeconds(planned)));
    }

    @Test
    void chegarAoNivelMaximoExigeMuitasCorridas() {
        long perRide = rules.xp(1500, 1950, rules.estimatedSeconds(1950));   // corrida média de 1,5 km
        long rides = 25000 / perRide;
        assertTrue(rides > 120, "corridas até o nível 5: " + rides);
    }
}
