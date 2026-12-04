package br.com.cargame.taxi;

import java.time.Instant;

/** Uma corrida concluída no histórico do taxista (guardada no documento da conta, só as últimas). */
public class TaxiRideRecord {
    private Instant at;
    private String kind;      // "npc" ou "player"
    private long meters;
    private long seconds;
    private long coins;
    private long xp;
    private int level;        // nível do taxista quando a corrida começou

    protected TaxiRideRecord() {}

    public TaxiRideRecord(Instant at, String kind, long meters, long seconds, long coins, long xp, int level) {
        this.at = at;
        this.kind = kind;
        this.meters = meters;
        this.seconds = seconds;
        this.coins = coins;
        this.xp = xp;
        this.level = level;
    }

    public Instant getAt() { return at; }
    public String getKind() { return kind; }
    public long getMeters() { return meters; }
    public long getSeconds() { return seconds; }
    public long getCoins() { return coins; }
    public long getXp() { return xp; }
    public int getLevel() { return level; }
}
