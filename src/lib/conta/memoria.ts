import type { RepositorioMemoria } from "@/lib/agente/repositorio-memoria";
import type { RepositorioHabilidadesMemoria } from "@/lib/habilidades/repositorio-memoria";
import type { Conta } from "./tipos";

type Opcoes = {
  lancamentos: RepositorioMemoria;
  habilidades: RepositorioHabilidadesMemoria;
  /** Apaga o uso do dia (uso_diario some por cascade só quando a conta é apagada). */
  apagarCotas: () => void;
  /** Apaga a conta e a sessão (no modo demonstração não há login). */
  encerrar?: () => void;
};

/** Conta em memória, para os testes e o modo demonstração. */
export function criarContaMemoria({ lancamentos, habilidades, apagarCotas, encerrar }: Opcoes): Conta {
  const zerar = async () => {
    lancamentos.apagarTudoDaConta();
    habilidades.apagarTudoDaConta();
  };
  return {
    lancamentos: () => lancamentos.listar({ incluirAnulados: true }),
    contarProdutos: async () => 0,
    zerar,
    async apagar() {
      await zerar();
      apagarCotas();
      encerrar?.();
    },
  };
}
