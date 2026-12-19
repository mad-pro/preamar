/** Freia tentativas repetidas. Vive na memória: o processo é um só, e reiniciar zera. */
export class Limite {
  readonly #max: number;
  readonly #janela: number;
  readonly #vezes = new Map<string, number[]>();

  constructor(max: number, janelaMs: number) {
    this.#max = max;
    this.#janela = janelaMs;
  }

  /** Conta uma tentativa. Devolve 0 se pode seguir, ou quantos segundos esperar. */
  tentar(chave: string, agora = Date.now()): number {
    const vivas = (this.#vezes.get(chave) ?? []).filter((t) => agora - t < this.#janela);
    if (vivas.length >= this.#max) {
      this.#vezes.set(chave, vivas);
      return Math.max(1, Math.ceil((vivas[0]! + this.#janela - agora) / 1000));
    }
    vivas.push(agora);
    this.#vezes.delete(chave);
    this.#vezes.set(chave, vivas);
    if (this.#vezes.size > 5000) for (const k of [...this.#vezes.keys()].slice(0, 1000)) this.#vezes.delete(k);
    return 0;
  }

  esquecer(chave: string) {
    this.#vezes.delete(chave);
  }
}
