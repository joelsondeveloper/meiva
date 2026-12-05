import type { RepositorioMemoria } from "@/lib/agente/repositorio-memoria";
import type { RepositorioHabilidadesMemoria } from "@/lib/habilidades/repositorio-memoria";
import type { Conta } from "./tipos";

type Opcoes = {
  lancamentos: RepositorioMemoria;
  habilidades: RepositorioHabilidadesMemoria;
  /** Zera a cota do dia (uso_diario no banco). */
  zerarCotas: () => void;
  /** Apaga a conta e a sessão (no modo demonstração não há login). */
  encerrar?: () => void;
};

/** Conta em memória, para os testes e o modo demonstração. */
export function criarContaMemoria({ lancamentos, habilidades, zerarCotas, encerrar }: Opcoes): Conta {
  const zerar = async () => {
    lancamentos.apagarTudoDaConta();
    habilidades.apagarTudoDaConta();
    zerarCotas();
  };
  return {
    lancamentos: () => lancamentos.listar({ incluirAnulados: true }),
    contarProdutos: async () => 0,
    zerar,
    async apagar() {
      await zerar();
      encerrar?.();
    },
  };
}
