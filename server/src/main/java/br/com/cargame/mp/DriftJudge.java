package br.com.cargame.mp;

/**
 * Pontuação de drift medida pelo servidor, a partir dos estados que o carro já manda (posição, rumo e velocidade). São as
 * regras de src/systems/DriftScoring.js (mudou lá, muda aqui: DriftJudgeTest confere os mesmos valores). O jogo do
 * competidor não manda pontos: só dirige.
 *
 * Cada estado só conta se a posição andou o que a velocidade diz. Assim, inventar velocidade sem sair do lugar, pular de um
 * ponto a outro ou voltar à pista no meio do drift não rende nada.
 */
final class DriftJudge {
    static final double ENTER_SPEED = 6, KEEP_SPEED = 5, ENTER_ANGLE = 0.19, KEEP_ANGLE = 0.12, MAX_ANGLE = 1.75, ARM = 0.3,
            GRACE = 1.2, CRASH_DECEL = 4, CRASH_RATE = 40, MAX_RATE = 1400;
    static final long MIN_BANK = 100;
    private static final double MAX_GAP = 0.8, MIN_STEP = 0.02, MAX_SPEED = 110, DRIFT_MEMORY = 1.2;

    private long lastAt;
    private double lastX, lastZ, lastSpeed;
    private double lastVx, lastVz, errX, errZ;    // diferença acumulada entre o que andou e o que a velocidade dizia (s recentes)
    private boolean active;
    private double points, combo = 1, time, grace, arming, armed;
    private long banked, best;
    private int drifts;

    /** Estado do carro: x, z, rumo, vx, vz. */
    void update(double x, double z, double h, double vx, double vz, long now) {
        double dt = (now - lastAt) / 1000.0, speed = Math.hypot(vx, vz);
        if (lastAt == 0 || dt > MAX_GAP) {           // primeiro estado ou falha de sinal: recomeça a medir daqui
            if (lastAt != 0) bank();
            errX = errZ = 0;
            keep(x, z, vx, vz, speed, now);
            return;
        }
        if (dt < MIN_STEP) return;                   // estados que chegaram juntos: o próximo cobre este intervalo
        double moved = Math.hypot(x - lastX, z - lastZ), expected = (speed + lastSpeed) / 2 * dt, lost = lastSpeed - speed;
        // atraso da rede erra para um lado e para o outro; velocidade inventada erra sempre para o mesmo, e a soma cresce
        double fade = Math.exp(-dt / DRIFT_MEMORY), limit = Math.max(3, (speed + lastSpeed) / 2 * 0.35);
        errX = errX * fade + x - lastX - (vx + lastVx) / 2 * dt;
        errZ = errZ * fade + z - lastZ - (vz + lastVz) / 2 * dt;
        double err = Math.hypot(errX, errZ);
        if (err > limit * 2) {
            errX *= limit * 2 / err;
            errZ *= limit * 2 / err;
        }
        keep(x, z, vx, vz, speed, now);
        if (err > limit || speed > MAX_SPEED || Math.abs(moved - expected) > Math.max(5, expected)) {
            reset();
            return;
        }
        if ((active || arming > 0) && lost > CRASH_DECEL && lost > CRASH_RATE * dt) {   // bateu: perde o drift
            reset();
            return;
        }
        double sin = Math.sin(h), cos = Math.cos(h), vLong = vx * sin + vz * cos, vLat = vx * cos - vz * sin;
        double angle = Math.atan2(Math.abs(vLat), Math.max(Math.abs(vLong), 0.01));
        boolean sliding = vLong > 0 && angle < MAX_ANGLE;
        if (!active) {
            if (sliding && speed > ENTER_SPEED && angle > ENTER_ANGLE) {
                arming += dt;
                armed += dt * rate(speed, angle, 1);
                if (arming >= ARM) {
                    active = true;
                    points = armed;
                    time = arming;
                    grace = GRACE;
                    arming = armed = 0;
                }
            } else if (arming > 0) {
                double left = Math.max(0, arming - dt * 2);
                armed *= left / arming;
                arming = left;
            }
        } else if (sliding && speed > KEEP_SPEED && angle > KEEP_ANGLE) {
            time += dt;
            combo = 1 + Math.min(3, Math.floor(time / 2) * 0.5);
            points += dt * rate(speed, angle, combo);
            grace = GRACE;
        } else if ((grace -= dt) <= 0) {
            bank();
        }
    }

    private static double rate(double speed, double angle, double combo) {
        return Math.min(MAX_RATE, speed * Math.toDegrees(angle) * 0.35 * combo);
    }

    private void keep(double x, double z, double vx, double vz, double speed, long now) {
        lastVx = vx;
        lastVz = vz;
        lastX = x;
        lastZ = z;
        lastSpeed = speed;
        lastAt = now;
    }

    /** Fim da rodada (ou do drift): o que está em andamento entra na soma. */
    void bank() {
        long p = Math.round(points);
        if (active && p >= MIN_BANK) {
            banked += p;
            best = Math.max(best, p);
            drifts++;
        }
        reset();
    }

    private void reset() {
        active = false;
        points = time = grace = arming = armed = 0;
        combo = 1;
    }

    boolean active() { return active; }
    double combo() { return combo; }
    int drifts() { return drifts; }
    long live() { return active ? Math.round(points) : 0; }
    long total() { return banked + (live() >= MIN_BANK ? live() : 0); }
    long best() { return Math.max(best, live() >= MIN_BANK ? live() : 0); }
}
