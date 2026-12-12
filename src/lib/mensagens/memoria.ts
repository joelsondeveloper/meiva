import { DIAS_GUARDADOS, TEMPO_PROCESSANDO_MS, type RepositorioMensagens, type Reserva } from "./tipos";

type Linha = { user_id: string; chave: string; estado: "processando" | "concluida"; resposta: unknown; criada_em: number };

/** "Banco" em memória compartilhado entre contas (testes e modo demonstração). */
export class BancoMensagensMemoria {
  linhas: Linha[] = [];
}

/** Mesmo contrato do Supabase (migração 0010), com relógio injetável. */
export class RepositorioMensagensMemoria implements RepositorioMensagens {
  constructor(
    private readonly userId: string,
    private readonly banco: BancoMensagensMemoria = new BancoMensagensMemoria(),
    private readonly agora: () => number = Date.now,
  ) {}

  private achar(chave: string) {
    return this.banco.linhas.find((l) => l.user_id === this.userId && l.chave === chave);
  }

  async reservar(chave: string): Promise<Reserva> {
    const corte = this.agora() - DIAS_GUARDADOS * 86_400_000;
    this.banco.linhas = this.banco.linhas.filter((l) => !(l.user_id === this.userId && l.criada_em < corte));

    const atual = this.achar(chave);
    if (!atual) {
      this.banco.linhas.push({ user_id: this.userId, chave, estado: "processando", resposta: null, criada_em: this.agora() });
      return { estado: "nova" };
    }
    if (atual.estado === "concluida") return { estado: "concluida", resposta: atual.resposta };
    if (this.agora() - atual.criada_em > TEMPO_PROCESSANDO_MS) {
      atual.criada_em = this.agora();
      return { estado: "nova" };
    }
    return { estado: "processando" };
  }

  async concluir(chave: string, resposta: unknown) {
    const l = this.achar(chave);
    if (l) Object.assign(l, { estado: "concluida", resposta });
  }

  async liberar(chave: string) {
    this.banco.linhas = this.banco.linhas.filter((l) => !(l.user_id === this.userId && l.chave === chave && l.estado === "processando"));
  }
}
