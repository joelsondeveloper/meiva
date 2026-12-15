import { hojeBR } from "@/lib/datas";
import type { AtividadeTipo } from "./cnae";
import { CAMPOS_MEI_VAZIOS, camposParaGuardar, type CamposMei, type DadosConsulta } from "./consulta";
import { dasDoTipo, type ParametrosMei } from "./parametros";
import type { RepositorioMei } from "./repositorio";
import { calcularTeto, type Teto } from "./teto";

/**
 * Situação do MEI de uma pessoa num dia: o que o Resumo, a tela Meu MEI e o
 * agente mostram. Sem parâmetros do ano, `parametros`, `teto` e `das` são
 * null: ninguém mostra número, só "Confira o valor no Portal do Empreendedor".
 */
export type SituacaoMei = {
  ano: number;
  campos: CamposMei;
  parametros: ParametrosMei | null;
  teto: Teto | null;
  /** DAS do mês pelo tipo de atividade, ou null (sem parâmetros ou sem tipo). */
  das: number | null;
  /** O CNPJ informado não é MEI agora: não mostrar teto nem DAS de MEI. */
  naoEhMei: boolean;
};

export type ServicoMei = ReturnType<typeof criarServicoMei>;

export function criarServicoMei(repo: RepositorioMei, { agora = () => new Date() }: { agora?: () => Date } = {}) {
  return {
    campos: () => repo.lerCampos(),
    parametros: (ano: number) => repo.parametros(ano),

    async situacao(hoje: string = hojeBR(agora())): Promise<SituacaoMei> {
      const ano = Number(hoje.slice(0, 4));
      const [campos, parametros] = await Promise.all([repo.lerCampos(), repo.parametros(ano)]);
      const naoEhMei = campos.cnpj !== null && campos.mei_optante === false;
      if (!parametros || naoEhMei) return { ano, campos, parametros: naoEhMei ? null : parametros, teto: null, das: null, naoEhMei };
      const faturamento = await repo.faturamento(ano);
      return {
        ano,
        campos,
        parametros,
        teto: calcularTeto(parametros, faturamento, campos.data_abertura),
        das: campos.atividade_tipo ? dasDoTipo(parametros, campos.atividade_tipo) : null,
        naoEhMei,
      };
    },

    /** A pessoa confirmou "É você? Sim": guarda SÓ os campos permitidos. */
    async confirmar(dados: DadosConsulta, atividade: AtividadeTipo | null): Promise<CamposMei> {
      const campos = camposParaGuardar(dados, atividade, agora().toISOString());
      await repo.salvarCampos(campos);
      return campos;
    },

    /** Sem CNPJ: "você vende produtos, serviços ou os dois?". */
    async definirAtividade(tipo: AtividadeTipo) {
      await repo.salvarCampos({ atividade_tipo: tipo });
    },

    /** Apaga o CNPJ e tudo o que veio dele. */
    async apagarCnpj() {
      await repo.salvarCampos({ ...CAMPOS_MEI_VAZIOS });
    },
  };
}
