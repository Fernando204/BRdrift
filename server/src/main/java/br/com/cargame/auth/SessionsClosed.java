package br.com.cargame.auth;

import java.util.Set;

/** Sessões encerradas (evento do Spring): a conexão do multiplayer aberta por elas também cai. */
public record SessionsClosed(String userId, Set<String> sessionIds, String message) {}
