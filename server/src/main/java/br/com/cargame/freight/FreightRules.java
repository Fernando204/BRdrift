package br.com.cargame.freight;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.InputStream;
import java.util.List;
import java.util.Map;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

/**
 * Regras do transporte de cargas (freight.json, gerado por tools/gerar_fretes.mjs; o jogo usa a mesma tabela em
 * src/freight/freight.rules.json e as mesmas contas em FreightRules.js: test/Freight.test.js e FreightTest conferem os dois).
 * Quem paga é o servidor: ele refaz a recompensa a partir do contrato, nunca usa valor vindo do cliente.
 */
@Component
public class FreightRules {
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Pay(double perKm, double loadFloor, double stopFee, double extraStop, double urgentBonus, double lateFactor) {}
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Cargo(String name, double mult, List<String> variants) {}
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Limits(int maxStops, int minTons, int maxTons, int minStopTons, double maxSpeedMs) {}
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Abandon(double frac, double min, double max) {}
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Deadline(double kmh, double perStopMin, double chance) {}
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Km(Map<String, Map<String, Double>> carga, Map<String, Map<String, Double>> descarga) {}
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Table(List<String> cities, Pay pay, Map<String, Cargo> cargo, Limits limits, Abandon abandon, Deadline deadline, Km km) {}

    public record Stop(String city, int tons) {}
    /** Contrato como o jogo o monta (id = ciclo-cidade-posição). */
    public record Contract(String id, String cargo, String variant, String origin, List<Stop> stops, int tons, boolean urgent) {}

    private final Table table;

    public FreightRules() throws IOException {
        try (InputStream in = new ClassPathResource("freight.json").getInputStream()) {
            table = new ObjectMapper().readValue(in, Table.class);
        }
    }

    public Table table() { return table; }

    /** Motivo de o contrato ser inválido, ou null. */
    public String validate(Contract c) {
        if (c == null || c.id() == null || c.id().isBlank() || c.id().length() > 60) return "Contrato inválido.";
        if (c.cargo() == null || !table.cargo().containsKey(c.cargo())) return "Mercadoria inválida.";
        if (!table.cargo().get(c.cargo()).variants().contains(c.variant())) return "Carga inválida.";
        if (c.origin() == null || !table.cities().contains(c.origin())) return "Cidade de origem inválida.";
        if (c.stops() == null || c.stops().isEmpty() || c.stops().size() > table.limits().maxStops()) return "Número de paradas inválido.";
        String prev = c.origin();
        int sum = 0;
        for (Stop s : c.stops()) {
            if (s == null || s.city() == null || !table.cities().contains(s.city()) || s.city().equals(prev)) return "Origem e destino precisam ser cidades diferentes.";
            if (s.tons() < table.limits().minStopTons()) return "Quantidade inválida.";
            sum += s.tons();
            prev = s.city();
        }
        if (sum != c.tons() || sum < table.limits().minTons() || sum > table.limits().maxTons()) return "Carga fora dos limites.";
        return null;
    }

    /** Trechos em km: centro de carga -> 1ª parada; depois descarga -> descarga. */
    public double[] legsKm(Contract c) {
        double[] legs = new double[c.stops().size()];
        String from = c.origin();
        boolean first = true;
        for (int i = 0; i < legs.length; i++) {
            Map<String, Map<String, Double>> m = first ? table.km().carga() : table.km().descarga();
            legs[i] = m.get(from).get(c.stops().get(i).city());
            from = c.stops().get(i).city();
            first = false;
        }
        return legs;
    }

    public int tonsAtLeg(Contract c, int i) {
        int t = 0;
        for (int k = i; k < c.stops().size(); k++) t += c.stops().get(k).tons();
        return t;
    }

    public long stopBase(Contract c, int i) {
        Pay p = table.pay();
        double km = legsKm(c)[i];
        double load = p.loadFloor() + (1 - p.loadFloor()) * Math.min(1.0, (double) tonsAtLeg(c, i) / table.limits().maxTons());
        double complex = 1 + p.extraStop() * (c.stops().size() - 1);
        return Math.round((p.perKm() * table.cargo().get(c.cargo()).mult() * km * load + p.stopFee()) * complex);
    }

    /** Prazo cumulativo da parada i em minutos, ou -1 (sem prazo). */
    public long stopDeadlineMin(Contract c, int i) {
        if (!c.urgent()) return -1;
        double km = 0;
        double[] legs = legsKm(c);
        for (int k = 0; k <= i; k++) km += legs[k];
        return (long) Math.ceil(km / table.deadline().kmh() * 60 + table.deadline().perStopMin() * (i + 1));
    }

    public long stopPay(Contract c, int i, boolean late) {
        long base = stopBase(c, i);
        if (!c.urgent()) return base;
        return Math.round(base * (late ? table.pay().lateFactor() : 1 + table.pay().urgentBonus()));
    }

    public long reward(Contract c) {
        long sum = 0;
        for (int i = 0; i < c.stops().size(); i++) sum += stopPay(c, i, false);
        return sum;
    }

    public long abandonPenalty(Contract c) {
        Abandon a = table.abandon();
        return Math.round(Math.min(a.max(), Math.max(a.min(), reward(c) * a.frac())));
    }
}
