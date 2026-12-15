import { chamarApi } from "@/lib/chat/api";
import type { Visao } from "@/lib/habilidades/servico";
import type { AtividadeTipo } from "./cnae";
import type { EmpresaConsultada } from "./consulta";

/** Chamadas do navegador para o CNPJ e o MEI. Usado só em componentes "use client". */

const json = (method: string, corpo?: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
});

export type RespostaConsultaCnpj = { ok: true; empresa: EmpresaConsultada } | { ok: false; motivo: string; mensagem: string };

export const consultarCnpjApi = (cnpj: string) => chamarApi<RespostaConsultaCnpj>("/api/mei/cnpj", json("POST", { cnpj }));

export const confirmarCnpjApi = (cnpj: string, atividade?: AtividadeTipo) =>
  chamarApi<Visao>("/api/mei/cnpj/confirmar", json("POST", { cnpj, ...(atividade ? { atividade } : {}) }));

export const apagarCnpjApi = () => chamarApi<Visao>("/api/mei/cnpj", { method: "DELETE" });

export const definirAtividadeApi = (tipo: AtividadeTipo) => chamarApi<Visao>("/api/mei/atividade", json("POST", { tipo }));
