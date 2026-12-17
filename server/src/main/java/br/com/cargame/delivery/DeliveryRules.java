package br.com.cargame.delivery;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

/**
 * Regras das entregas de comida (as mesmas de src/delivery/DeliveryRules.js, com as mesmas tabelas:
 * delivery-rules.json e delivery-places.json, geradas/copiadas do jogo; test/Delivery.test.js e DeliveryRulesTest
 * conferem os mesmos valores de referência). Quem paga é o servidor: ele confere o pedido com a tabela de endereços
 * (distância pelas ruas de cada restaurante até cada endereço) e refaz prazo, avaliação, pagamento e XP.
 */
@Component
public class DeliveryRules {
    // ------------------------------------------------------------------------------------------ tabelas
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Level(int level, String name, long minXp, double minRating, double maxKm, int maxSize, double payMult, int offers) {}
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Pay(double flat, double perKm, List<Double> sizeMult, long maxPay, double earlyFrac, double earlyBonus, double lateFloor,
                      double lateSpan, double ratingBonusMin, double ratingBonus, double streakBonus, int streakMax) {}
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Xp(double flat, double perKm, double onTime, double special) {}
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Time(double avgSpeed, double margin, double pickupWindow, double expireFactor, double maxSpeed, int prepMin, int prepMax, int prepPerSize) {}
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Rating(double start, double alpha, List<Double> lateSteps, double impact, double cancelBefore, double cancelAfter, double expired) {}
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Special(String name, int minLevel, double minRating, double bonus, double timeFactor, int minSize, Double impactMult) {}
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Category(String name, double mult, List<List<Object>> menu) {}
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Table(int version, int cycleSeconds, List<Level> levels, Pay pay, Xp xp, Time time, Rating rating,
                        Map<String, Special> specials, Map<String, String> kinds, Map<String, Category> categories) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Site(double x, double z, double a, double w, double d, int side, double walk, String street) {}
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Restaurant(String id, String city, String cat, String name, String tagline, List<String> colors, String logo, int minLevel,
                             String signature, Site site, List<Double> entrance) {}
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record City(String name, String style, List<String> streets) {}
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Places(int version, List<String> kinds, Map<String, City> cities, List<Restaurant> restaurants,
                         Map<String, List<List<Double>>> spots, Map<String, List<Integer>> reach) {}

    /** Pedido como o jogo o monta (DeliveryRules.generateOrders). O servidor usa a distância da tabela, nunca a do jogo. */
    public record Order(String id, String restaurant, String city, String destCity, int spot, int meters, String kind, int size,
                        String items, String special, int prep, long cycle) {}

    /** Resultado de uma entrega. parts: base (já com o nível), especial, prazo (±) e bônus (avaliação e sequência). */
    public record Parts(long base, long special, long time, long bonus) {}
    public record Settlement(long pay, long xp, double stars, boolean onTime, double ratio, long deadline, Parts parts,
                             double bonusRating, double bonusStreak) {}

    private final Table table;
    private final Places places;
    private final Map<String, Restaurant> byId = new HashMap<>();
    private final Map<String, Map<Integer, Integer>> reach = new HashMap<>();

    public DeliveryRules() throws IOException {
        ObjectMapper json = new ObjectMapper();
        try (InputStream a = new ClassPathResource("delivery-rules.json").getInputStream();
             InputStream b = new ClassPathResource("delivery-places.json").getInputStream()) {
            table = json.readValue(a, Table.class);
            places = json.readValue(b, Places.class);
        }
        for (Restaurant r : places.restaurants()) byId.put(r.id(), r);
        for (Map.Entry<String, List<Integer>> e : places.reach().entrySet()) {
            Map<Integer, Integer> m = new HashMap<>();
            List<Integer> flat = e.getValue();
            for (int k = 0; k + 1 < flat.size(); k += 2) m.put(flat.get(k), flat.get(k + 1));
            reach.put(e.getKey(), m);
        }
    }

    public Table table() { return table; }
    public Places places() { return places; }
    public Restaurant restaurant(String id) { return id == null ? null : byId.get(id); }

    /** Distância pelas ruas do restaurante até o endereço (m), ou null se ele não atende lá. */
    public Integer meters(String restaurant, int spot) {
        Map<Integer, Integer> m = reach.get(restaurant);
        return m == null ? null : m.get(spot);
    }

    public Level level(int level) {
        return table.levels().get(Math.max(1, Math.min(table.levels().size(), level)) - 1);
    }

    public int maxLevel() { return table.levels().size(); }

    public long cycleAt(long epochMillis) { return Math.floorDiv(epochMillis / 1000, table.cycleSeconds()); }

    public static double round3(double v) { return Math.round(v * 1000) / 1000.0; }

    /** Nível pelo XP e pela avaliação; nunca desce (prev). */
    public int levelFor(long xp, double rating, int prev) {
        int level = 1;
        for (Level l : table.levels()) if (xp >= l.minXp() && rating >= l.minRating() - 1e-9) level = l.level();
        return Math.max(Math.max(1, prev), level);
    }

    /** Preparo dentro dos limites. */
    public int prepOf(Order o) {
        Time t = table.time();
        return Math.max(t.prepMin(), Math.min(t.prepMax() + 5 * t.prepPerSize(), o.prep()));
    }

    /** Prazo em segundos, contado da retirada. */
    public long deadlineOf(String special, int meters) {
        Time t = table.time();
        Special s = special == null ? null : table.specials().get(special);
        return Math.round((meters / t.avgSpeed() + t.margin()) * (s == null ? 1 : s.timeFactor()));
    }

    /** Motivo de recusa do pedido para quem tem esse nível e essa avaliação, ou null. */
    public String validate(Order o, int level, double rating, long nowMillis) {
        if (o == null || o.id() == null || o.id().isBlank() || o.id().length() > 80) return "Pedido inválido.";
        Restaurant r = restaurant(o.restaurant());
        if (r == null || !r.city().equals(o.city())) return "Restaurante inválido.";
        if (level < r.minLevel()) return "Restaurante exclusivo para " + level(r.minLevel()).name().toLowerCase() + " ou acima.";
        if (!o.city().equals(o.destCity())) return "Entregas entre cidades ainda não estão abertas.";
        Integer m = meters(r.id(), o.spot());
        if (m == null) return "Endereço fora da área de entrega.";
        Level l = level(level);
        if (m > l.maxKm() * 1000) return "Entrega longa demais para o seu nível.";
        if (o.size() < 1 || o.size() > l.maxSize()) return "Pedido grande demais para o seu nível.";
        Category cat = table.categories().get(r.cat());
        if (cat == null || cat.menu().stream().noneMatch(e -> e.get(0).equals(o.kind()))) return "Prato inválido.";
        if (o.items() == null || o.items().length() > 90) return "Pedido inválido.";
        if (o.special() != null) {
            Special s = table.specials().get(o.special());
            if (s == null || level < s.minLevel() || rating < s.minRating() - 1e-9 || o.size() < s.minSize()) return "Entrega especial indisponível.";
        }
        long cycle = cycleAt(nowMillis);
        if (o.cycle() < cycle - 2 || o.cycle() > cycle + 1) return "Este pedido já saiu da lista.";
        return null;
    }

    /**
     * Entrega feita `elapsed` s depois da retirada com `impacts` batidas fortes. level, rating e streak: da carreira antes
     * da entrega. Mesmas contas de DeliveryRules.settle (jogo).
     */
    public Settlement settle(Order o, int meters, int level, double rating, int streak, double elapsed, int impacts) {
        Pay p = table.pay();
        Xp x = table.xp();
        Rating rt = table.rating();
        Special s = o.special() == null ? null : table.specials().get(o.special());
        Category cat = table.categories().get(restaurant(o.restaurant()).cat());
        double base = (p.flat() + p.perKm() * meters / 1000) * p.sizeMult().get(o.size() - 1) * cat.mult();
        double levelMult = level(level).payMult(), special = s == null ? 0 : s.bonus();
        long deadline = deadlineOf(o.special(), meters);
        double ratio = Math.max(0, elapsed) / deadline;
        double timeFactor = ratio <= p.earlyFrac() ? 1 + p.earlyBonus() : ratio <= 1 ? 1
                : Math.max(p.lateFloor(), 1 - (ratio - 1) / p.lateSpan() * (1 - p.lateFloor()));
        int lateStep = 0;
        for (double step : rt.lateSteps()) if (ratio > step) lateStep++;
        int hits = Math.max(0, Math.min(10, impacts));
        double raw = 5 - lateStep - hits * rt.impact() * (s != null && s.impactMult() != null ? s.impactMult() : 1);
        double stars = Math.round(Math.max(1, Math.min(5, raw)) * 2) / 2.0;
        boolean onTime = ratio <= 1;
        double bonusRating = rating >= p.ratingBonusMin() - 1e-9 && stars >= 4 ? p.ratingBonus() : 0;
        double bonusStreak = onTime ? p.streakBonus() * Math.min(streak, p.streakMax()) : 0;
        double levelBase = base * levelMult, withSpecial = levelBase * (1 + special), timed = withSpecial * timeFactor;
        long pay = Math.max(1, Math.min(p.maxPay(), Math.round(timed * (1 + bonusRating + bonusStreak))));
        double km = meters / 1000.0;
        long xp = Math.round((x.flat() + x.perKm() * km) * p.sizeMult().get(o.size() - 1) * (onTime ? x.onTime() : 1) * (s != null ? x.special() : 1));
        long pb = Math.round(levelBase), ps = Math.round(withSpecial - levelBase), pt = Math.round(timed - withSpecial);
        return new Settlement(pay, xp, stars, onTime, round3(ratio), deadline, new Parts(pb, ps, pt, pay - pb - ps - pt), bonusRating, bonusStreak);
    }

    /** Média móvel da avaliação depois de uma nota. */
    public double rate(double rating, double stars) {
        return round3(rating + table.rating().alpha() * (stars - rating));
    }
}
