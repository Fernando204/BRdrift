package br.com.cargame.mp;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.Random;
import org.junit.jupiter.api.Test;

/** Drift medido pelo servidor: pontos de quem dirige, e nada para quem só diz que dirigiu. */
class DriftJudgeTest {
    /** Círculo de raio 30 a `v` m/s com o carro `angle` rad de lado, por `seconds`; jitter: atraso da rede (ms). */
    private static DriftJudge drive(double v, double angle, double seconds, int jitter, boolean moves) {
        DriftJudge j = new DriftJudge();
        Random r = new Random(7);
        for (int k = 0; k * 0.083 < seconds; k++) {
            double t = k * 0.083, a = t * v / 30, x = moves ? 30 * Math.sin(a) : 0, z = moves ? 30 * Math.cos(a) : 0;
            j.update(x, z, a + Math.PI / 2 + angle, v * Math.cos(a), -v * Math.sin(a), 1000 + Math.round(t * 1000) + (jitter > 0 ? r.nextInt(jitter) : 0));
        }
        j.bank();
        return j;
    }

    @Test
    void mesmaContaDoJogo() {
        // 15 m/s a 34,4°: 180 pts/s, com o multiplicador subindo 0,5 a cada 2 s
        double rate = 15 * Math.toDegrees(0.6) * 0.35, expected = rate * (2 + 2 * 1.5 + 2 * 2);
        assertEquals(expected, drive(15, 0.6, 6, 0, true).total(), expected * 0.06);
        assertEquals(0, drive(15, 0.1, 6, 0, true).total(), "andando reto não pontua");
        assertEquals(0, drive(4, 0.6, 6, 0, true).total(), "devagar não pontua");
    }

    @Test
    void redeIrregularNaoApagaODrift() {
        double clean = drive(25, 0.6, 8, 0, true).total();
        assertEquals(clean, drive(25, 0.6, 8, 60, true).total(), clean * 0.1);
    }

    @Test
    void velocidadeInventadaNaoPontua() {
        for (double v : new double[] {7, 15, 30, 60}) assertEquals(0, drive(v, 0.6, 20, 0, false).total(), v + " m/s parado");
    }

    @Test
    void baterPerdeODrift() {
        DriftJudge j = new DriftJudge();
        for (int k = 0; k < 40; k++) j.update(k * 1.25, 0, Math.PI / 2 + 0.6, 15, 0, 1000 + k * 83L);
        assertTrue(j.active() && j.live() > 100);
        j.update(40 * 1.25, 0, Math.PI / 2 + 0.6, 2, 0, 1000 + 40 * 83L);
        j.bank();
        assertEquals(0, j.total());
    }
}
