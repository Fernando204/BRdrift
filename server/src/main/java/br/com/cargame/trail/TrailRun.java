package br.com.cargame.trail;

import java.time.Instant;

/** Desafio em andamento: aberto ao largar e fechado uma vez só (o id não vale de novo). */
public record TrailRun(String id, int level, Instant startedAt) {}
