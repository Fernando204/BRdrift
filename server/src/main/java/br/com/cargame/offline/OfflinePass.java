package br.com.cargame.offline;

import java.time.Instant;

/**
 * Um aparelho que pode jogar na conta sem internet. Fica dentro do documento do jogador: o que a fila dele pagou e o número
 * da última atividade recebida são gravados juntos, então reenviar a mesma fila nunca paga de novo.
 */
public class OfflinePass {
    /** Id que o aparelho sorteou para ele. */
    private String device;
    /** Número da última atividade da fila que já entrou na conta. */
    private long lastSeq;
    /** Até onde o tempo do aparelho já foi usado: a próxima atividade só pode ter acontecido depois. */
    private Instant from;
    /** Fim do último drift e da última corrida ou táxi: dois não cabem no mesmo tempo. */
    private Instant driftUntil, workUntil;
    private Instant seenAt;

    protected OfflinePass() {}

    public OfflinePass(String device, Instant now) {
        this.device = device;
        renew(now);
        seenAt = now;
    }

    /** O aparelho está com a fila vazia: o tempo sem internet começa a contar de agora. */
    public void renew(Instant now) { from = driftUntil = workUntil = now; }

    public String getDevice() { return device; }
    public long getLastSeq() { return lastSeq; }
    public Instant getFrom() { return from; }
    public Instant getDriftUntil() { return driftUntil; }
    public void setDriftUntil(Instant at) { driftUntil = at; }
    public Instant getWorkUntil() { return workUntil; }
    public void setWorkUntil(Instant at) { workUntil = at; }
    public Instant getSeenAt() { return seenAt; }
    public void setSeenAt(Instant at) { seenAt = at; }

    /** Atividade `seq`, acontecida em `at`, já foi tratada (paga ou recusada). */
    public void advance(long seq, Instant at) {
        lastSeq = seq;
        from = at;
    }
}
