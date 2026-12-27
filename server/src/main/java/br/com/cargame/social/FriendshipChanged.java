package br.com.cargame.social;

/** Aviso interno (evento do Spring) de que algo mudou entre dois jogadores. action: as mesmas de Friendship.Entry. */
public record FriendshipChanged(String action, String by, String other) {}
