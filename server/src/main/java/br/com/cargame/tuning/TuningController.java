package br.com.cargame.tuning;

import br.com.cargame.auth.CurrentUser;
import br.com.cargame.garage.GarageController.Result;
import br.com.cargame.garage.ProfileService;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Desempenho na oficina (troca de motor, turbo, peças de motor e de chassi, pressão do turbo, kit e cilindro de nitro) e
 * o uso do nitro fora das salas.
 */
@RestController
@RequestMapping("/api")
public class TuningController {
    private final TuningService tuning;
    private final NitroService nitro;
    private final ProfileService profiles;

    public TuningController(TuningService tuning, NitroService nitro, ProfileService profiles) {
        this.tuning = tuning;
        this.nitro = nitro;
        this.profiles = profiles;
    }

    public record TurboRequest(String carId, int level) {}
    public record CarRequest(String carId) {}
    public record NitroRequest(String carId, boolean on) {}
    public record PartRequest(String carId, String part, int option) {}
    public record BoostRequest(String carId, Double bar) {}
    public record ThrustersRequest(String carId, int level) {}
    public record EngineRequest(String carId, String engine) {}

    /** Troca de motor: engine é o motor que fica no carro (null ou o id do original = original). */
    @PostMapping("/garage/engine")
    public Result engine(@CurrentUser String userId, @RequestBody EngineRequest body) {
        long cost = tuning.engine(userId, body.carId(), body.engine());
        return new Result(profiles.profile(userId), cost);
    }

    /** Turbo: level é o nível que fica no carro (0 = original). */
    @PostMapping("/garage/turbo")
    public Result turbo(@CurrentUser String userId, @RequestBody TurboRequest body) {
        long cost = tuning.turbo(userId, body.carId(), body.level());
        return new Result(profiles.profile(userId), cost);
    }

    /** Peça de motor: option é a opção que fica no carro (0 = original). */
    @PostMapping("/garage/part")
    public Result part(@CurrentUser String userId, @RequestBody PartRequest body) {
        long cost = tuning.part(userId, body.carId(), body.part(), body.option());
        return new Result(profiles.profile(userId), cost);
    }

    /** Pressão do turbo na ECU programável (bar; null volta para a da wastegate). De graça. */
    @PostMapping("/garage/boost")
    public Result boost(@CurrentUser String userId, @RequestBody BoostRequest body) {
        tuning.boost(userId, body.carId(), body.bar());
        return new Result(profiles.profile(userId), 0);
    }

    /** Ultra propulsores (caminhão): level é o nível que fica instalado (0 = nenhum). */
    @PostMapping("/garage/thrusters")
    public Result thrusters(@CurrentUser String userId, @RequestBody ThrustersRequest body) {
        long cost = tuning.thrusters(userId, body.carId(), body.level());
        return new Result(profiles.profile(userId), cost);
    }

    @PostMapping("/garage/nitro-kit")
    public Result nitroKit(@CurrentUser String userId, @RequestBody CarRequest body) {
        long cost = tuning.nitroKit(userId, body.carId());
        return new Result(profiles.profile(userId), cost);
    }

    @PostMapping("/garage/nitro-tank")
    public Result nitroTank(@CurrentUser String userId, @RequestBody CarRequest body) {
        long cost = tuning.nitroTank(userId, body.carId());
        return new Result(profiles.profile(userId), cost);
    }

    /** Apertou (on) ou soltou o nitro, fora das salas online. Devolve o que resta no cilindro. */
    @PostMapping("/nitro")
    public NitroService.NitroState use(@CurrentUser String userId, @RequestBody NitroRequest body) {
        return nitro.use(userId, body.carId(), body.on());
    }
}
