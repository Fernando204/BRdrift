package br.com.cargame.auth;

import java.time.Instant;

/**
 * Onde o jogador estava no modo online quando saiu: o mapa, o carro (posição e rumo) e, se estava a pé,
 * onde ele estava. Ao entrar de novo numa sala com o mesmo mapa (ou ligado pelo túnel), o jogo volta para lá.
 */
public record SavedPosition(String map, double carX, double carZ, double carH,
                            boolean onFoot, double x, double z, double h, Instant savedAt) {}
