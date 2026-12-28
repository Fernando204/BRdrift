package br.com.cargame.mail;

/** E-mail pronto: assunto, versão em texto puro e versão em HTML. */
public record Mail(String subject, String text, String html) {}
