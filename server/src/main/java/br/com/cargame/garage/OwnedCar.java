package br.com.cargame.garage;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Carro de um jogador (embutido no documento do usuário), com a pintura de cada peça e o rebaixamento.
 * O jogador pode ter mais de um carro do mesmo modelo: cada um tem o seu id (único na conta) e fica guardado
 * numa garagem (o carro em uso conta na última garagem em que foi guardado).
 */
public class OwnedCar {
    public static final String CAR = "carro", MOTO = "moto";

    /** Id deste carro na conta (contas antigas ganham um ao carregar o perfil, ver GarageService.migrate). */
    private String id;

    /** Modelo (id do catálogo, o mesmo de vehicles.config.js). */
    private String carId;

    /** "moto" para as motocicletas; null para os carros (como todos os de contas antigas). Cada tipo tem as suas vagas. */
    private String kind;

    /** Garagem onde o carro está guardado (ids de catalog.json, ex.: "salto-1"). */
    private String garage;

    /** Box da garagem (0 a capacidade − 1): o carro em uso continua com o box dele reservado. */
    private Integer bay;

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

    /** Rodas instaladas (id do catálogo; null: as originais do carro): as dianteiras, ou as quatro sem wheelsRear. */
    private String wheels;

    /** Rodas traseiras, quando são outras: id do catálogo ou "original" (null: iguais às dianteiras). */
    private String wheelsRear;

    /** Aro de cada eixo, em polegadas (null: o de fábrica), e os já comprados para este carro. */
    private Integer rimFront;
    private Integer rimRear;
    private List<Integer> rimsOwned = new ArrayList<>();

    /** Cor do aro das rodas dianteiras (null: a do modelo) e das traseiras (null: igual à dianteira; "original": a do modelo). */
    private String wheelColor;
    private String wheelColorRear;

    /** Modelo do pneu (só visual) na frente (null: o que vem com a roda) e atrás (null: igual; "original": o da roda), e os já comprados. */
    private String tireLook;
    private String tireLookRear;
    private List<String> tireLooksOwned = new ArrayList<>();

    /** Rodas já compradas para este carro (trocar entre elas não cobra de novo). */
    private List<String> wheelsOwned = new ArrayList<>();

    /** Neon inferior instalado e cor escolhida. */
    private boolean neonEnabled;
    private String neonColor = "#2563eb";

    /** Pisca-pisca de Natal: "cores:efeito" (null: sem). */
    private String fairyLights;

    /** Skin exclusiva da trilha do Guru do Drift aplicada por cima da pintura (null: a pintura do carro). */
    private String skin;

    /** Nível do turbo instalado (0: original, 1 básico, 2 intermediário, 3 avançado). */
    private int turbo;

    /** Maior nível de turbo já comprado (trocar para um nível igual ou menor é de graça). */
    private int turboOwned;

    /** Kit de nitro instalado (comprado uma vez; fica mesmo com o cilindro vazio). */
    private boolean nitroKit;

    /** Óxido nitroso no cilindro (kg); null: nunca teve. */
    private Double nitro;

    /** Peças de motor instaladas: {categoria: opção (1, 2...)}; as ausentes estão com a original. */
    private Map<String, Integer> parts = new LinkedHashMap<>();

    /** Opções já compradas de cada categoria (bit 0 = opção 1, bit 1 = opção 2): recolocar não cobra de novo. */
    private Map<String, Integer> partsOwned = new LinkedHashMap<>();

    /** Pressão do turbo ajustada na ECU programável (bar); null: a da wastegate do kit. */
    private Double boost;

    /** Nível dos ultra propulsores instalados (0: nenhum; só no caminhão). */
    private int thrusters;

    /** Maior nível de ultra propulsores já comprado (voltar ou recolocar é de graça). */
    private int thrustersOwned;

    /** Motor instalado na troca de motor (id de src/vehicles/engine/Engines.js); null: o original do carro. */
    private String engine;

    /** Motores já comprados para este carro (trocar entre eles ou voltar ao original é de graça). */
    private List<String> enginesOwned = new ArrayList<>();

    protected OwnedCar() {}

    public OwnedCar(String id, String carId, String garage) {
        this.id = id;
        this.carId = carId;
        this.garage = garage;
    }

    public static OwnedCar motorcycle(String id, String model) {
        OwnedCar moto = new OwnedCar(id, model, null);
        moto.kind = MOTO;
        return moto;
    }

    public boolean isMotorcycle() { return MOTO.equals(kind); }

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getCarId() { return carId; }
    public String getGarage() { return garage; }
    public Integer getBay() { return bay; }
    /** Guarda o carro nesta garagem, neste box. */
    public void park(String garage, int bay) {
        this.garage = garage;
        this.bay = bay;
    }
    public void setGarage(String garage) { this.garage = garage; this.bay = null; }
    public Map<String, String> getColors() { return colors == null ? (colors = new LinkedHashMap<>()) : colors; }
    public double getLowering() { return lowering; }
    public void setLowering(double lowering) { this.lowering = lowering; }
    public Double getFuel() { return fuel; }
    public void setFuel(Double fuel) { this.fuel = fuel; }
    public double getOdometer() { return odometer; }
    public void setOdometer(double odometer) { this.odometer = odometer; }
    public List<String> getKit() { return kit == null ? (kit = new ArrayList<>()) : kit; }
    public void setKit(List<String> kit) { this.kit = new ArrayList<>(kit); }
    public void setColors(Map<String, String> colors) { this.colors = new LinkedHashMap<>(colors); }
    public List<String> getKitOwned() { return kitOwned == null ? (kitOwned = new ArrayList<>()) : kitOwned; }
    public String getWheels() { return wheels; }
    public void setWheels(String wheels) { this.wheels = wheels; }
    public String getWheelsRear() { return wheelsRear; }
    public void setWheelsRear(String wheelsRear) { this.wheelsRear = wheelsRear; }
    public Integer getRimFront() { return rimFront; }
    public void setRimFront(Integer rimFront) { this.rimFront = rimFront; }
    public Integer getRimRear() { return rimRear; }
    public void setRimRear(Integer rimRear) { this.rimRear = rimRear; }
    public String getWheelColor() { return wheelColor; }
    public String getWheelColorRear() { return wheelColorRear; }
    public void setWheelColors(String front, String rear) { this.wheelColor = front; this.wheelColorRear = rear; }
    public String getTireLook() { return tireLook; }
    public String getTireLookRear() { return tireLookRear; }
    public void setTireLooks(String front, String rear) { this.tireLook = front; this.tireLookRear = rear; }
    public List<String> getTireLooksOwned() { return tireLooksOwned == null ? (tireLooksOwned = new ArrayList<>()) : tireLooksOwned; }
    public List<Integer> getRimsOwned() { return rimsOwned == null ? (rimsOwned = new ArrayList<>()) : rimsOwned; }
    public List<String> getWheelsOwned() { return wheelsOwned == null ? (wheelsOwned = new ArrayList<>()) : wheelsOwned; }
    public boolean isNeonEnabled() { return neonEnabled; }
    public void setNeonEnabled(boolean neonEnabled) { this.neonEnabled = neonEnabled; }
    public String getNeonColor() { return neonColor == null ? "#2563eb" : neonColor; }
    public void setNeonColor(String neonColor) { this.neonColor = neonColor; }
    public String getSkin() { return skin; }
    public void setSkin(String skin) { this.skin = skin; }
    public String getFairyLights() { return fairyLights; }
    public void setFairyLights(String fairyLights) { this.fairyLights = fairyLights; }
    public int getTurbo() { return turbo; }
    public void setTurbo(int turbo) { this.turbo = turbo; }
    public int getTurboOwned() { return turboOwned; }
    public void setTurboOwned(int turboOwned) { this.turboOwned = turboOwned; }
    public boolean isNitroKit() { return nitroKit; }
    public void setNitroKit(boolean nitroKit) { this.nitroKit = nitroKit; }
    public Double getNitro() { return nitro; }
    public void setNitro(Double nitro) { this.nitro = nitro; }
    public Map<String, Integer> getParts() { return parts == null ? (parts = new LinkedHashMap<>()) : parts; }
    public Map<String, Integer> getPartsOwned() { return partsOwned == null ? (partsOwned = new LinkedHashMap<>()) : partsOwned; }
    public Double getBoost() { return boost; }
    public void setBoost(Double boost) { this.boost = boost; }
    public int getThrusters() { return thrusters; }
    public void setThrusters(int thrusters) { this.thrusters = thrusters; }
    public int getThrustersOwned() { return thrustersOwned; }
    public void setThrustersOwned(int thrustersOwned) { this.thrustersOwned = thrustersOwned; }
    public String getEngine() { return engine; }
    public void setEngine(String engine) { this.engine = engine; }
    public List<String> getEnginesOwned() { return enginesOwned == null ? (enginesOwned = new ArrayList<>()) : enginesOwned; }
    /** Opção instalada da categoria (0 = original). */
    public int part(String category) { return getParts().getOrDefault(category, 0); }
    /** Já comprou essa opção da categoria (a original é de todos). */
    public boolean ownsPart(String category, int option) {
        return option <= 0 || (getPartsOwned().getOrDefault(category, 0) & (1 << (option - 1))) != 0;
    }
    /** kg no cilindro (0 se nunca teve). */
    public double nitroCharge() { return nitro == null ? 0 : Math.max(0, nitro); }
}
