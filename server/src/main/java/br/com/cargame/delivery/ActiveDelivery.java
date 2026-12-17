package br.com.cargame.delivery;

import java.time.Instant;

/**
 * Pedido em andamento na conta (um por jogador): o pedido aceito (com a distância da tabela), quando foi aceito, o preparo
 * e quando a comida foi retirada (null: ainda no restaurante).
 */
public class ActiveDelivery {
    private DeliveryRules.Order order;
    private int meters;
    private int prep;
    private Instant acceptedAt;
    private Instant pickedAt;

    protected ActiveDelivery() {}

    public ActiveDelivery(DeliveryRules.Order order, int meters, int prep, Instant now) {
        this.order = order;
        this.meters = meters;
        this.prep = prep;
        this.acceptedAt = now;
    }

    public DeliveryRules.Order getOrder() { return order; }
    public int getMeters() { return meters; }
    public int getPrep() { return prep; }
    public Instant getAcceptedAt() { return acceptedAt; }
    public Instant getPickedAt() { return pickedAt; }
    public void pickedUp(Instant now) { this.pickedAt = now; }
}
