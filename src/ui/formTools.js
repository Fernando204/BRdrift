import { waitText } from './accountText.js';

/** Trava o botão e mostra as divisas enquanto a tarefa roda. Um segundo clique no meio não faz nada. */
export async function whileBusy(button, task) {
  if (button.disabled) return;
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  const marks = document.createElement('span');
  marks.className = 'divisas';
  marks.innerHTML = '<i></i><i></i><i></i>';
  button.append(marks);
  try {
    return await task();
  } finally {
    marks.remove();
    button.removeAttribute('aria-busy');
    if (!button.dataset.wait) button.disabled = false;
  }
}

/** Botão de reenviar: fica travado com a contagem até poder pedir de novo. */
export class ResendButton {
  constructor(button, label = 'Reenviar e-mail') {
    this.button = button;
    this.label = label;
    this.timer = 0;
    this.#ready();
  }

  wait(seconds = 60) {
    const until = Date.now() + seconds * 1000;
    clearInterval(this.timer);
    const tick = () => {
      const left = (until - Date.now()) / 1000;
      if (left <= 0) return this.#ready();
      this.button.dataset.wait = '1';
      this.button.disabled = true;
      this.button.textContent = `Reenviar em ${waitText(left)}`;
    };
    this.timer = setInterval(tick, 1000);
    tick();
  }

  #ready() {
    clearInterval(this.timer);
    delete this.button.dataset.wait;
    this.button.disabled = false;
    this.button.textContent = this.label;
  }
}

/** Escreve um aviso numa linha de status (erro ou sucesso). */
export function say(el, text, ok = false) {
  el.textContent = text;
  el.classList.toggle('ok', ok);
}
