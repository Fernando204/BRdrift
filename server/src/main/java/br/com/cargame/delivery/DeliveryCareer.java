package br.com.cargame.delivery;

import java.util.ArrayList;
import java.util.List;

/**
 * Carreira de entregador guardada na conta: XP, nível (nunca desce), avaliação média (média móvel das notas),
 * estatísticas e os últimos pedidos encerrados (um pedido entregue ou cancelado não pode ser aceito de novo).
 */
public class DeliveryCareer {
    private long xp;
    private int level = 1;
    private double rating = 5;
    private long deliveries;
    private long onTime;
    private long coins;
    private long meters;
    private long cancels;
    private int streak;
    private int bestStreak;
    private List<String> recent = new ArrayList<>();

    public long getXp() { return xp; }
    public void setXp(long xp) { this.xp = xp; }
    public int getLevel() { return level; }
    public void setLevel(int level) { this.level = level; }
    public double getRating() { return rating; }
    public void setRating(double rating) { this.rating = rating; }
    public long getDeliveries() { return deliveries; }
    public void setDeliveries(long deliveries) { this.deliveries = deliveries; }
    public long getOnTime() { return onTime; }
    public void setOnTime(long onTime) { this.onTime = onTime; }
    public long getCoins() { return coins; }
    public void setCoins(long coins) { this.coins = coins; }
    public long getMeters() { return meters; }
    public void setMeters(long meters) { this.meters = meters; }
    public long getCancels() { return cancels; }
    public void setCancels(long cancels) { this.cancels = cancels; }
    public int getStreak() { return streak; }
    public void setStreak(int streak) { this.streak = streak; }
    public int getBestStreak() { return bestStreak; }
    public void setBestStreak(int bestStreak) { this.bestStreak = bestStreak; }
    public List<String> getRecent() { return recent == null ? (recent = new ArrayList<>()) : recent; }
    public void setRecent(List<String> recent) { this.recent = recent; }

    /** Guarda o id de um pedido encerrado (os 40 últimos). */
    public void remember(String id) {
        getRecent().add(id);
        while (recent.size() > 40) recent.remove(0);
    }
}
