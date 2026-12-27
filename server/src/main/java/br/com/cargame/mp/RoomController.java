package br.com.cargame.mp;

import br.com.cargame.auth.CurrentUser;
import br.com.cargame.garage.ProfileService;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Lista e criação de salas (a entrada acontece pelo WebSocket, mensagem "join"). */
@RestController
@RequestMapping("/api/rooms")
public class RoomController {
    private final RoomService rooms;
    private final ProfileService profiles;

    public RoomController(RoomService rooms, ProfileService profiles) {
        this.rooms = rooms;
        this.profiles = profiles;
    }

    public record CreateRoom(String name, String password, String map) {}

    @GetMapping
    public List<RoomService.RoomInfo> list(@CurrentUser String userId) {
        return rooms.list(userId);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public RoomService.RoomInfo create(@CurrentUser String userId, @RequestBody CreateRoom body) {
        Room room = rooms.create(userId, body.name(), body.password(), body.map());
        return rooms.info(room, userId);
    }

    public record CreateSession(String map) {}

    /** Sessão só para convidados: quem quer rodar com os amigos sem combinar senha. */
    @PostMapping("/session")
    @ResponseStatus(HttpStatus.CREATED)
    public RoomService.RoomInfo session(@CurrentUser String userId, @RequestBody CreateSession body) {
        Room room = rooms.createForGuests(userId, "Sessão de " + profiles.username(userId), body.map(), Integer.MAX_VALUE);
        return rooms.info(room, userId);
    }
}
