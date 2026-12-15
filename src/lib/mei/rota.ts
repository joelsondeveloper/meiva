import { cenarioDemoAtivo } from "@/lib/dados/modo-demo";
import { consultaDemo } from "@/lib/dados/demo-mei";
import { consultarCnpj, type ResultadoConsulta } from "./consulta";
import { cnpjValido, somenteDigitos } from "./cnpj";

/**
 * Consulta usada pelas rotas e pelo agente. No modo demonstração (só `next
 * dev`) não acessa a rede: devolve uma empresa fictícia.
 */
export async function consultarCnpjDoServidor(entrada: string): Promise<ResultadoConsulta> {
  if (cenarioDemoAtivo()) {
    const cnpj = somenteDigitos(entrada);
    return cnpjValido(cnpj) ? { ok: true, dados: consultaDemo(cnpj) } : { ok: false, motivo: "invalido" };
  }
  return consultarCnpj(entrada);
}
