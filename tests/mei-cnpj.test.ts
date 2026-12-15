import { beforeEach, describe, expect, test, vi } from "vitest";
import { ATIVIDADES, tipoDasAtividades } from "@/lib/mei/cnae";
import { cnpjValido, extrairCnpj, formatarCnpj } from "@/lib/mei/cnpj";
import {
  CAMPOS_MEI_VAZIOS,
  camposParaGuardar,
  consultarCnpj,
  lerBrasilApi,
  lerCnpja,
  limparCacheConsulta,
  paraTela,
  resumoParaIA,
  TEXTO_INDISPONIVEL,
  textoDoMotivo,
  URL_BRASILAPI,
  URL_CNPJA,
} from "@/lib/mei/consulta";

// CNPJs de exemplo com dígitos verificadores válidos (fictícios).
const MEI = "48273159000106";
const OUTRO = "11222333000181";

/** Resposta no formato da BrasilAPI, com os campos que NUNCA podem ser guardados. */
const brasilApi = (extra: Record<string, unknown> = {}) => ({
  cnpj: MEI,
  razao_social: "CIDA DOCES LTDA",
  nome_fantasia: "Doces da Cida",
  cnae_fiscal: 4721104,
  cnae_fiscal_descricao: "Comércio varejista de doces, balas, bombons e semelhantes",
  cnaes_secundarios: [{ codigo: 4729699, descricao: "x" }],
  data_inicio_atividade: "2019-03-11",
  opcao_pelo_mei: true,
  data_opcao_pelo_mei: "2019-03-11",
  data_exclusao_do_mei: null,
  descricao_situacao_cadastral: "ATIVA",
  logradouro: "RUA SECRETA",
  numero: "123",
  cep: "01001000",
  ddd_telefone_1: "1199999999",
  email: "cida@exemplo.com",
  qsa: [{ nome_socio: "MARIA APARECIDA SOCIA", cnpj_cpf_do_socio: "***123456**" }],
  ...extra,
});

const cnpja = () => ({
  taxId: MEI,
  founded: "2019-03-11",
  company: { name: "CIDA DOCES LTDA", simei: { optant: true, since: "2019-03-11" }, members: [{ person: { name: "MARIA SOCIA" } }] },
  status: { text: "Ativa" },
  mainActivity: { id: 4721104, text: "Comércio varejista de doces" },
  sideActivities: [],
  address: { street: "RUA SECRETA", number: "123" },
  phones: [{ number: "99999999" }],
  emails: [{ address: "cida@exemplo.com" }],
});

const resposta = (status: number, corpo: unknown = {}) =>
  new Response(JSON.stringify(corpo), { status, headers: { "content-type": "application/json" } });

beforeEach(() => limparCacheConsulta());

describe("CNPJ: dígitos verificadores", () => {
  test("aceita com e sem pontuação; recusa dígito errado, tamanho errado e repetidos", () => {
    expect(cnpjValido(MEI)).toBe(true);
    expect(cnpjValido("48.273.159/0001-06")).toBe(true);
    expect(cnpjValido(OUTRO)).toBe(true);
    expect(cnpjValido("48273159000107")).toBe(false);
    expect(cnpjValido("4827315900010")).toBe(false);
    expect(cnpjValido("11111111111111")).toBe(false);
    expect(cnpjValido("")).toBe(false);
  });

  test("formata e acha o CNPJ numa frase", () => {
    expect(formatarCnpj(MEI)).toBe("48.273.159/0001-06");
    expect(extrairCnpj("meu cnpj é 48.273.159/0001-06 tá")).toBe(MEI);
    expect(extrairCnpj("vendi 3 blusas a 50")).toBeNull();
  });
});

describe("CNAE → tipo de atividade", () => {
  test("comércio, serviços, os dois e o que não dá para saber", () => {
    expect(tipoDasAtividades([4721104])).toBe("comercio");
    expect(tipoDasAtividades(["9602-5/01"])).toBe("servicos");
    expect(tipoDasAtividades([4781400, 9602501])).toBe("comercio_servicos");
    // Indústria (fabricação) não é nem comércio nem serviço "seguro": pergunta.
    expect(tipoDasAtividades([1091102])).toBeNull();
    expect(tipoDasAtividades([4721104, 1091102])).toBeNull();
    expect(tipoDasAtividades([])).toBeNull();
    expect(ATIVIDADES.map((a) => a.rotulo)).toEqual(["Produtos", "Serviços", "Os dois"]);
  });
});

describe("consulta pública", () => {
  test("BrasilAPI responde: só os campos permitidos saem da leitura", async () => {
    const fetcher = vi.fn(async (url: string | URL | Request) => (void url, resposta(200, brasilApi())));
    const r = await consultarCnpj(MEI, { fetcher });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(String(fetcher.mock.calls[0]![0])).toBe(URL_BRASILAPI + MEI);
    const tudo = JSON.stringify(r.dados);
    for (const proibido of ["RUA SECRETA", "01001000", "1199999999", "cida@exemplo.com", "SOCIA", "Doces da Cida"]) {
      expect(tudo).not.toContain(proibido);
    }
    expect(r.dados).toMatchObject({ meiOptante: true, atividadeTipo: "comercio", dataAbertura: "2019-03-11" });
  });

  test("BrasilAPI fora do ar: usa o CNPJá aberto", async () => {
    const fetcher = vi.fn(async (url: string | URL | Request) => (String(url).startsWith(URL_BRASILAPI) ? resposta(503) : resposta(200, cnpja())));
    const r = await consultarCnpj(MEI, { fetcher });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(String(fetcher.mock.calls[1]![0])).toBe(URL_CNPJA + MEI);
    expect(r).toMatchObject({ ok: true, dados: { fonte: "cnpja", meiOptante: true } });
    if (r.ok) for (const proibido of ["RUA SECRETA", "SOCIA", "cida@exemplo.com", "99999999"]) expect(JSON.stringify(r.dados)).not.toContain(proibido);
  });

  test("as duas lentas: desiste no tempo curto e diz que não conseguiu", async () => {
    const lenta = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_, rejeitar) => init?.signal?.addEventListener("abort", () => rejeitar(new Error("abortado")))),
    );
    const inicio = Date.now();
    const r = await consultarCnpj(MEI, { fetcher: lenta as unknown as typeof fetch, tempoMs: 30 });
    expect(Date.now() - inicio).toBeLessThan(2000);
    expect(r).toEqual({ ok: false, motivo: "indisponivel" });
    expect(textoDoMotivo("indisponivel")).toBe(TEXTO_INDISPONIVEL);
    expect(TEXTO_INDISPONIVEL).toBe("Não consegui consultar agora. Quer tentar depois?");
  });

  test("404 nas duas: não encontrado; CNPJ inválido nem vai para a rede", async () => {
    const fetcher = vi.fn(async () => resposta(404));
    expect(await consultarCnpj(MEI, { fetcher })).toEqual({ ok: false, motivo: "nao_encontrado" });
    const nada = vi.fn();
    expect(await consultarCnpj("48273159000107", { fetcher: nada })).toEqual({ ok: false, motivo: "invalido" });
    expect(nada).not.toHaveBeenCalled();
  });

  test("resposta sem nome (formato estranho) conta como falha", async () => {
    const fetcher = vi.fn(async () => resposta(200, { qualquer: "coisa" }));
    expect(await consultarCnpj(MEI, { fetcher })).toEqual({ ok: false, motivo: "indisponivel" });
  });

  test("não é MEI: a leitura diz que não é, e que já foi (excluído)", () => {
    const d = lerBrasilApi(OUTRO, brasilApi({ opcao_pelo_mei: false, data_exclusao_do_mei: "2022-01-01" }))!;
    expect(d).toMatchObject({ meiOptante: false, meiDesde: null, meiExcluido: true });
    const semSimples = lerCnpja(OUTRO, { ...cnpja(), company: { name: "BANCO" } })!;
    expect(semSimples.meiOptante).toBeNull();
  });
});

describe("o que é guardado e o que vai para a IA", () => {
  test("guarda SÓ as 6 colunas permitidas", () => {
    const d = lerBrasilApi(MEI, brasilApi())!;
    const campos = camposParaGuardar(d, null, "2026-12-14T12:00:00.000Z");
    expect(Object.keys(campos).sort()).toEqual(Object.keys(CAMPOS_MEI_VAZIOS).sort());
    expect(Object.keys(campos).sort()).toEqual(["atividade_tipo", "cnpj", "cnpj_conferido_em", "data_abertura", "mei_desde", "mei_optante"]);
    expect(JSON.stringify(campos)).not.toContain("CIDA");
    // Escolha da pessoa vale mais que o CNAE.
    expect(camposParaGuardar(d, "servicos", "x").atividade_tipo).toBe("servicos");
  });

  test("a IA recebe só o resumo derivado; a tela, só o necessário para conferir", () => {
    const d = lerBrasilApi(MEI, brasilApi())!;
    expect(resumoParaIA(d)).toEqual({ eh_mei: true, tipo_atividade: "comercio", ano_abertura: 2019 });
    expect(Object.keys(paraTela(d)).sort()).toEqual(
      ["atividadeTipo", "atividadePrincipal", "cnpj", "cnpjFormatado", "dataAbertura", "meiExcluido", "meiOptante", "nomeEmpresarial"].sort(),
    );
  });
});
