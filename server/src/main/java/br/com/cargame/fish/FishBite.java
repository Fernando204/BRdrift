package br.com.cargame.fish;

import java.time.Instant;

/**
 * Linha na água: o peixe que vai morder (sorteado pelo servidor ao lançar), quando ele morde e quando
 * o jogador fisgou (null: ainda não). Um lance novo troca o peixe; pegar o peixe limpa.
 */
public record FishBite(String species, double weightKg, Instant biteAt, Instant hookedAt) {}
