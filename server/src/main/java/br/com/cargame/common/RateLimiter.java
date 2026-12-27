package br.com.cargame.common;

import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.LongSupplier;

/** Limite de frequência em memória: no máximo `max` ações por chave a cada `windowMs` (janela deslizante). */
public class RateLimiter {
    private static final int SWEEP_AT = 2_000;

    private final int max;
    private final long windowMs;
    private final LongSupplier clock;
    private final Map<String, Deque<Long>> hits = new ConcurrentHashMap<>();

    public RateLimiter(int max, long windowMs) { this(max, windowMs, System::currentTimeMillis); }

    public RateLimiter(int max, long windowMs, LongSupplier clock) {
        this.max = max;
        this.windowMs = windowMs;
        this.clock = clock;
    }

    /** Conta mais uma ação; false se passou do limite (a recusada não conta). */
    public boolean allow(String key) {
        long now = clock.getAsLong();
        if (hits.size() > SWEEP_AT) hits.values().removeIf(q -> { synchronized (q) { return q.isEmpty() || now - q.peekLast() > windowMs; } });
        Deque<Long> q = hits.computeIfAbsent(key, k -> new ArrayDeque<>());
        synchronized (q) {
            while (!q.isEmpty() && now - q.peekFirst() > windowMs) q.pollFirst();
            if (q.size() >= max) return false;
            q.addLast(now);
            return true;
        }
    }
}
