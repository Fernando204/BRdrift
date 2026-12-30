package br.com.cargame.gym;

/**
 * A barra fixa, passo a passo igual a src/environment/gym/PullupModel.js: passos de 10 ms e só + − × ÷ e comparações, que dão
 * o mesmo resultado nos dois lados. O servidor roda o modelo com os toques do jogador; a contagem que vale é a daqui.
 * Mudou algo lá, mude aqui: PullupModelTest confere os dois com os vetores gerados por tools/gerar_academia.mjs.
 */
public final class PullupModel {
    public static final int STEP_MS = 10;
    static final double HANG = 0.03, TOP = 0.97;
    static final int RHYTHM_MIN = 15, RHYTHM_MAX = 45;
    private static final double DT = 0.01;
    private static final double PULL = 1.45, PULL_TIRED = 0.55, LOWER = 1.5, FAIL = 0.85, ACCEL = 14;
    private static final double COST = 0.05, COST_TOP = 0.1, COST_HANG = 0.004, RHYTHM_COST = 0.62, BOUNCE_COST = 1.45, BREATH = 0.05;
    private static final double GRIP_TIME = 0.0042, GRIP_REP = 0.016;

    int tick;
    double q, v, energy = 1, grip = 1;
    boolean up, ready = true, armed, failed, over;
    int reps, rest = 100, partial, lastRep;
    double factor = 1;

    public int reps() { return reps; }
    public int tick() { return tick; }
    public boolean over() { return over; }
    public int lastRepMs() { return lastRep * STEP_MS; }

    public void press(boolean pull) {
        if (pull == up) return;
        up = pull;
        if (!pull) { failed = false; return; }
        if (q <= HANG) {
            boolean bounced = rest < RHYTHM_MIN, good = !bounced && rest <= RHYTHM_MAX && reps > 0;
            factor = bounced ? BOUNCE_COST : good ? RHYTHM_COST : 1;
        }
    }

    void step() {
        if (over) return;
        tick++;
        boolean pulling = up && !failed;
        double target;
        if (pulling && this.q < 1) {
            double f = energy > 0.5 ? 1 : energy * 2;
            target = PULL_TIRED + (PULL - PULL_TIRED) * f;
        } else if (pulling) target = 0;
        else target = failed ? -FAIL : -LOWER;
        v = v + (target - v) * ACCEL * DT;
        double n = this.q + v * DT;
        if (n >= 1) { n = 1; v = 0; }
        if (n <= 0) { n = 0; v = 0; }
        double climbed = n - this.q;
        this.q = n;
        if (climbed > 0) energy = energy - climbed * COST * factor * (1 + (1 - grip) * 2);
        if (n >= TOP) energy = energy - COST_TOP * DT;
        if (n <= HANG) {
            rest++;
            energy = energy + (BREATH * grip - COST_HANG) * DT;
        } else rest = 0;
        grip = grip - GRIP_TIME * DT;
        if (energy > grip) energy = grip;
        if (energy <= 0) {
            energy = 0;
            if (n > HANG) failed = true;
        }
        if (n >= TOP && ready) { armed = true; ready = false; }
        if (n > 0.2 && ready && v < 0) { ready = false; partial++; }
        if (n <= HANG && !ready) {
            if (armed) { reps++; lastRep = tick; grip = grip - GRIP_REP; }
            armed = false;
            ready = true;
        }
        if (grip <= 0) { grip = 0; over = true; }
    }

    /** Avança até o instante ms (desde o começo da suspensão). */
    public void advance(long ms) {
        while (!over && (tick + 1L) * STEP_MS <= ms) step();
    }
}
