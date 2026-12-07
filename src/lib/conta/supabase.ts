import type { SupabaseClient } from "@supabase/supabase-js";
import { COLUNAS_LANCAMENTO, RepositoryError } from "@/lib/lancamentos/repository";
import type { LancamentoSalvo } from "@/lib/lancamentos/tipos";
import type { Conta } from "./tipos";

/** Linhas pedidas por vez (o PostgREST corta respostas grandes, por padrão em 1000). */
const LOTE = 1000;

/** "Tabela não existe" no Postgres e no PostgREST. */
const SEM_TABELA = new Set(["42P01", "PGRST205"]);

type Opcoes = {
  /** Cliente com o login da pessoa (RLS valendo): leituras e sair. */
  supabase: SupabaseClient;
  /** service_role, só no servidor: zerar e apagar a conta. */
  admin: SupabaseClient;
  /** Sempre o id da sessão, nunca algo vindo do pedido. */
  userId: string;
  /** Rede de segurança: tira os cookies da sessão mesmo se o signOut falhar. */
  apagarCookiesDaSessao: () => Promise<void>;
};

export function criarContaSupabase({ supabase, admin, userId, apagarCookiesDaSessao }: Opcoes): Conta {
  if (!userId) throw new RepositoryError("Conta sem dono: userId vazio.");

  return {
    // Em lotes até vir vazio: o arquivo que a pessoa baixa antes de apagar não pode vir cortado.
    async lancamentos() {
      const todos: LancamentoSalvo[] = [];
      for (;;) {
        const { data, error } = await supabase
          .from("lancamentos")
          .select(COLUNAS_LANCAMENTO)
          .eq("user_id", userId)
          .order("data", { ascending: true })
          .order("created_at", { ascending: true })
          .order("id", { ascending: true })
          .range(todos.length, todos.length + LOTE - 1);
        if (error) throw new RepositoryError(`Falha ao ler os dados: ${error.message}`, { cause: error });
        if (!data?.length) return todos;
        todos.push(...(data as LancamentoSalvo[]));
      }
    },

    async contarProdutos() {
      const { count, error } = await supabase
        .from("produtos")
        .select("user_id", { count: "exact" })
        .eq("user_id", userId)
        .limit(1);
      if (error) {
        if (SEM_TABELA.has(error.code)) return 0;
        throw new RepositoryError(`Falha ao contar produtos: ${error.message}`, { cause: error });
      }
      return count ?? 0;
    },

    async zerar() {
      const { error } = await admin.rpc("zerar_dados_da_conta", { p_user_id: userId });
      if (error) throw new RepositoryError(`Falha ao zerar os dados: ${error.message}`, { cause: error });
    },

    async apagar() {
      // Os dados somem junto, por ON DELETE CASCADE. O e-mail fica em convidados.
      const { error } = await admin.auth.admin.deleteUser(userId);
      // 404: a conta já não existe (apagada em outro aparelho): segue para sair.
      if (error && error.status !== 404) {
        throw new RepositoryError(`Falha ao apagar a conta: ${error.message}`, { cause: error });
      }
      // A conta já foi: um problema ao sair não pode virar "não deu para apagar".
      try {
        await supabase.auth.signOut({ scope: "local" });
      } catch (e) {
        console.error("Falha ao sair depois de apagar:", e instanceof Error ? e.message : e);
      }
      await apagarCookiesDaSessao();
    },
  };
}
