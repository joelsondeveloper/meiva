import type { Metadata } from "next";
import { Contato, DocumentoLegal, Lista, Responsavel, Secao } from "@/components/legal/documento";
import { LinkLegal } from "@/components/legal/navegacao-legal";
import { controladorNome, emDesenvolvimento } from "@/lib/config/contato";
import { PAGINA_TERMOS } from "@/lib/auth/rotas";

export const metadata: Metadata = {
  title: "Política de Privacidade",
  description: "O que a MEIva guarda, para que usa, com quem compartilha e como você baixa ou apaga tudo.",
  alternates: { canonical: "/privacidade" },
};

/**
 * Política de Privacidade (pública). Mudou o sentido do texto? Troque a versão
 * em lib/legal/versoes.ts. Os comentários "REVISAR (advogado)" marcam o que
 * ainda precisa de revisão jurídica e não aparecem na página.
 */
export default function PaginaPrivacidade() {
  return (
    <DocumentoLegal
      documento="privacidade"
      titulo="Política de Privacidade"
      abertura={
        <p>
          A MEIva é o caixa do seu negócio numa conversa. Ela só anota o que você conta: não mexe no seu dinheiro e não se
          liga ao seu banco. Aqui está, em português simples, o que acontece com os seus dados.
        </p>
      }
    >
      <Secao titulo="Quem é responsável">
        {/* REVISAR (advogado): enquadramento como agente de tratamento de pequeno porte (Resolução CD/ANPD nº 2/2022),
            que dispensa a indicação de encarregado mas exige canal de contato; e se o tratamento com IA e transferência
            internacional seria "de alto risco", o que tiraria esse enquadramento. */}
        <p>
          {controladorNome() || emDesenvolvimento() ? (
            <>
              Quem decide como os seus dados são usados (a lei chama de controlador) é <Responsavel />, pessoa física que
              criou e mantém a MEIva.
            </>
          ) : (
            <>Quem decide como os seus dados são usados (a lei chama de controlador) é a pessoa física que criou e mantém a MEIva.</>
          )}{" "}
          Pela lei, é um agente de tratamento de pequeno porte.
        </p>
        <p>Para qualquer pedido ou dúvida sobre os seus dados, fale com a gente:</p>
        <Contato assunto="os meus dados na MEIva" />
      </Secao>

      <Secao titulo="O que a MEIva guarda">
        <Lista>
          <li>
            <strong>Sua conta:</strong> o nome, o e-mail e a foto que o Google informa quando você entra.
          </li>
          <li>
            <strong>Seu convite e o seu aceite:</strong> o seu e-mail na lista de quem pode usar o teste, e quais versões
            destes textos você aceitou, com a data.
          </li>
          <li>
            <strong>O que você anota:</strong> vendas, gastos, fiados, produtos e estoque, com valor, data e forma de
            pagamento. Uma anotação corrigida ou anulada continua guardada, riscada, para você conferir.
          </li>
          <li>
            <strong>Nome de clientes:</strong> só se você anotar um fiado.
          </li>
          <li>
            <strong>Contas do mês:</strong> as contas que você pediu para lembrar (nome, valor, dia) e quando foram pagas.
          </li>
          <li>
            <strong>Seu jeito de usar:</strong> como quer ser chamado, o que você vende (se contou), as funções que ligou, as
            sugestões que recebeu e os seus primeiros passos no app.
          </li>
          <li>
            <strong>Uso do dia:</strong> quantas mensagens e áudios você mandou, para respeitar o limite diário.
          </li>
          <li>
            <strong>A resposta a cada mensagem:</strong> uma cópia curta, para a MEIva não anotar a mesma coisa duas vezes.
            Depois de 2 dias, ela é apagada na próxima vez que você usar a conversa.
          </li>
          <li>
            <strong>Registros técnicos:</strong> data, hora, endereço de internet (IP), tipo de aparelho e erros do app.
          </li>
        </Lista>
        <p>
          <strong>Só no seu aparelho:</strong> a conversa que aparece na tela, até você fechar a aba ou sair; a sua chave Pix,
          usada na mensagem de cobrança; e o que mantém você dentro da conta (cookies). A MEIva não usa cookies de propaganda
          nem de rastreamento.
        </p>
      </Secao>

      <Secao titulo="CNPJ (opcional)">
        <p>
          Se você quiser, pode informar o CNPJ para a MEIva acompanhar o limite de faturamento do MEI e o DAS. Não é
          obrigatório: tudo funciona sem ele.
        </p>
        <p>
          Para conferir, a MEIva consulta o CNPJ no cadastro público da Receita Federal, por serviços de dados abertos:{" "}
          <strong>BrasilAPI</strong> (brasilapi.com.br) e, se ela não responder, <strong>CNPJá</strong> (cnpja.com). Só o
          número do CNPJ é enviado a eles.
        </p>
        <p>
          <strong>Guardamos só:</strong> o CNPJ, se ele é MEI e desde quando, a data de abertura, o tipo de atividade (vende
          produtos, serviços ou os dois) e a data em que conferimos. <strong>Não guardamos</strong> endereço, sócios, telefone
          nem e-mail da empresa: eles são descartados na hora. O nome da empresa só aparece na tela para você confirmar.
        </p>
        <p>
          A inteligência artificial <strong>não recebe</strong> o que vem da consulta: só fica sabendo se é MEI, o tipo de
          atividade e o ano de abertura. Você vê, troca ou apaga o CNPJ a qualquer hora em Mais &gt; Meu MEI. Ele também é
          apagado em &quot;Começar do zero&quot; e ao apagar a conta.
        </p>
      </Secao>

      <Secao titulo="Áudio">
        <p>
          <strong>O áudio não é guardado pela MEIva.</strong> A gravação é enviada a um serviço que transforma fala em texto e
          depois é descartada. O texto aparece para você conferir e só vira anotação se você tocar em Enviar.
        </p>
        {/* REVISAR (advogado): voz pode ser dado pessoal sensível quando usada para identificar alguém (biometria). Aqui
            ela só é transcrita. Confirmar a redação e a retenção do fornecedor de transcrição. */}
      </Secao>

      <Secao titulo="Para que usamos, e com que base na lei">
        {/* REVISAR (advogado): bases legais do art. 7º da LGPD: V (execução de contrato) e IX (legítimo interesse, com
            teste de balanceamento documentado). Avaliar o inciso VI (exercício regular de direitos) para guardar o aceite. */}
        <Lista>
          <li>
            <strong>Fazer o app funcionar</strong> (entrar na conta, entender o que você disse, anotar, somar, lembrar do fiado
            e responder): porque você pediu o serviço ao aceitar os Termos. A lei chama de execução do contrato.
          </li>
          <li>
            <strong>Manter o app seguro e consertar erros</strong> (registros técnicos, limite de uso, convite e prova do seu
            aceite): por legítimo interesse, usando só o necessário.
          </li>
        </Lista>
        <p>A MEIva não vende os seus dados, não mostra propaganda e não usa o que você anota para treinar inteligência artificial.</p>
        {/* REVISAR (advogado): a frase acima fala do que a MEIva faz. Confirmar, na conta do OpenRouter, que os
            fornecedores que treinam com os dados estão bloqueados antes de prometer o mesmo por eles. */}
      </Secao>

      <Secao titulo="Com quem os dados são compartilhados">
        <p>Para o app funcionar, outras empresas recebem parte dos dados. Cada uma recebe só o que precisa:</p>
        <Lista>
          <li>
            <strong>Supabase:</strong> guarda a sua conta e tudo o que você anota.
          </li>
          <li>
            <strong>Vercel:</strong> coloca o app no ar. Os dados passam por ela, e os registros técnicos ficam lá.
          </li>
          <li>
            <strong>Google:</strong> confirma quem você é na hora de entrar.
          </li>
          <li>
            <strong>BrasilAPI e CNPJá:</strong> só se você informar o CNPJ, recebem o número dele para a consulta no
            cadastro público.
          </li>
          <li>
            <strong>OpenRouter e os fornecedores de inteligência artificial ligados a ela:</strong> recebem o texto da
            conversa, o seu primeiro nome e o que você vende (se contou), o pedaço das suas anotações que for preciso para
            responder, e o áudio para virar texto. Não recebem o seu e-mail.
          </li>
        </Lista>
        <p>
          Quando você toca em cobrar pelo WhatsApp, a MEIva só abre o WhatsApp com a mensagem escrita. Quem envia é você, e aí
          valem as regras do WhatsApp.
        </p>
        <p>Também podemos entregar dados se a lei ou a Justiça obrigar.</p>
      </Secao>

      <Secao titulo="Dados que saem do Brasil">
        {/* REVISAR (advogado): transferência internacional, LGPD arts. 33 a 36 e Resolução CD/ANPD nº 19/2024 (inclui o que
            precisa estar nesta página). Confirmar o mecanismo com cada empresa: cláusulas-padrão da ANPD ou outro.
            PREENCHER: dizer o país do banco de dados (Supabase > Project Settings > General > Region). */}
        <p>Essas empresas são de fora do Brasil, então os seus dados também vão para outros países:</p>
        <Lista>
          <li>
            <strong>Estados Unidos:</strong> por onde passam os dados na Vercel, no Google, no OpenRouter e em boa parte dos
            fornecedores de inteligência artificial.
          </li>
          <li>
            <strong>Outros países:</strong> o banco de dados e o fornecedor de inteligência artificial que atende a sua
            mensagem podem usar computadores em outros lugares.
          </li>
        </Lista>
        <p>
          Isso serve só para guardar as suas anotações, entender o que você disse e manter o app no ar, pelo tempo explicado
          abaixo. Para proteger: a conexão é sempre cifrada, cada empresa recebe só o necessário, e elas têm contratos e
          políticas próprias de proteção de dados.
        </p>
      </Secao>

      <Secao titulo="Por quanto tempo">
        {/* REVISAR (advogado): prazos. Confirmar o plano do Supabase (as cópias diárias vão de 7 a 30 dias conforme o
            plano), o prazo dos registros da Vercel e o dever de guardar registros de acesso por 6 meses (Marco Civil da
            Internet, art. 15), que vale para quem explora a atividade de forma profissional. */}
        <Lista>
          <li>
            <strong>Enquanto você usa:</strong> guardamos a sua conta e as suas anotações.
          </li>
          <li>
            <strong>Se você apagar a conta:</strong> a conta e as anotações são apagadas na hora. Cópias de segurança e
            registros técnicos podem continuar por até 30 dias e depois somem sozinhos.
          </li>
          <li>
            <strong>O seu e-mail na lista do teste continua</strong> depois de apagar a conta, para você poder voltar. Quer
            sair também dessa lista? É só pedir.
          </li>
          <li>
            <strong>OpenRouter e fornecedores de inteligência artificial:</strong> o OpenRouter informa que, por padrão, não
            guarda o texto das conversas. Alguns fornecedores podem guardar por um tempo para evitar abusos.
          </li>
          <li>
            <strong>Entrou com o Google e não usou um convite?</strong> Guardamos só o nome, o e-mail e a foto, e podemos
            apagar essa conta sem uso.
          </li>
        </Lista>
      </Secao>

      <Secao titulo="Baixar ou apagar tudo">
        <p>
          No app, toque em <strong>Mais</strong> e vá até <strong>Seus dados</strong>. Ali você pode:
        </p>
        <Lista>
          <li>baixar uma planilha com todas as suas anotações;</li>
          <li>começar do zero: apaga o que você anotou e mantém a conta;</li>
          <li>apagar a conta e tudo o que está nela. Isso não tem volta.</li>
        </Lista>
      </Secao>

      <Secao titulo="Seus direitos">
        {/* REVISAR (advogado): art. 18 (direitos), art. 19 (prazo de 15 dias para a declaração completa; em dobro para
            pequeno porte) e art. 20 (revisão de decisão automatizada). */}
        <p>A lei (LGPD, artigo 18) garante que você pode, de graça:</p>
        <Lista>
          <li>saber se temos dados seus e receber uma cópia;</li>
          <li>corrigir o que estiver errado ou desatualizado;</li>
          <li>pedir para apagar, bloquear ou deixar sem identificação o que não for necessário;</li>
          <li>levar os seus dados para outro serviço;</li>
          <li>saber com quem eles foram compartilhados;</li>
          <li>ser contra um uso que você ache errado e pedir que uma pessoa reveja uma decisão automática.</li>
        </Lista>
        <p>
          Boa parte você faz sozinho no app. Para o resto, escreva pelo contato do começo desta página: respondemos dentro do
          prazo da lei e podemos pedir uma confirmação de que é você mesmo. Se não ficar satisfeito, você também pode reclamar
          na ANPD, o órgão do governo que cuida da proteção de dados.
        </p>
      </Secao>

      <Secao titulo="Respostas feitas por inteligência artificial">
        <p>
          A MEIva usa inteligência artificial para entender o que você diz e responder. Ela pode errar um valor, um nome ou uma
          data. Confira sempre o que foi anotado: dá para corrigir ou desfazer.
        </p>
      </Secao>

      <Secao titulo="Dados dos seus clientes">
        {/* REVISAR (advogado): papéis no tratamento dos dados dos clientes do fiado (a pessoa usuária como controladora e a
            MEIva como operadora) e se é preciso um termo próprio para isso. */}
        <p>
          Quando você anota um fiado, o nome do cliente fica no seu caixa, e só você vê. Quem decide anotar é você, então anote
          só o necessário, como o primeiro nome ou um apelido. Não anote CPF, endereço, saúde ou outra informação delicada. Se um
          cliente pedir, corrija ou apague o que anotou sobre ele.
        </p>
      </Secao>

      <Secao titulo="Idade mínima">
        <p>A MEIva é para quem tem 18 anos ou mais. Se soubermos que uma conta é de alguém mais novo, vamos apagá-la.</p>
      </Secao>

      <Secao titulo="Segurança">
        <p>
          A conexão é cifrada e cada pessoa só enxerga o próprio caixa. Nenhum sistema é perfeito: se acontecer um problema que
          possa prejudicar você, vamos avisar você e a ANPD.
        </p>
      </Secao>

      <Secao titulo="Se esta política mudar">
        <p>
          Quando mudar algo importante, o app mostra o que mudou e pede o seu aceite de novo. Veja também os{" "}
          <LinkLegal href={PAGINA_TERMOS}>Termos de uso</LinkLegal>.
        </p>
      </Secao>
    </DocumentoLegal>
  );
}
