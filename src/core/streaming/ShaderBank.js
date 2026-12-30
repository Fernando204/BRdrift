/**
 * Programas de shader que continuam prontos depois que o último material que os usava foi descartado.
 *
 * O Three.js destrói o programa junto com esse material. Sair de uma cidade apagava os shaders de asfalto, prédios e árvores,
 * e a cidade seguinte (que usa os mesmos) compilava tudo de novo: era a maior parte da espera dos túneis. O banco conta como
 * mais um usuário de cada programa; passando de `limit`, solta os que não servem a ninguém há mais tempo.
 */
export class ShaderBank {
  constructor(gl, limit = 480) {
    this.gl = gl;
    this.limit = limit;
    this.held = new Set();       // do usado há mais tempo para o mais recente
  }

  /** Guarda os programas de agora (chamar depois de compilar) e solta os antigos que passam do limite. */
  keep() {
    const programs = this.gl.info.programs;
    if (!programs) return;
    const live = new Set(programs);
    for (const p of this.held) if (!live.has(p)) this.held.delete(p);          // contexto WebGL refeito
    for (const p of programs) {
      // ShaderMaterial próprio: a chave leva o número do código dele, que morre com o material
      if (p.type === 'ShaderMaterial' || p.type === 'RawShaderMaterial') continue;
      if (!this.held.has(p)) p.usedTimes++, this.held.add(p);
      else if (p.usedTimes > 1) this.held.delete(p), this.held.add(p);         // em uso: volta para o fim da fila
    }
    for (const p of this.held) {
      if (this.held.size <= this.limit) break;
      if (p.usedTimes > 1) continue;
      this.held.delete(p);
      // o mesmo que releaseProgram() do Three.js faz com o último usuário
      const i = programs.indexOf(p);
      programs[i] = programs[programs.length - 1], programs.pop();
      p.usedTimes = 0, p.destroy();
    }
  }
}
