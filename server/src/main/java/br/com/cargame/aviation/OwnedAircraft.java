package br.com.cargame.aviation;

/** Avião do jogador (dentro do documento da conta). O hangar é a vaga dele, reservada mesmo com o avião em voo. */
public class OwnedAircraft {
    private String id;
    private String model;
    private String color;
    private String hangar;
    private int bay;

    protected OwnedAircraft() {}

    public OwnedAircraft(String id, String model, String color, String hangar, int bay) {
        this.id = id;
        this.model = model;
        this.color = color;
        park(hangar, bay);
    }

    public String getId() { return id; }
    public String getModel() { return model; }
    public String getColor() { return color; }
    public String getHangar() { return hangar; }
    public int getBay() { return bay; }

    void park(String hangar, int bay) {
        this.hangar = hangar;
        this.bay = bay;
    }
}
