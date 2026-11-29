package br.com.cargame.fish;

import java.time.Instant;

/** Peixe na caixa térmica do jogador (até a venda na peixaria ou até ele soltar). */
public record CaughtFish(String id, String species, double weightKg, Instant caughtAt) {}
