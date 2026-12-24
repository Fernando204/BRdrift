package br.com.cargame.race;

import br.com.cargame.garage.ProfileService;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import org.springframework.core.io.ClassPathResource;

/**
 * Classificação dos carros nas corridas: nota de 0 a 999 (pelo carro, motor trocado, turbo e peças) e classe D, C, B, A
 * ou S. A tabela (classes.json) é gerada por tools/gerar_classes.mjs a partir da física do jogo; a conta é a mesma de
 * src/systems/race/CarClass.js: mudou aqui, muda lá (RaceClassesTest confere os exemplos gravados pelo gerador).
 */
public final class CarClasses {
    private static final int MAX_NOTE = 999;
    private static final double MAX_SHIFT = 40;     // nota: o quanto o meio da classe puxa os rivais
    private static final String TRUCK = "actros";   // fora do sorteio dos NPCs; o único com propulsores

    @JsonIgnoreProperties(ignoreUnknown = true)
    record Band(String id, int from) {}

    /** cars: [sem peças, com todas, sem peças + embreagem, com todas + embreagem][turbo 0..3] de cada carro e motor. */
    @JsonIgnoreProperties(ignoreUnknown = true)
    record Data(List<Band> classes, int top, int nitro, double[] clutch, int[] thrusters, Map<String, double[][]> parts,
                Map<String, Map<String, int[][]>> cars, Map<String, double[]> ladder) {}

    private final Data data;

    private CarClasses(Data data) { this.data = data; }

    public static CarClasses load(ObjectMapper json) {
        try (InputStream in = new ClassPathResource("classes.json").getInputStream()) {
            return new CarClasses(json.readValue(in, Data.class));
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    public int note(ProfileService.Look look) {
        return look == null ? note(null, null, 0, null, false, 0)
                : note(look.carId(), look.engine(), look.turbo(), look.parts(), look.nitroKit(), look.thrusters());
    }

    public int note(String carId, String engine, int turbo, Map<String, Integer> parts, boolean nitroKit, int thrusters) {
        Map<String, int[][]> car = data.cars().getOrDefault(carId == null ? "" : carId, data.cars().get("chevette"));
        int[][] table = car.getOrDefault(engine == null ? "" : engine, car.get("original"));
        double clutch = data.clutch()[level(parts, "clutch", data.clutch().length - 1)];
        int t = Math.max(0, Math.min(3, turbo));
        double share = 0, extra = 0;
        for (Map.Entry<String, double[][]> p : data.parts().entrySet()) {
            int level = level(parts, p.getKey(), p.getValue().length);
            if (level == 0) continue;
            share += p.getValue()[level - 1][0];
            extra += p.getValue()[level - 1][1];
        }
        double stock = table[0][t] + (table[2][t] - table[0][t]) * clutch, full = table[1][t] + (table[3][t] - table[1][t]) * clutch;
        double note = stock + (full - stock) * Math.max(0, Math.min(1, share)) + extra;
        if (nitroKit) note += data.nitro();
        if (TRUCK.equals(carId)) note += data.thrusters()[Math.max(0, Math.min(4, thrusters))];
        return (int) Math.max(0, Math.min(MAX_NOTE, Math.round(note)));
    }

    private static int level(Map<String, Integer> parts, String id, int max) {
        Integer v = parts == null ? null : parts.get(id);
        return v == null ? 0 : Math.max(0, Math.min(max, v));
    }

    public int stockNote(String carId) { return note(carId, null, 0, null, false, 0); }

    public String classOf(int note) { return data.classes().get(rankOf(note)).id(); }

    public String classId(int rank) { return data.classes().get(rank).id(); }

    /** Posição da classe (0 = D .. 4 = S). */
    public int rankOf(int note) {
        int rank = 0;
        for (int i = 0; i < data.classes().size(); i++) if (note >= data.classes().get(i).from()) rank = i;
        return rank;
    }

    private double middle(int rank) {
        List<Band> c = data.classes();
        return (c.get(rank).from() + (rank + 1 < c.size() ? c.get(rank + 1).from() : data.top())) / 2.0;
    }

    /** Tempo (s) de um carro com essa nota no percurso (linha entre os pontos da tabela, de 100 em 100). */
    private double ladder(String raceId, double note) {
        double[] t = data.ladder().get(raceId);
        if (t == null) return 1;
        double f = Math.max(0, Math.min(t.length - 1, note / 100));
        int i = Math.min(t.length - 2, (int) f);
        return t[i] + (t[i + 1] - t[i]) * (f - i);
    }

    /** Tempo de referência do carro preparado: o do original corrigido pela diferença de nota. */
    public double parForNote(RaceCatalog.Race race, String carId, double note) {
        return race.parFor(carId) * ladder(race.id(), note) / ladder(race.id(), stockNote(carId));
    }

    /** Tempo de referência dos rivais de um carro: o dele, puxado um pouco para o meio da classe. */
    public double rivalPar(RaceCatalog.Race race, String carId, int note) {
        double shift = Math.max(-MAX_SHIFT, Math.min(MAX_SHIFT, (middle(rankOf(note)) - note) / 2));
        return parForNote(race, carId, note + shift);
    }

    /** Modelos dos NPCs de uma classe: os que saem de fábrica nela e, se forem poucos, os três de nota mais próxima. */
    public List<String> rivalCars(int rank) {
        double mid = middle(rank);
        List<String> cars = data.cars().keySet().stream().filter(id -> !TRUCK.equals(id)).toList();
        List<String> inside = cars.stream().filter(id -> rankOf(stockNote(id)) == rank).sorted().toList();
        if (inside.size() >= 3) return inside;
        return cars.stream().sorted(Comparator.comparingDouble((String id) -> Math.abs(stockNote(id) - mid)).thenComparing(id -> id))
                .limit(3).sorted().toList();
    }
}
