package br.com.cargame.freight;

import java.time.Instant;

/** Contrato de frete em andamento na conta (um por jogador): a parada em que está, o que já ganhou e quando cada trecho começou. */
public class ActiveFreight {
    private FreightRules.Contract contract;
    private int stop;
    private long earned;
    private Instant startedAt;
    private Instant legAt;

    protected ActiveFreight() {}

    public ActiveFreight(FreightRules.Contract contract, Instant now) {
        this.contract = contract;
        this.startedAt = now;
        this.legAt = now;
    }

    public FreightRules.Contract getContract() { return contract; }
    public int getStop() { return stop; }
    public long getEarned() { return earned; }
    public Instant getStartedAt() { return startedAt; }
    public Instant getLegAt() { return legAt; }

    public void delivered(long paid, Instant now) {
        stop++;
        earned += paid;
        legAt = now;
    }
}
