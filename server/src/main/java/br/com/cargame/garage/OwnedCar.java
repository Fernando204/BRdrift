package br.com.cargame.garage;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Carro na garagem de um jogador (embutido no documento do usuário), com a pintura de cada peça e o rebaixamento. */
public class OwnedCar {
    private String carId;

    /** {peça: "#rrggbb"}; peças ausentes usam a cor original do carro. */
    private Map<String, String> colors = new LinkedHashMap<>();

    /** Rebaixamento de 0 (original) a 1 (máximo do carro). */
    private double lowering;

    /** Litros no tanque (null: ainda não rodou; começa com parte do tanque). */
    private Double fuel;

    /** Hodômetro: km rodados com este carro (só aumenta). */
    private double odometer;

    /** Peças do body-kit instaladas agora (as que não estão aqui ficam com a peça original). */
    private List<String> kit = new ArrayList<>();

    /** Peças do body-kit já compradas (tirar e recolocar não cobra de novo). */
    private List<String> kitOwned = new ArrayList<>();

    /** Rodas instaladas (id do catálogo; null: as originais do carro). */
    private String wheels;

    /** Rodas já compradas para este carro (trocar entre elas não cobra de novo). */
    private List<String> wheelsOwned = new ArrayList<>();

    /** Nível do turbo instalado (0: original, 1 básico, 2 intermediário, 3 avançado). */
    private int turbo;

    /** Maior nível de turbo já comprado (trocar para um nível igual ou menor é de graça). */
    private int turboOwned;

    /** Kit de nitro instalado (comprado uma vez; fica mesmo com o cilindro vazio). */
    private boolean nitroKit;

    /** Óxido nitroso no cilindro (kg); null: nunca teve. */
    private Double nitro;

    protected OwnedCar() {}

    public OwnedCar(String carId) {
        this.carId = carId;
    }

    public String getCarId() { return carId; }
    public Map<String, String> getColors() { return colors == null ? (colors = new LinkedHashMap<>()) : colors; }
    public double getLowering() { return lowering; }
    public void setLowering(double lowering) { this.lowering = lowering; }
    public Double getFuel() { return fuel; }
    public void setFuel(Double fuel) { this.fuel = fuel; }
    public double getOdometer() { return odometer; }
    public void setOdometer(double odometer) { this.odometer = odometer; }
    public List<String> getKit() { return kit == null ? (kit = new ArrayList<>()) : kit; }
    public void setKit(List<String> kit) { this.kit = new ArrayList<>(kit); }
    public List<String> getKitOwned() { return kitOwned == null ? (kitOwned = new ArrayList<>()) : kitOwned; }
    public String getWheels() { return wheels; }
    public void setWheels(String wheels) { this.wheels = wheels; }
    public List<String> getWheelsOwned() { return wheelsOwned == null ? (wheelsOwned = new ArrayList<>()) : wheelsOwned; }
    public int getTurbo() { return turbo; }
    public void setTurbo(int turbo) { this.turbo = turbo; }
    public int getTurboOwned() { return turboOwned; }
    public void setTurboOwned(int turboOwned) { this.turboOwned = turboOwned; }
    public boolean isNitroKit() { return nitroKit; }
    public void setNitroKit(boolean nitroKit) { this.nitroKit = nitroKit; }
    public Double getNitro() { return nitro; }
    public void setNitro(Double nitro) { this.nitro = nitro; }
    /** kg no cilindro (0 se nunca teve). */
    public double nitroCharge() { return nitro == null ? 0 : Math.max(0, nitro); }
}
