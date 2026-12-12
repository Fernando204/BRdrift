package br.com.cargame.freight;

import java.time.Instant;

/**
 * Onde a carreta do jogador ficou: o mapa e a posição dela (pino-rei) e o rumo. coupled: estava engatada (então segue o
 * cavalo ao voltar e x, z, h não valem). Ao entrar de novo no jogo a carreta desengatada volta exatamente para esse lugar.
 */
public record SavedTrailer(String map, double x, double z, double h, boolean coupled, Instant savedAt) {}
