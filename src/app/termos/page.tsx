import type { Metadata } from "next";
import { Contato, DocumentoLegal, Lista, Responsavel, Secao } from "@/components/legal/documento";
import { LinkLegal } from "@/components/legal/navegacao-legal";
import { PAGINA_PRIVACIDADE } from "@/lib/auth/rotas";
import { controladorNome, emDesenvolvimento } from "@/lib/config/contato";

export const metadata: Metadata = {
  title: "Termos de uso",
  description: "As regras para usar a MEIva durante o teste grátis, em português simples.",
  alternates: { canonical: "/termos" },
};

/**
 * Termos de uso (públicos). Mudou o sentido do texto? Troque a versão em
 * lib/legal/versoes.ts. Os comentários "REVISAR (advogado)" não aparecem na página.
 */
export default function PaginaTermos() {
  return (
    <DocumentoLegal
      documento="termos"
      titulo="Termos de uso"
      abertura={<p>Estas são as regras para usar a MEIva. Ao marcar que aceita, você concorda com elas.</p>}
    >
      <Secao titulo="O que é a MEIva">
        <p>
          A MEIva é um app em que você controla o caixa do seu negócio conversando, por texto ou por voz. Ela anota vendas,
          gastos, fiados e produtos, e mostra as somas.
        </p>
        <p>
          {(controladorNome() || emDesenvolvimento()) && (
            <>
              Quem criou e mantém a MEIva é <Responsavel />, pessoa física.{" "}
            </>
          )}
          A MEIva não é banco nem contabilidade: não guarda nem movimenta o seu dinheiro, não paga o seu DAS e não entrega a sua
          declaração.
        </p>
      </Secao>

      <Secao titulo="Quem pode usar">
        <Lista>
          <li>Quem tem 18 anos ou mais.</li>
          <li>Quem recebeu um convite. O app ainda está em teste.</li>
        </Lista>
        <p>
          A conta é pessoal e intransferível: não empreste, não venda e não passe para outra pessoa. Você entra com a sua conta
          Google, então cuide bem da senha dela e do seu celular.
        </p>
      </Secao>

      <Secao titulo="É um teste, e é grátis">
        <p>
          Você não paga nada durante o teste. Se um dia a MEIva passar a ser paga, vamos avisar antes, e você escolhe se quer
          continuar. Nada será cobrado sem você aceitar.
        </p>
        <p>
          Por ser um teste, o app pode mudar, ficar fora do ar ou ter erros, e não garantimos que ele vai funcionar sem parar.
          Baixe uma cópia das suas anotações de vez em quando, em <strong>Mais &gt; Seus dados</strong>.
        </p>
      </Secao>

      <Secao titulo="Confira o que foi anotado">
        <p>
          A MEIva usa inteligência artificial para entender o que você diz, e ela pode errar um valor, um nome ou uma data.
          Confira sempre. Se algo sair errado, dá para corrigir ou desfazer.
        </p>
        <p>
          As somas ajudam você a se organizar, mas as decisões sobre o seu dinheiro são suas: preço, compra, dívida, imposto. Para
          assuntos de imposto e contabilidade, procure um contador ou o Sebrae.
        </p>
      </Secao>

      <Secao titulo="Limite do MEI, DAS e contas">
        <p>
          O limite de faturamento do MEI e o valor do DAS que o app mostra são <strong>estimativas</strong>, feitas com o que
          você anotou e com os valores oficiais do ano. Eles não substituem um contador nem a Receita Federal.
        </p>
        <p>
          A MEIva <strong>não emite nem paga</strong> a guia do DAS. O valor exato e o pagamento ficam no portal oficial
          (PGMEI), que o app abre para você. Se um ano ainda não tiver os valores oficiais cadastrados, o app não mostra número:
          manda conferir no Portal do Empreendedor.
        </p>
        <p>
          Os lembretes de contas aparecem só dentro do app. A MEIva só anota um pagamento quando você toca ou confirma.
        </p>
      </Secao>

      <Secao titulo="O que esperamos de você">
        <Lista>
          <li>Anote informações verdadeiras do seu próprio negócio.</li>
          <li>Dos seus clientes, anote só o necessário para lembrar do fiado.</li>
          <li>Cobre com respeito, sem ameaçar nem expor ninguém. A mensagem de cobrança é enviada por você.</li>
          <li>Não use o app para nada ilegal, nem tente entrar na conta de outra pessoa ou derrubar o serviço.</li>
        </Lista>
      </Secao>

      <Secao titulo="Suas anotações são suas">
        <p>
          O que você anota é seu. Usamos só para o app funcionar, como está na{" "}
          <LinkLegal href={PAGINA_PRIVACIDADE}>Política de Privacidade</LinkLegal>.
        </p>
      </Secao>

      <Secao titulo="Nossa responsabilidade">
        {/* REVISAR (advogado): limitação de responsabilidade num serviço gratuito em teste. De propósito NÃO há exclusão
            total: no Código de Defesa do Consumidor (arts. 25 e 51, I) ela seria nula. Avaliar se o CDC se aplica ao MEI que
            usa o app no negócio. */}
        <p>
          Cuidamos da MEIva com atenção e respondemos pelos danos que causarmos, como a lei manda. Não respondemos por decisões
          tomadas sem conferir as anotações, nem por falhas da sua internet, do seu aparelho ou de serviços de outras empresas
          que não dependem de nós.
        </p>
        <p>Nada aqui tira um direito que a lei dá a você.</p>
      </Secao>

      <Secao titulo="Quando o uso termina">
        {/* REVISAR (advogado): prazo mínimo de aviso para encerrar o teste e regra de suspensão por mau uso. */}
        <Lista>
          <li>
            <strong>Por você:</strong> quando quiser, em <strong>Mais &gt; Seus dados &gt; Apagar minha conta</strong>.
          </li>
          <li>
            <strong>Por nós, se o teste acabar:</strong> avisamos no app antes, com tempo para você baixar as suas anotações.
          </li>
          <li>
            <strong>Por nós, se houver mau uso:</strong> podemos bloquear a conta de quem descumprir estas regras. Você pode
            pedir a explicação e uma cópia das suas anotações.
          </li>
        </Lista>
      </Secao>

      <Secao titulo="Se estes termos mudarem">
        <p>
          Quando mudar algo importante, o app mostra o que mudou e pede o seu aceite de novo. Se não concordar, você pode baixar
          as suas anotações e apagar a conta: é só pedir pelo contato abaixo.
        </p>
      </Secao>

      <Secao titulo="Lei e contato">
        {/* REVISAR (advogado): foro do domicílio da pessoa usuária e lei aplicável. */}
        <p>Valem as leis do Brasil. Se precisar ir à Justiça, pode ser na cidade onde você mora.</p>
        <p>Antes disso, fale com a gente. Queremos resolver:</p>
        <Contato assunto="os Termos de uso da MEIva" />
      </Secao>
    </DocumentoLegal>
  );
}
