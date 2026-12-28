package br.com.cargame.aviation;

import br.com.cargame.auth.UserAccount;
import br.com.cargame.auth.UserAccountRepository;
import br.com.cargame.common.ApiException;
import br.com.cargame.common.Retry;
import br.com.cargame.garage.GarageService;
import br.com.cargame.garage.ProfileService;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;
import org.springframework.stereotype.Service;

/**
 * Compra de aviões e hangares, retirada e guarda.
 *
 * Um avião está sempre registrado num hangar do jogador, com a vaga reservada; sair com ele só marca qual está fora (um por
 * vez). Assim, se o jogo fechar ou a internet cair no meio do voo, ele continua na vaga: não some nem aparece duas vezes.
 * Cada operação lê, altera e grava um documento só, com @Version: dois pedidos juntos não gastam o mesmo saldo nem a mesma vaga.
 */
@Service
public class AviationService {
    private final UserAccountRepository users;
    private final ProfileService profiles;
    private final AviationCatalog catalog;

    public AviationService(UserAccountRepository users, ProfileService profiles, AviationCatalog catalog) {
        this.users = users;
        this.profiles = profiles;
        this.catalog = catalog;
    }

    /** aircraftOut: o avião fora do hangar (null: nenhum). */
    public record Aviation(List<OwnedAircraft> aircraft, List<String> hangars, String aircraftOut) {}
    public record Purchase(Aviation aviation, long coins, long cost, String aircraftId) {}

    public Aviation view(String userId) { return view(profiles.account(userId)); }

    private static Aviation view(UserAccount u) {
        return new Aviation(List.copyOf(u.getAircraft()), List.copyOf(u.getHangars()), u.getAircraftOut());
    }

    public Purchase buyHangar(String userId, String hangar) {
        AviationCatalog.Hangar h = catalog.hangar(hangar);
        UserAccount u = change(userId, user -> {
            if (user.getHangars().contains(hangar)) throw ApiException.conflict("hangar_owned", "Esse hangar já é seu.");
            GarageService.charge(user, h.price());
            user.getHangars().add(hangar);
        });
        return new Purchase(view(u), u.getCoins(), h.price(), null);
    }

    /** Compra um avião e entrega no hangar escolhido, que precisa de vaga. */
    public Purchase buyAircraft(String userId, String model, String color, String hangar) {
        AviationCatalog.Aircraft a = catalog.aircraft(model);
        String paint = color == null ? a.colors().get(0) : color.toLowerCase();
        if (!a.colors().contains(paint)) throw ApiException.badRequest("invalid_color", "Essa pintura não existe para este avião.");
        String[] id = new String[1];
        UserAccount u = change(userId, user -> {
            int bay = vacancy(user, hangar);
            GarageService.charge(user, a.price());
            id[0] = newId(user);
            user.getAircraft().add(new OwnedAircraft(id[0], model, paint, hangar, bay));
        });
        return new Purchase(view(u), u.getCoins(), a.price(), id[0]);
    }

    /** Tira do hangar um avião guardado nele. Só um avião fica fora por vez. */
    public Aviation takeOut(String userId, String aircraftId, String hangar) {
        return view(change(userId, user -> {
            owned(user, hangar);
            OwnedAircraft a = aircraft(user, aircraftId);
            if (user.getAircraftOut() != null) throw ApiException.conflict("aircraft_out", "Você já tem um avião fora do hangar: guarde-o antes.");
            if (!hangar.equals(a.getHangar())) throw ApiException.badRequest("aircraft_not_here", "Esse avião está em outro hangar.");
            user.setAircraftOut(a.getId());
        }));
    }

    /** Guarda o avião que está fora neste hangar: na vaga dele ou, se é outro hangar do jogador, numa vaga livre. */
    public Aviation store(String userId, String hangar) {
        return view(change(userId, user -> {
            owned(user, hangar);
            if (user.getAircraftOut() == null) throw ApiException.badRequest("no_aircraft_out", "Você não está com nenhum avião fora do hangar.");
            OwnedAircraft a = aircraft(user, user.getAircraftOut());
            if (!hangar.equals(a.getHangar())) a.park(hangar, vacancy(user, hangar));
            user.setAircraftOut(null);
        }));
    }

    /** Avião abandonado, acidentado ou esquecido por uma queda de conexão: volta para a vaga dele. Repetir não muda nada. */
    public Aviation recover(String userId) {
        UserAccount now = profiles.account(userId);
        return view(now.getAircraftOut() == null ? now : change(userId, user -> user.setAircraftOut(null)));
    }

    /** Avião com que o jogador está fora (para a sala desenhar o modelo certo), ou null. */
    public Map<String, String> outLook(String userId) {
        UserAccount u = profiles.account(userId);
        return u.getAircraft().stream().filter(a -> a.getId().equals(u.getAircraftOut())).findFirst()
                .map(a -> Map.of("model", a.getModel(), "color", a.getColor())).orElse(null);
    }

    private UserAccount change(String userId, Consumer<UserAccount> rule) {
        return Retry.onConflict(() -> {
            UserAccount user = profiles.account(userId);
            rule.accept(user);
            return users.save(user);
        });
    }

    private void owned(UserAccount user, String hangar) {
        catalog.hangar(hangar);
        if (!user.getHangars().contains(hangar)) throw ApiException.badRequest("hangar_not_owned", "Esse hangar não é seu.");
    }

    private int vacancy(UserAccount user, String hangar) {
        if (hangar == null) throw ApiException.badRequest("no_hangar", "Compre um hangar para guardar o avião.");
        owned(user, hangar);
        for (int bay = 0; bay < catalog.capacity(); bay++) {
            final int b = bay;
            if (user.getAircraft().stream().noneMatch(a -> hangar.equals(a.getHangar()) && a.getBay() == b)) return bay;
        }
        throw ApiException.badRequest("hangar_full", "Esse hangar está cheio.");
    }

    private static OwnedAircraft aircraft(UserAccount user, String id) {
        return user.getAircraft().stream().filter(a -> a.getId().equals(id)).findFirst()
                .orElseThrow(() -> ApiException.badRequest("aircraft_not_owned", "Você não tem esse avião."));
    }

    private static String newId(UserAccount user) {
        String id;
        do id = "a" + ProfileService.newCarId(user).substring(1); while (hasId(user, id));
        return id;
    }

    private static boolean hasId(UserAccount user, String id) {
        return user.getAircraft().stream().anyMatch(a -> a.getId().equals(id));
    }
}
