import type { IdHabilidade } from "./catalogo";
import type {
  LinhaHabilidade,
  Perfil,
  RegistroSugestao,
  RepositorioHabilidades,
  RespostaSugestao,
} from "./tipos";
import { PERFIL_NOVO } from "./tipos";

/**
 * "Banco" em memória das tabelas de habilidades, compartilhado por várias
 * contas (como o Supabase com RLS): cada repositório só enxerga o seu userId.
 */
export class BancoHabilidadesMemoria {
  perfis = new Map<string, Perfil>();
  habilidades = new Map<string, LinhaHabilidade>();
  sugestoes: (RegistroSugestao & { user_id: string })[] = [];
  seq = 0;
}

/** Repositório em memória: testes, modo demonstração e o comparador de modelos. */
export class RepositorioHabilidadesMemoria implements RepositorioHabilidades {
  constructor(
    readonly userId: string,
    readonly banco: BancoHabilidadesMemoria = new BancoHabilidadesMemoria(),
  ) {}

  async lerPerfil() {
    const p = this.banco.perfis.get(this.userId);
    return p ? structuredClone(p) : null;
  }

  async salvarPerfil(campos: Partial<Perfil>) {
    const atual = this.banco.perfis.get(this.userId) ?? structuredClone(PERFIL_NOVO);
    this.banco.perfis.set(this.userId, structuredClone({ ...atual, ...campos }));
  }

  async listar() {
    return [...this.banco.habilidades.entries()]
      .filter(([chave]) => chave.startsWith(`${this.userId}|`))
      .map(([, l]) => ({ ...l }));
  }

  async salvar(linha: LinhaHabilidade) {
    this.banco.habilidades.set(`${this.userId}|${linha.habilidade}`, { ...linha });
  }

  async registrarSugestao(habilidade: IdHabilidade, sugeridaEm: string) {
    this.banco.seq++;
    const registro = {
      id: `00000000-0000-4000-8000-${String(this.banco.seq).padStart(12, "0")}`,
      habilidade,
      sugerida_em: sugeridaEm,
      resposta: null,
      respondida_em: null,
    };
    this.banco.sugestoes.push({ ...registro, user_id: this.userId });
    return { ...registro };
  }

  private minhas() {
    return this.banco.sugestoes.filter((s) => s.user_id === this.userId);
  }

  async pendentes() {
    return this.minhas()
      .filter((s) => s.resposta === null)
      .map(({ user_id: _u, ...s }) => {
        void _u;
        return s;
      });
  }

  async ultimaSugestao(habilidade: IdHabilidade) {
    const s = this.minhas().findLast((x) => x.habilidade === habilidade);
    if (!s) return null;
    const { user_id: _u, ...resto } = s;
    void _u;
    return resto;
  }

  async responderSugestao(id: string, resposta: RespostaSugestao, respondidaEm: string) {
    const s = this.minhas().find((x) => x.id === id);
    if (s) {
      s.resposta = resposta;
      s.respondida_em = respondidaEm;
    }
  }

  /** Como o delete por user_id no banco: perfil, habilidades e sugestões desta conta. */
  apagarTudoDaConta(): void {
    this.banco.perfis.delete(this.userId);
    for (const chave of this.banco.habilidades.keys()) {
      if (chave.startsWith(`${this.userId}|`)) this.banco.habilidades.delete(chave);
    }
    this.banco.sugestoes = this.banco.sugestoes.filter((s) => s.user_id !== this.userId);
  }

  /** Para os testes: o registro completo desta conta. */
  registro(): RegistroSugestao[] {
    return this.minhas().map(({ user_id: _u, ...s }) => {
      void _u;
      return s;
    });
  }
}
