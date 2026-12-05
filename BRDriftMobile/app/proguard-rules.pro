# Métodos chamados pelo JavaScript do jogo (window.BRDriftApp): o R8 não pode renomear nem remover.
-keepclassmembers class com.brdrift.mobile.GameBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keepattributes JavascriptInterface
