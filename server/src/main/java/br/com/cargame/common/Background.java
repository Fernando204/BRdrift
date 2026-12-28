package br.com.cargame.common;

import jakarta.annotation.PreDestroy;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * Tarefas fora do pedido HTTP (envio de e-mail). A resposta sai antes delas, então o tempo de resposta não revela se
 * um e-mail existe. A fila é limitada: num ataque, os e-mails a mais são descartados em vez de encher a memória.
 */
@Component
public class Background {
    private static final Logger log = LoggerFactory.getLogger(Background.class);
    private final ThreadPoolExecutor pool = new ThreadPoolExecutor(2, 2, 1, TimeUnit.MINUTES, new ArrayBlockingQueue<>(200), task -> {
        Thread t = new Thread(task, "segundo-plano");
        t.setDaemon(true);
        return t;
    });

    public void run(String what, Runnable task) {
        try {
            pool.execute(() -> {
                try {
                    task.run();
                } catch (RuntimeException e) {
                    log.error("Falhou em segundo plano: {} ({})", what, e.toString());
                }
            });
        } catch (RejectedExecutionException e) {
            log.error("Fila cheia, descartado: {}", what);
        }
    }

    @PreDestroy
    void stop() throws InterruptedException {   // o servidor vai reiniciar: termina de enviar o que já aceitou
        pool.shutdown();
        pool.awaitTermination(15, TimeUnit.SECONDS);
    }
}
