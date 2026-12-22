package br.com.cargame.delivery;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import br.com.cargame.delivery.DeliveryRules.Order;
import br.com.cargame.delivery.DeliveryRules.Settlement;
import org.junit.jupiter.api.Test;

/** Regras das entregas: as mesmas contas do jogo (valores de referência iguais aos de test/Delivery.test.js). */
class DeliveryRulesTest {
    final DeliveryRules rules;

    DeliveryRulesTest() throws Exception { rules = new DeliveryRules(); }

    static Order order(String id, String rest, String city, int spot, int meters, String kind, int size, String special) {
        return new Order(id, rest, city, city, spot, meters, kind, size, "x", special, 20, 1);
    }

    @Test
    void tabelas_carregadas_com_sete_cidades_e_48_restaurantes() {
        assertEquals(7, rules.places().cities().size());
        assertEquals(48, rules.places().restaurants().size());
        assertEquals(5, rules.maxLevel());
        assertEquals(1343, rules.meters("salto-brasa-burger", 5));
        assertNull(rules.meters("salto-brasa-burger", 99999));
    }

    @Test
    void pagamento_prazo_e_avaliacao_iguais_aos_do_jogo() {
        Order a = order("a", "salto-brasa-burger", "salto", 5, 1343, "hamburguer", 2, null);
        assertEquals(216, rules.deadlineOf(null, 1343));
        Settlement s = rules.settle(a, 1343, 1, 5, 0, 216 * 0.5, 0);
        assertEquals(76, s.pay());
        assertEquals(69, s.xp());
        assertEquals(5, s.stars());
        assertTrue(s.onTime());
        assertEquals(new DeliveryRules.Parts(65, 0, 7, 4), s.parts());

        Order b = order("b", "jua-fogao-a-lenha", "jua", 10, 778, "marmita", 3, "expresso");
        assertEquals(110, rules.deadlineOf("expresso", 778));
        s = rules.settle(b, 778, 3, 4.5, 3, 110 * 1.25, 1);
        assertEquals(75, s.pay());
        assertEquals(63, s.xp());
        assertEquals(2.5, s.stars());
        assertFalse(s.onTime());
        assertEquals(new DeliveryRules.Parts(66, 20, -11, 0), s.parts());

        Order c = order("c", "praia-taco-surf", "praia", 3, 688, "mexicano", 4, "fragil");
        assertEquals(147, rules.deadlineOf("fragil", 688));
        s = rules.settle(c, 688, 4, 4.8, 7, 100, 2);
        assertEquals(120, s.pay());
        assertEquals(82, s.xp());
        assertEquals(3, s.stars());
        assertEquals(0.2, s.bonusStreak(), 1e-9);
        assertEquals(new DeliveryRules.Parts(73, 18, 9, 20), s.parts());
    }

    @Test
    void atraso_reduz_o_pagamento_ate_a_metade_e_nunca_passa_do_teto() {
        Order a = order("a", "salto-brasa-burger", "salto", 5, 1343, "hamburguer", 2, null);
        long onTime = rules.settle(a, 1343, 1, 4, 0, 200, 0).pay();
        long late = rules.settle(a, 1343, 1, 4, 0, 216 * 1.5, 0).pay();
        long veryLate = rules.settle(a, 1343, 1, 4, 0, 216 * 2.9, 0).pay();
        assertTrue(late < onTime && veryLate < late, onTime + " > " + late + " > " + veryLate);
        assertEquals(Math.round(onTime * 0.5), veryLate, 1.0);
        for (int lv = 1; lv <= 5; lv++)
            assertTrue(rules.settle(order("z", "salto-boi-na-brasa", "salto", 5, 8000, "marmita", 5, "vip"), 8000, lv, 5, 9, 10, 0).pay() <= rules.table().pay().maxPay());
    }

    @Test
    void nivel_por_xp_e_avaliacao_e_nunca_desce() {
        assertEquals(2, rules.levelFor(1500, 3.9, 1));
        assertEquals(3, rules.levelFor(1500, 4.0, 1));
        assertEquals(3, rules.levelFor(100, 5, 3));
        assertEquals(5, rules.levelFor(9000, 4.7, 1));
        assertEquals(4.76, rules.rate(5, 3), 1e-9);
    }

    @Test
    void pedido_validado_pela_tabela_e_pelo_nivel() {
        long now = 1000L * 180 * 1000;   // rodada 1000
        Order ok = new Order("salto-brasa-burger~1000~0", "salto-brasa-burger", "salto", "salto", 5, 1343, "hamburguer", 2, "Combo", null, 20, 1000);
        assertNull(rules.validate(ok, 2, 5, now));
        assertNotNull(rules.validate(ok, 1, 5, now), "1,3 km é o alcance do iniciante");
        assertNotNull(rules.validate(new Order("x", "salto-brasa-burger", "salto", "jua", 5, 1343, "hamburguer", 1, "x", null, 20, 1000), 5, 5, now));
        assertNotNull(rules.validate(new Order("x", "salto-brasa-burger", "salto", "salto", 5, 1343, "pizza", 1, "x", null, 20, 1000), 5, 5, now));
        assertNotNull(rules.validate(new Order("x", "salto-sakura", "salto", "salto", 5, 1343, "japones", 1, "x", null, 20, 1000), 2, 5, now), "exclusivo");
        assertNotNull(rules.validate(new Order("x", "salto-brasa-burger", "salto", "salto", 5, 1343, "hamburguer", 4, "x", null, 20, 1000), 2, 5, now), "grande demais");
        assertNotNull(rules.validate(new Order("x", "salto-brasa-burger", "salto", "salto", 5, 1343, "hamburguer", 1, "x", "vip", 20, 1000), 4, 5, now), "VIP só no elite");
        assertNotNull(rules.validate(new Order("x", "salto-brasa-burger", "salto", "salto", 5, 1343, "hamburguer", 1, "x", "expresso", 20, 1000), 2, 3.8, now), "expressa pede 4,0");
        assertNotNull(rules.validate(new Order("x", "salto-brasa-burger", "salto", "salto", 5, 1343, "hamburguer", 1, "x", null, 20, 990), 5, 5, now), "rodada velha");
    }
}
