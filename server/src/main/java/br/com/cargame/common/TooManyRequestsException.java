package br.com.cargame.common;

import org.springframework.http.HttpStatus;

/** Tentativas demais: 429 com o tempo de espera em segundos. */
public class TooManyRequestsException extends ApiException {
    private final long retryAfter;

    public TooManyRequestsException(String message, long retryAfter) {
        super(HttpStatus.TOO_MANY_REQUESTS, "rate_limited", message);
        this.retryAfter = retryAfter;
    }

    public long retryAfter() { return retryAfter; }
}
