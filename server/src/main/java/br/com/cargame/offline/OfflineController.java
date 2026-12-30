package br.com.cargame.offline;

import br.com.cargame.auth.CurrentUser;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Jogar na conta sem internet (app Android): a cópia da conta que fica no aparelho e a entrega do que foi jogado. */
@RestController
@RequestMapping("/api/offline")
public class OfflineController {
    private final OfflineService offline;

    public OfflineController(OfflineService offline) {
        this.offline = offline;
    }

    /** renew: a fila do aparelho está vazia. */
    public record PassRequest(String device, boolean renew) {}

    @PostMapping("/pass")
    public OfflineService.Copy pass(@CurrentUser String userId, @RequestBody PassRequest body) {
        return offline.pass(userId, body.device(), body.renew());
    }

    @PostMapping("/sync")
    public OfflineService.Synced sync(@CurrentUser String userId, @RequestBody OfflineService.Queue body) {
        return offline.sync(userId, body);
    }
}
