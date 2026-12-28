package br.com.cargame.auth;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** De onde veio o acesso: IP e o que dá para reconhecer do User-Agent (null: não identificado). */
public record ClientInfo(String ip, String userAgent, String device, String browser, String os) {
    private static final int MAX_UA = 300;
    private static final Pattern ANDROID = Pattern.compile("Android (\\d+)?[^;)]*(?:; ([^;]+?)(?= Build/|;|\\) (?:AppleWebKit|Gecko)|\\)$))?");

    public static ClientInfo of(String ip, String rawUserAgent) {
        String ua = rawUserAgent == null ? "" : rawUserAgent.replaceAll("\\p{Cntrl}", " ").strip();
        if (ua.length() > MAX_UA) ua = ua.substring(0, MAX_UA);
        return ua.isEmpty() ? new ClientInfo(ip, null, null, null, null) : new ClientInfo(ip, ua, device(ua), browser(ua), os(ua));
    }

    /** Mesmo aparelho e navegador? (aviso de novo acesso; o IP muda o tempo todo no celular e não conta) */
    public String fingerprint() {
        return device + "|" + browser + "|" + os;
    }

    private static String device(String ua) {
        Matcher m = ANDROID.matcher(ua);
        if (m.find()) {
            String model = m.group(2) == null ? "" : m.group(2).strip();
            // navegadores novos mandam "K" no lugar do modelo; "wv" é a marca de WebView
            return model.length() < 2 || model.equals("wv") || model.equals("Mobile") || model.equals("Tablet") || model.startsWith("rv:") ? "Celular ou tablet Android" : model;
        }
        if (ua.contains("iPhone")) return "iPhone";
        if (ua.contains("iPad")) return "iPad";
        if (ua.contains("Windows") || ua.contains("Macintosh") || ua.contains("X11") || ua.contains("CrOS")) return "Computador";
        return null;
    }

    private static String os(String ua) {
        Matcher m = ANDROID.matcher(ua);
        if (m.find()) return m.group(1) == null ? "Android" : "Android " + m.group(1);
        if (ua.contains("iPhone") || ua.contains("iPad")) return "iOS";
        if (ua.contains("Windows")) return "Windows";
        if (ua.contains("CrOS")) return "ChromeOS";
        if (ua.contains("Macintosh")) return "macOS";
        if (ua.contains("Linux") || ua.contains("X11")) return "Linux";
        return null;
    }

    private static String browser(String ua) {   // a ordem importa: quase todos também dizem "Chrome" e "Safari"
        if (ua.contains("BRDriftApp/")) return "Aplicativo BRdrift";
        if (ua.contains("Edg")) return "Edge";
        if (ua.contains("OPR/") || ua.contains("Opera")) return "Opera";
        if (ua.contains("SamsungBrowser/")) return "Samsung Internet";
        if (ua.contains("Firefox/") || ua.contains("FxiOS/")) return "Firefox";
        if (ua.contains("Chrome/") || ua.contains("CriOS/")) return "Chrome";
        if (ua.contains("Safari/")) return "Safari";
        return null;
    }
}
