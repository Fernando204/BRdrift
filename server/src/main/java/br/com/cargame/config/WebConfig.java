package br.com.cargame.config;

import br.com.cargame.auth.AuthInterceptor;
import br.com.cargame.auth.CsrfInterceptor;
import java.nio.file.Path;
import java.util.List;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.CacheControl;
import org.springframework.web.method.support.HandlerMethodArgumentResolver;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.ViewControllerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * - Serve o jogo (index.html, conta.html, baixar.html, baixar/, dist/, assets/, src/styles/) a partir da pasta do projeto. Só essas
 *   pastas ficam públicas: o código do servidor, os arquivos do Blender etc. não são expostos.
 * - Exige login em /api/**, exceto criar conta, entrar, recuperar a senha, catálogo e ranking.
 * - Recusa pedidos que mudam algo vindos de outros sites (CSRF).
 */
@Configuration
public class WebConfig implements WebMvcConfigurer {
    private final GameProperties props;
    private final AuthInterceptor auth;
    private final CsrfInterceptor csrf;

    public WebConfig(GameProperties props, AuthInterceptor auth, CsrfInterceptor csrf) {
        this.props = props;
        this.auth = auth;
        this.csrf = csrf;
    }

    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {
        String root = Path.of(props.staticDir()).toAbsolutePath().normalize().toUri().toString();
        CacheControl revalidate = CacheControl.noCache();   // o navegador confere a versão a cada carga (sem cache velho)
        registry.addResourceHandler("/index.html").addResourceLocations(root).setCacheControl(revalidate);
        registry.addResourceHandler("/conta.html").addResourceLocations(root).setCacheControl(revalidate);
        registry.addResourceHandler("/baixar.html").addResourceLocations(root).setCacheControl(revalidate);
        registry.addResourceHandler("/baixar/*.apk", "/baixar/*.svg").addResourceLocations(root + "baixar/").setCacheControl(revalidate);
        registry.addResourceHandler("/baixar/fotos/**").addResourceLocations(root + "baixar/fotos/").setCacheControl(revalidate);
        registry.addResourceHandler("/dist/**").addResourceLocations(root + "dist/").setCacheControl(revalidate);
        registry.addResourceHandler("/assets/**").addResourceLocations(root + "assets/").setCacheControl(revalidate);
        registry.addResourceHandler("/src/styles/**").addResourceLocations(root + "src/styles/").setCacheControl(revalidate);
    }

    @Override
    public void addViewControllers(ViewControllerRegistry registry) {
        registry.addViewController("/").setViewName("forward:/index.html");
        registry.addViewController("/baixar").setViewName("forward:/baixar.html");   // página do app Android
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(csrf).addPathPatterns("/api/**");   // antes do login: também protege entrar e criar conta
        registry.addInterceptor(auth).addPathPatterns("/api/**")
                .excludePathPatterns("/api/auth/**", "/api/catalog", "/api/aviation/catalog", "/api/taxi/rates", "/api/leaderboard");
    }

    @Override
    public void addArgumentResolvers(List<HandlerMethodArgumentResolver> resolvers) {
        resolvers.add(auth);
    }
}
