import React, { useState } from 'react';
import { CheckCircle2, FileText, Lock, Printer, Scale, ShieldCheck } from 'lucide-react';
import { parkingApi } from '../services/parkingApi';
import type { PoliticaTarifa } from '../types/parking';

export type LegalSecao = 'privacidade' | 'termos' | 'cookies' | 'direitos';

interface LegalPoliciesViewProps {
  secaoInicial?: LegalSecao;
  tarifa: PoliticaTarifa;
  onSolicitacaoRegistrada?: () => Promise<void>;
}

export const LegalPoliciesView: React.FC<LegalPoliciesViewProps> = ({
  secaoInicial = 'privacidade',
  tarifa,
  onSolicitacaoRegistrada,
}) => {
  const [secao, setSecao] = useState<LegalSecao>(secaoInicial);

  // Formulário de Direitos do Titular (LGPD)
  const [titularNome, setTitularNome] = useState('');
  const [titularDocOuPlaca, setTitularDocOuPlaca] = useState('');
  const [tipoDireito, setTipoDireito] = useState('Acesso e confirmação de dados');
  const [detalhes, setDetalhes] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [protocolo, setProtocolo] = useState<string | null>(null);
  const [erroForm, setErroForm] = useState<string | null>(null);

  React.useEffect(() => {
    setSecao(secaoInicial);
  }, [secaoInicial]);

  const handleEnviarSolicitacao = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!titularNome.trim() || !titularDocOuPlaca.trim()) {
      setErroForm('Informe o nome do titular e o CPF/CNPJ ou placa.');
      return;
    }
    setEnviando(true);
    setErroForm(null);
    try {
      const codigoProt = `LGPD-${Date.now().toString().slice(-6)}`;
      await parkingApi.emitirAviso({
        nivel: 'INFO',
        titulo: `Solicitação LGPD (${codigoProt})`,
        mensagem: `${tipoDireito} · Titular: ${titularNome.trim()} (${titularDocOuPlaca.trim()})${
          detalhes.trim() ? ` · ${detalhes.trim()}` : ''
        }`,
        placa: /^[A-Za-z]{3}[0-9][A-Za-z0-9][0-9]{2}$/.test(
          titularDocOuPlaca.replace(/[^A-Za-z0-9]/g, ''),
        )
          ? titularDocOuPlaca.replace(/[^A-Za-z0-9]/g, '').toUpperCase()
          : undefined,
      });
      setProtocolo(codigoProt);
      setTitularNome('');
      setTitularDocOuPlaca('');
      setDetalhes('');
      if (onSolicitacaoRegistrada) {
        await onSolicitacaoRegistrada();
      }
    } catch (err) {
      setErroForm(err instanceof Error ? err.message : 'Falha ao registrar solicitação LGPD.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Política de Privacidade, Termos de Uso & Conformidade LGPD
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">
            Documentação legal de tratamento de dados pessoais, regulamento do estacionamento rotativo e direitos dos titulares conforme a Lei nº 13.709/2018 (LGPD).
          </p>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
        >
          <Printer className="h-3.5 w-3.5" />
          <span>Imprimir / Salvar PDF</span>
        </button>
      </div>

      {/* Navegação entre documentos */}
      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
        {(
          [
            ['privacidade', 'Política de Privacidade (LGPD)'],
            ['termos', 'Termos de Uso & Regulamento'],
            ['cookies', 'Cookies & Segurança'],
            ['direitos', 'Canal do Titular (LGPD)'],
          ] as const
        ).map(([id, rotulo]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSecao(id)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              secao === id
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {rotulo}
          </button>
        ))}
      </div>

      {secao === 'privacidade' && (
        <article className="space-y-6 rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-sky-700" />
              <h3 className="text-base font-semibold text-slate-900">
                Política de Privacidade — PátioRotativo
              </h3>
            </div>
            <span className="font-mono text-xs text-slate-500">
              Vigência: Dezembro de 2026 · Lei nº 13.709/2018 (LGPD)
            </span>
          </div>

          <section className="space-y-2 text-sm leading-relaxed text-slate-700">
            <h4 className="font-semibold text-slate-900">1. Quais dados pessoais coletamos</h4>
            <p>
              Para viabilizar a operação do estacionamento rotativo e o gerenciamento de mensalistas com vaga fixa, o PátioRotativo trata apenas os dados estritamente necessários:
            </p>
            <ul className="list-disc space-y-1 pl-5 text-slate-600">
              <li>
                <strong className="text-slate-800">Dados de identificação veicular:</strong> placa do automóvel (padrão Mercosul ou antigo), categoria do veículo, vaga alocada, número do ticket de controle e horários exatos de entrada, pagamento e saída.
              </li>
              <li>
                <strong className="text-slate-800">Dados cadastrais de clientes:</strong> nome completo ou razão social, CPF/CNPJ, telefone/WhatsApp e vínculo com placas e vaga fixa reservada (quando aplicável).
              </li>
              <li>
                <strong className="text-slate-800">Dados financeiros e de auditoria:</strong> método de pagamento (Pix, cartão de crédito/débito, dinheiro ou isenção), valor calculado por fração de horas, código da transação, trilha BPMN 2.0 e avisos operacionais.
              </li>
            </ul>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-slate-700">
            <h4 className="font-semibold text-slate-900">2. Finalidades e bases legais (Art. 7º da LGPD)</h4>
            <ul className="list-disc space-y-1 pl-5 text-slate-600">
              <li>
                <strong className="text-slate-800">Execução de contrato (Art. 7º, V):</strong> emissão de ticket, controle de permanência por fração de horas, cobrança rotativa, reserva de vagas fixas e liberação de cancela.
              </li>
              <li>
                <strong className="text-slate-800">Cumprimento de obrigação legal ou regulatória (Art. 7º, II):</strong> guarda de registros fiscais, comprovantes de pagamento e estornos de entrada errada.
              </li>
              <li>
                <strong className="text-slate-800">Legítimo interesse e segurança (Art. 7º, IX):</strong> prevenção a fraudes, detecção de invasão de vaga fixa e emissão de avisos operacionais na portaria.
              </li>
            </ul>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-slate-700">
            <h4 className="font-semibold text-slate-900">3. Compartilhamento e retenção dos dados</h4>
            <p className="text-slate-600">
              Os dados não são comercializados nem cedidos para fins publicitários. O armazenamento ocorre na base operacional do estacionamento, sendo mantidos durante a vigência do contrato de mensalista ou pelo prazo legal exigido para registros fiscais de estadias rotativas. Quando solicitado pelo titular e inexistindo obrigação legal de guarda, os dados cadastrais rotativos são eliminados ou anonimizados.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-slate-700">
            <h4 className="font-semibold text-slate-900">4. Assistente operacional de avisos</h4>
            <p className="text-slate-600">
              Quando o operador utiliza o Chatbot de Avisos para consultar a situação do pátio, apenas o resumo operacional momentâneo (placas ativas, vagas e status de tickets) é enviado ao provedor de processamento de linguagem para responder à consulta, sem uso para treinamento de modelos públicos.
            </p>
          </section>
        </article>
      )}

      {secao === 'termos' && (
        <article className="space-y-6 rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2">
              <Scale className="h-5 w-5 text-sky-700" />
              <h3 className="text-base font-semibold text-slate-900">
                Termos de Uso & Regulamento do Estacionamento Rotativo
              </h3>
            </div>
            <span className="font-mono text-xs text-slate-500">
              Tabela Vigente · Fração {tarifa.fracao_minutos} min
            </span>
          </div>

          <section className="space-y-2 text-sm leading-relaxed text-slate-700">
            <h4 className="font-semibold text-slate-900">1. Acesso, Ticket e Cadastro de Placa</h4>
            <p className="text-slate-600">
              Todo veículo que acessa o pátio tem sua placa registrada no sistema de leitura (SLPR) e recebe um ticket único (<code className="font-mono text-xs">TK-...</code>) com registro de data e hora. A saída física depende da validação do ticket ou da placa na portaria após quitação da tarifa devida ou confirmação de isenção.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-slate-700">
            <h4 className="font-semibold text-slate-900">2. Tarifação Rotativa por Fração de Horas</h4>
            <ul className="list-disc space-y-1 pl-5 text-slate-600">
              <li>
                <strong className="text-slate-800">Tolerância gratuita:</strong> até{' '}
                <span className="font-mono">{tarifa.tolerancia_minutos} minutos</span> de permanência sem custo.
              </li>
              <li>
                <strong className="text-slate-800">Primeira hora:</strong>{' '}
                <span className="font-mono">{tarifa.valor_primeira_hora_brl}</span> para veículos padrão (automóvel 1.0x), com multiplicadores por categoria.
              </li>
              <li>
                <strong className="text-slate-800">Frações subsequentes:</strong> após 60 minutos, cada bloco de{' '}
                <span className="font-mono">{tarifa.fracao_minutos} minutos</span> é tarifado em{' '}
                <span className="font-mono">{tarifa.valor_fracao_brl}</span> até o teto diário de{' '}
                <span className="font-mono">{tarifa.teto_diario_brl}</span>.
              </li>
            </ul>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-slate-700">
            <h4 className="font-semibold text-slate-900">3. Clientes com Vaga Fixa (Mensalistas)</h4>
            <p className="text-slate-600">
              Clientes mensalistas possuem vaga exclusiva vinculada às suas placas cadastradas, sendo isentos de cobrança rotativa na saída. Veículos rotativos não devem estacionar em vagas fixas demarcadas; caso ocorra ocupação indevida, o sistema sinaliza alerta imediato para realocação pela equipe do pátio.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-slate-700">
            <h4 className="font-semibold text-slate-900">4. Entrada Errada e Estorno na Portaria</h4>
            <p className="text-slate-600">
              Caso um veículo ingresse por engano na cancela, desista imediatamente ou tenha a placa digitada incorretamente, o operador registrará o evento de <em>Entrada Errada</em> com liberação da vaga e cancelamento integral da cobrança (R$ 0,00) com registro de motivo na trilha de auditoria.
            </p>
          </section>
        </article>
      )}

      {secao === 'cookies' && (
        <article className="space-y-6 rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2">
              <Lock className="h-5 w-5 text-sky-700" />
              <h3 className="text-base font-semibold text-slate-900">
                Política de Cookies, Armazenamento Local & Segurança
              </h3>
            </div>
            <span className="font-mono text-xs text-slate-500">Zero rastreadores de terceiros</span>
          </div>

          <section className="space-y-2 text-sm leading-relaxed text-slate-700">
            <h4 className="font-semibold text-slate-900">1. Uso de Cookies e Armazenamento Local</h4>
            <p className="text-slate-600">
              O PátioRotativo não utiliza cookies publicitários, pixels de rastreamento ou ferramentas de perfilamento comportamental. Somente mecanismos estritamente necessários à operação do painel administrativo e à comunicação segura com o servidor local são empregados.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-slate-700">
            <h4 className="font-semibold text-slate-900">2. Controles Técnicos e Integridade</h4>
            <ul className="list-disc space-y-1 pl-5 text-slate-600">
              <li>
                <strong className="text-slate-800">Sandbox AST para Tarifação:</strong> fórmulas de cobrança são avaliadas por analisador sintático restrito (<code className="font-mono text-xs">ast.NodeVisitor</code>), impedindo execução arbitrária de código.
              </li>
              <li>
                <strong className="text-slate-800">Rastreabilidade BPMN 2.0 & SoS:</strong> cada transição de entrada, pagamento, entrada errada e saída gera registro imutável com carimbo de data/hora.
              </li>
              <li>
                <strong className="text-slate-800">Minimização de Credenciais:</strong> chaves de serviços externos permanecem exclusivamente no ambiente do servidor, nunca expostas ao navegador.
              </li>
            </ul>
          </section>
        </article>
      )}

      {secao === 'direitos' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <article className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 lg:col-span-6">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <FileText className="h-4 w-4 text-sky-700" />
              <h3 className="text-base font-semibold text-slate-900">
                Direitos do Titular & Encarregado (DPO)
              </h3>
            </div>
            <p className="text-sm leading-relaxed text-slate-600">
              Nos termos do Art. 18 da LGPD, o titular dos dados pode solicitar a qualquer momento:
            </p>
            <ul className="list-disc space-y-1.5 pl-5 text-xs leading-relaxed text-slate-600">
              <li>Confirmação da existência de tratamento e acesso completo aos registros de estadias e cadastro.</li>
              <li>Correção de dados cadastrais incompletos, inexatos ou desatualizados (nome, telefone, placa).</li>
              <li>Anonimização, bloqueio ou eliminação de dados desnecessários ou excessivos.</li>
              <li>Portabilidade ou revisão de registros de cobrança fracionada.</li>
            </ul>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
              <div className="font-semibold text-slate-900">Encarregado pelo Tratamento de Dados (DPO)</div>
              <div className="mt-1">Atendimento administrativo na portaria central ou pelo formulário ao lado com geração de protocolo imediato.</div>
            </div>
          </article>

          <form
            onSubmit={handleEnviarSolicitacao}
            className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 lg:col-span-6"
          >
            <h3 className="border-b border-slate-100 pb-3 text-base font-semibold text-slate-900">
              Registrar Solicitação LGPD
            </h3>

            <div>
              <label htmlFor="lgpd-nome" className="block text-xs font-medium text-slate-700">
                Nome do Titular
              </label>
              <input
                id="lgpd-nome"
                type="text"
                required
                placeholder="Ex: Fernanda Lima"
                value={titularNome}
                onChange={(e) => setTitularNome(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="lgpd-doc" className="block text-xs font-medium text-slate-700">
                  CPF/CNPJ ou Placa
                </label>
                <input
                  id="lgpd-doc"
                  type="text"
                  required
                  placeholder="Ex: BRA2E19 ou 000.000.000-00"
                  value={titularDocOuPlaca}
                  onChange={(e) => setTitularDocOuPlaca(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="lgpd-tipo" className="block text-xs font-medium text-slate-700">
                  Tipo de Requisição
                </label>
                <select
                  id="lgpd-tipo"
                  value={tipoDireito}
                  onChange={(e) => setTipoDireito(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
                >
                  <option>Acesso e confirmação de dados</option>
                  <option>Correção de cadastro / placa</option>
                  <option>Eliminação ou anonimização</option>
                  <option>Revisão de cobrança / ticket</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="lgpd-detalhes" className="block text-xs font-medium text-slate-700">
                Observações (opcional)
              </label>
              <textarea
                id="lgpd-detalhes"
                rows={3}
                placeholder="Descreva os detalhes da solicitação..."
                value={detalhes}
                onChange={(e) => setDetalhes(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 p-3 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
              />
            </div>

            {erroForm && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {erroForm}
              </div>
            )}

            {protocolo && (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-900">
                <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
                <span>
                  Solicitação protocolada sob o nº <strong className="font-mono">{protocolo}</strong> e enviada à central de avisos do DPO.
                </span>
              </div>
            )}

            <button
              type="submit"
              disabled={enviando}
              className="w-full rounded-lg bg-sky-700 px-4 py-2.5 text-xs font-medium text-white hover:bg-sky-800 disabled:opacity-60"
            >
              {enviando ? 'Protocolando...' : 'Protocolar Solicitação LGPD'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
