import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Bell,
  CarFront,
  Clock,
  Code2,
  DoorOpen,
  GitBranch,
  LayoutGrid,
  Menu,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Ticket,
  Users,
  X,
} from 'lucide-react';
import { ArchitectureInspectorView } from './components/ArchitectureInspectorView';
import { BpmnDiagramView } from './components/BpmnDiagramView';
import { CheckoutModal } from './components/CheckoutModal';
import { ClientsView } from './components/ClientsView';
import { LegalPoliciesView, type LegalSecao } from './components/LegalPoliciesView';
import { MercosulPlate } from './components/MercosulPlate';
import { NotificationChatbotDrawer } from './components/NotificationChatbotDrawer';
import { TariffAstView } from './components/TariffAstView';
import { TicketModal } from './components/TicketModal';
import { WrongEntryModal } from './components/WrongEntryModal';
import { parkingApi } from './services/parkingApi';
import type {
  DashboardPayload,
  EstadiaItem,
  MetodoPagamento,
  ReciboPagamento,
  TipoVeiculo,
} from './types/parking';

type AbaAtiva = 'operacao' | 'clientes' | 'tarifa' | 'bpmn' | 'arquitetura' | 'privacidade';

const TITULOS_ABAS: Record<AbaAtiva, string> = {
  operacao: 'Operação & Pátio',
  clientes: 'Clientes & Vagas Fixas',
  tarifa: 'Tarifário & Motor AST',
  bpmn: 'Fluxo BPMN 2.0',
  arquitetura: 'Arquitetura SoS & DDD',
  privacidade: 'Privacidade & Termos',
};

function formatarCronometro(segundosTotais: number): string {
  const s = Math.max(0, Math.floor(segundosTotais));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const seg = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(seg).padStart(2, '0')}`;
}

export default function App() {
  const [aba, setAba] = useState<AbaAtiva>('operacao');
  const [secaoLegal, setSecaoLegal] = useState<LegalSecao>('privacidade');
  const [menuMobileAberto, setMenuMobileAberto] = useState(false);
  const [chatbotAberto, setChatbotAberto] = useState(false);

  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erroGeral, setErroGeral] = useState<string | null>(null);

  const [tickMs, setTickMs] = useState<number>(() => Date.now());
  const [ultimaSincronizacaoMs, setUltimaSincronizacaoMs] = useState<number>(() => Date.now());

  // Entrada com placa + emissão de ticket
  const [placaInput, setPlacaInput] = useState('');
  const [tipoVeiculo, setTipoVeiculo] = useState<TipoVeiculo>('AUTOMOVEL');
  const [vagaCodigo, setVagaCodigo] = useState('');
  const [minutosRetroativos, setMinutosRetroativos] = useState<number>(0);
  const [enviandoEntrada, setEnviandoEntrada] = useState(false);
  const [erroEntrada, setErroEntrada] = useState<string | null>(null);

  // Busca/Saída rápida por Ticket (tictic) ou Placa
  const [ticketSaidaInput, setTicketSaidaInput] = useState('');
  const [erroTicketSaida, setErroTicketSaida] = useState<string | null>(null);
  const [buscandoTicket, setBuscandoTicket] = useState(false);

  // Filtros do pátio ativo
  const [buscaPlaca, setBuscaPlaca] = useState('');
  const [filtroStatus, setFiltroStatus] = useState<
    'TODOS' | 'ESTACIONADO' | 'AGUARDANDO_SAIDA' | 'ALERTAS'
  >('TODOS');

  // Modais
  const [estadiaCheckout, setEstadiaCheckout] = useState<EstadiaItem | null>(null);
  const [estadiaTicket, setEstadiaTicket] = useState<EstadiaItem | null>(null);
  const [estadiaErroVaga, setEstadiaErroVaga] = useState<EstadiaItem | null>(null);
  const [acaoEmCursoId, setAcaoEmCursoId] = useState<string | null>(null);
  const [resetandoSistema, setResetandoSistema] = useState(false);

  const placaInputRef = useRef<HTMLInputElement | null>(null);

  const carregarDashboard = useCallback(async () => {
    try {
      const dados = await parkingApi.obterDashboard();
      setDashboard(dados);
      setUltimaSincronizacaoMs(Date.now());
      setErroGeral(null);
    } catch (e) {
      setErroGeral(e instanceof Error ? e.message : 'Falha ao conectar com o servidor Python.');
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    carregarDashboard();
    const poll = setInterval(carregarDashboard, 15000);
    return () => clearInterval(poll);
  }, [carregarDashboard]);

  useEffect(() => {
    const timer = setInterval(() => setTickMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const deltaSegundos = Math.max(0, Math.floor((tickMs - ultimaSincronizacaoMs) / 1000));

  const vagasLivres = useMemo(
    () => dashboard?.vagas.filter((v) => !v.ocupada) ?? [],
    [dashboard],
  );

  const clienteReconhecido = useMemo(() => {
    const limpo = placaInput.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (!limpo || !dashboard) return null;
    return (
      dashboard.clientes.find((c) =>
        c.placas.some((p) => p.replace(/[^A-Za-z0-9]/g, '').toUpperCase() === limpo),
      ) ?? null
    );
  }, [placaInput, dashboard]);

  const estadiasFiltradas = useMemo(() => {
    if (!dashboard) return [];
    const termo = buscaPlaca.trim().toUpperCase();
    return dashboard.estadias_ativas.filter((e) => {
      if (filtroStatus === 'ESTACIONADO' && e.status !== 'ESTACIONADO') return false;
      if (filtroStatus === 'AGUARDANDO_SAIDA' && e.status !== 'AGUARDANDO_SAIDA') return false;
      if (filtroStatus === 'ALERTAS' && !e.alerta_vaga_errada) return false;
      if (
        termo &&
        !e.placa.includes(termo) &&
        !e.vaga_codigo.includes(termo) &&
        !e.ticket_codigo.includes(termo)
      ) {
        return false;
      }
      return true;
    });
  }, [dashboard, buscaPlaca, filtroStatus]);

  const handleRegistrarEntrada = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!placaInput.trim()) {
      setErroEntrada('Informe a placa do veículo (ex: ABC1D23).');
      return;
    }
    setEnviandoEntrada(true);
    setErroEntrada(null);
    try {
      const novaEstadia = await parkingApi.registrarEntrada({
        placa: placaInput.trim(),
        tipo_veiculo: tipoVeiculo,
        vaga_codigo: vagaCodigo || undefined,
        minutos_retroativos: minutosRetroativos,
      });
      setPlacaInput('');
      setVagaCodigo('');
      setMinutosRetroativos(0);
      await carregarDashboard();
      setEstadiaTicket(novaEstadia);
    } catch (err) {
      setErroEntrada(err instanceof Error ? err.message : 'Não foi possível registrar a entrada.');
    } finally {
      setEnviandoEntrada(false);
    }
  };

  const handleBuscarSaidaTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticketSaidaInput.trim()) return;
    setBuscandoTicket(true);
    setErroTicketSaida(null);
    try {
      const estadia = await parkingApi.buscarPorTicketOuPlaca(ticketSaidaInput.trim());
      setTicketSaidaInput('');
      setEstadiaCheckout(estadia);
    } catch (err) {
      setErroTicketSaida(err instanceof Error ? err.message : 'Ticket ou placa não encontrado.');
    } finally {
      setBuscandoTicket(false);
    }
  };

  const handleAvancarTempo = async (estadiaId: string, minutos: number) => {
    setAcaoEmCursoId(estadiaId);
    try {
      await parkingApi.simularTempo(estadiaId, minutos);
      await carregarDashboard();
    } catch (err) {
      setErroGeral(err instanceof Error ? err.message : 'Erro ao simular tempo.');
    } finally {
      setAcaoEmCursoId(null);
    }
  };

  const handleConfirmarPagamento = async (
    estadiaId: string,
    metodo: MetodoPagamento,
  ): Promise<{ estadia: EstadiaItem; recibo: ReciboPagamento }> => {
    const res = await parkingApi.efetuarPagamento(estadiaId, metodo);
    await carregarDashboard();
    return res;
  };

  const handleLiberarSaida = async (estadiaId: string) => {
    setAcaoEmCursoId(estadiaId);
    try {
      await parkingApi.liberarSaida(estadiaId);
      await carregarDashboard();
    } finally {
      setAcaoEmCursoId(null);
    }
  };

  const handleCancelarEntradaErrada = async (estadiaId: string, motivo: string) => {
    await parkingApi.registrarEntradaErrada(estadiaId, motivo);
    await carregarDashboard();
  };

  const handleRealocarVaga = async (estadiaId: string, novaVaga: string) => {
    await parkingApi.realocarVaga(estadiaId, novaVaga);
    await carregarDashboard();
  };

  const handleResetDiario = async () => {
    setResetandoSistema(true);
    try {
      await parkingApi.resetarSistemaDiario();
      await carregarDashboard();
    } catch (err) {
      setErroGeral(err instanceof Error ? err.message : 'Erro ao executar reset diário.');
    } finally {
      setResetandoSistema(false);
    }
  };

  const focarNovaEntrada = () => {
    setAba('operacao');
    setTimeout(() => {
      placaInputRef.current?.focus();
    }, 60);
  };

  const placaPreview = useMemo(() => {
    const limpo = placaInput.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    return limpo || 'BRA2E19';
  }, [placaInput]);

  const padraoPreview: 'Mercosul' | 'Antiga' = /^[A-Z]{3}[0-9]{4}$/.test(placaPreview)
    ? 'Antiga'
    : 'Mercosul';

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Sidebar Desktop */}
      <aside className="hidden w-64 shrink-0 flex-col justify-between border-r border-slate-200 bg-white lg:flex">
        <div>
          <div className="flex h-16 items-center border-b border-slate-200 px-6">
            <span className="font-display text-lg font-bold tracking-tight text-slate-950 whitespace-nowrap">
              PátioRotativo
            </span>
          </div>

          <nav className="space-y-1 p-4" aria-label="Navegação principal">
            <button
              type="button"
              onClick={() => setAba('operacao')}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors whitespace-nowrap ${
                aba === 'operacao'
                  ? 'bg-sky-50 text-sky-900'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <CarFront className="h-4 w-4 shrink-0" />
              <span>Operação & Pátio</span>
            </button>

            <button
              type="button"
              onClick={() => setAba('clientes')}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors whitespace-nowrap ${
                aba === 'clientes'
                  ? 'bg-sky-50 text-sky-900'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Users className="h-4 w-4 shrink-0" />
              <span>Clientes & Vagas Fixas</span>
            </button>

            <button
              type="button"
              onClick={() => setAba('tarifa')}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors whitespace-nowrap ${
                aba === 'tarifa'
                  ? 'bg-sky-50 text-sky-900'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <SlidersHorizontal className="h-4 w-4 shrink-0" />
              <span>Tarifário & AST</span>
            </button>

            <button
              type="button"
              onClick={() => setAba('bpmn')}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors whitespace-nowrap ${
                aba === 'bpmn'
                  ? 'bg-sky-50 text-sky-900'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <GitBranch className="h-4 w-4 shrink-0" />
              <span>Fluxo BPMN 2.0</span>
            </button>

            <button
              type="button"
              onClick={() => setAba('arquitetura')}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors whitespace-nowrap ${
                aba === 'arquitetura'
                  ? 'bg-sky-50 text-sky-900'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Code2 className="h-4 w-4 shrink-0" />
              <span>Arquitetura SoS & DDD</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSecaoLegal('privacidade');
                setAba('privacidade');
              }}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors whitespace-nowrap ${
                aba === 'privacidade'
                  ? 'bg-sky-50 text-sky-900'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>Privacidade & Termos</span>
            </button>

            <div className="pt-2">
              <button
                type="button"
                onClick={() => setChatbotAberto(true)}
                className="flex w-full items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-left text-sm font-medium text-slate-800 transition-colors hover:bg-slate-100 whitespace-nowrap"
              >
                <span className="flex items-center gap-2.5">
                  <Bell className="h-4 w-4 text-sky-700 shrink-0" />
                  <span>Chatbot de Avisos</span>
                </span>
                {dashboard && dashboard.metricas.avisos_nao_lidos > 0 && (
                  <span className="font-mono text-xs font-bold text-amber-700 tabular-nums">
                    {dashboard.metricas.avisos_nao_lidos}
                  </span>
                )}
              </button>
            </div>
          </nav>
        </div>

        {dashboard && (
          <div className="border-t border-slate-200 p-5">
            <div className="text-xs font-semibold text-slate-900">Tabela Rotativa Vigente</div>
            <dl className="mt-3 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <dt className="text-slate-500">Tolerância</dt>
                <dd className="font-mono font-medium text-slate-900 tabular-nums">
                  {dashboard.tarifa.tolerancia_minutos} min
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-500">1ª hora</dt>
                <dd className="font-mono font-medium text-slate-900 tabular-nums">
                  {dashboard.tarifa.valor_primeira_hora_brl}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-500">Fração ({dashboard.tarifa.fracao_minutos} min)</dt>
                <dd className="font-mono font-medium text-slate-900 tabular-nums">
                  {dashboard.tarifa.valor_fracao_brl}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-500">Teto diário</dt>
                <dd className="font-mono font-medium text-slate-900 tabular-nums">
                  {dashboard.tarifa.teto_diario_brl}
                </dd>
              </div>
              <div className="flex items-center justify-between border-t border-slate-100 pt-2">
                <dt className="text-slate-500">Reset automático</dt>
                <dd className="font-mono font-medium text-slate-900 tabular-nums">
                  {dashboard.reset_diario?.horario_reset ?? '23:59'} BRT
                </dd>
              </div>
            </dl>
            <button
              type="button"
              disabled={resetandoSistema}
              onClick={handleResetDiario}
              className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50"
            >
              <RotateCcw className="h-3 w-3" />
              <span>{resetandoSistema ? 'Zerando...' : 'Zerar tudo (0)'}</span>
            </button>
          </div>
        )}
      </aside>

      {/* Drawer Mobile */}
      {menuMobileAberto && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/40"
            onClick={() => setMenuMobileAberto(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col bg-white p-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <span className="font-display text-base font-bold text-slate-950">PátioRotativo</span>
              <button
                type="button"
                onClick={() => setMenuMobileAberto(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                aria-label="Fechar menu"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="mt-4 space-y-1">
              {(Object.keys(TITULOS_ABAS) as AbaAtiva[]).map((chave) => (
                <button
                  key={chave}
                  type="button"
                  onClick={() => {
                    setAba(chave);
                    setMenuMobileAberto(false);
                  }}
                  className={`block w-full rounded-lg px-3 py-2.5 text-left text-sm font-medium ${
                    aba === chave
                      ? 'bg-sky-50 text-sky-900'
                      : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {TITULOS_ABAS[chave]}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setMenuMobileAberto(false);
                  setChatbotAberto(true);
                }}
                className="block w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-left text-sm font-medium text-slate-800"
              >
                Chatbot de Avisos
              </button>
            </nav>
          </aside>
        </div>
      )}

      {/* Conteúdo Principal */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar Contract: Breadcrumb à esquerda + 1 ação primária à direita */}
        <header className="flex h-16 items-center justify-between gap-8 border-b border-slate-200 bg-white px-4 sm:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMenuMobileAberto(true)}
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Abrir navegação"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="font-medium text-slate-400 hidden sm:inline">PátioRotativo</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <h1 className="font-semibold text-slate-900 truncate">{TITULOS_ABAS[aba]}</h1>
            </div>
          </div>

          <button
            type="button"
            onClick={focarNovaEntrada}
            className="inline-flex items-center gap-2 rounded-lg bg-sky-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-sky-800 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Registrar Entrada</span>
          </button>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-8">
          {erroGeral && (
            <div className="mb-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {erroGeral}
            </div>
          )}

          {carregando || !dashboard ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="h-24 animate-pulse rounded-xl border border-slate-200 bg-white" />
                ))}
              </div>
              <div className="h-80 animate-pulse rounded-xl border border-slate-200 bg-white" />
            </div>
          ) : aba === 'operacao' ? (
            <div className="space-y-6">
              {/* Faixa de 4 KPIs */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-xs font-medium text-slate-500">Vagas Livres no Pátio</div>
                  <div className="mt-2 flex items-baseline justify-between">
                    <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                      {dashboard.metricas.vagas_livres} / {dashboard.metricas.vagas_totais}
                    </span>
                    <span className="text-xs text-slate-500">
                      {dashboard.metricas.vagas_fixas_total} fixas reservadas
                    </span>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-xs font-medium text-slate-500">Veículos & Ocorrências</div>
                  <div className="mt-2 flex items-baseline justify-between">
                    <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                      {dashboard.metricas.veiculos_ativos}
                    </span>
                    <span
                      className={`text-xs font-medium ${
                        dashboard.metricas.alertas_vaga_errada > 0
                          ? 'text-red-700'
                          : 'text-slate-500'
                      }`}
                    >
                      {dashboard.metricas.alertas_vaga_errada > 0
                        ? `${dashboard.metricas.alertas_vaga_errada} em vaga errada`
                        : `${dashboard.metricas.clientes_fixos_total} clientes fixos`}
                    </span>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-xs font-medium text-slate-500">Em Aberto no Pátio (AST)</div>
                  <div className="mt-2 flex items-baseline justify-between">
                    <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                      {dashboard.metricas.receita_estimada_patio_brl}
                    </span>
                    <span className="text-xs text-slate-500">
                      Fração {dashboard.tarifa.fracao_minutos} min
                    </span>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-xs font-medium text-slate-500">Receita Liquidada</div>
                  <div className="mt-2 flex items-baseline justify-between">
                    <span className="font-mono text-2xl font-bold text-emerald-700 tabular-nums">
                      {dashboard.metricas.receita_realizada_brl}
                    </span>
                    <span className="text-xs text-slate-500">
                      {dashboard.metricas.total_finalizadas} concluídas
                    </span>
                  </div>
                </div>
              </div>

              {/* Cadastro de Placa (Ticket) + Validação Rápida de Saída por Ticket */}
              <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
                <section className="rounded-xl border border-slate-200 bg-white p-6 xl:col-span-8">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
                    <div>
                      <h2 className="text-base font-semibold text-slate-900">
                        Entrada de Veículo & Emissão de Ticket
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Identifica clientes com vaga fixa automaticamente e emite ticket rotativo com código de barras.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAba('clientes')}
                      className="text-xs font-medium text-sky-700 hover:underline whitespace-nowrap"
                    >
                      Cadastrar novo cliente
                    </button>
                  </div>

                  <form onSubmit={handleRegistrarEntrada} className="mt-5 grid grid-cols-1 items-end gap-4 md:grid-cols-12">
                    <div className="flex items-center gap-4 md:col-span-4">
                      <div className="hidden sm:block shrink-0">
                        <MercosulPlate placa={placaPreview} padrao={padraoPreview} size="sm" />
                      </div>
                      <div className="flex-1">
                        <label htmlFor="placa-entrada" className="block text-xs font-medium text-slate-700">
                          Placa do Veículo
                        </label>
                        <input
                          ref={placaInputRef}
                          id="placa-entrada"
                          type="text"
                          maxLength={8}
                          placeholder="Ex: BRA2E19"
                          value={placaInput}
                          onChange={(e) => setPlacaInput(e.target.value.toUpperCase())}
                          className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm font-semibold uppercase tracking-wider text-slate-900 placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="md:col-span-3">
                      <label htmlFor="tipo-entrada" className="block text-xs font-medium text-slate-700">
                        Categoria
                      </label>
                      <select
                        id="tipo-entrada"
                        value={tipoVeiculo}
                        onChange={(e) => setTipoVeiculo(e.target.value as TipoVeiculo)}
                        className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                      >
                        <option value="AUTOMOVEL">Automóvel (1.0x)</option>
                        <option value="UTILITARIO">Utilitário / SUV (1.25x)</option>
                        <option value="ELETRICO">Veículo Elétrico (0.9x)</option>
                        <option value="MOTOCICLETA">Motocicleta (0.6x)</option>
                      </select>
                    </div>

                    <div className="md:col-span-3">
                      <label htmlFor="vaga-entrada" className="block text-xs font-medium text-slate-700">
                        Vaga
                      </label>
                      <select
                        id="vaga-entrada"
                        value={vagaCodigo}
                        onChange={(e) => setVagaCodigo(e.target.value)}
                        className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                      >
                        <option value="">Automática ({vagasLivres.length} livres)</option>
                        {vagasLivres.map((v) => (
                          <option key={v.codigo} value={v.codigo}>
                            {v.codigo} {v.eh_vaga_fixa ? `· Fixa (${v.vaga_fixa_cliente_nome})` : '· Rotativa'}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="md:col-span-2">
                      <button
                        type="submit"
                        disabled={enviandoEntrada || vagasLivres.length === 0}
                        className="w-full rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                      >
                        {enviandoEntrada ? '...' : 'Emitir Ticket'}
                      </button>
                    </div>
                  </form>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2">
                      <label htmlFor="retro-entrada" className="text-slate-500">
                        Simular entrada retroativa:
                      </label>
                      <select
                        id="retro-entrada"
                        value={minutosRetroativos}
                        onChange={(e) => setMinutosRetroativos(Number(e.target.value))}
                        className="rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700"
                      >
                        <option value={0}>Agora (0 min)</option>
                        <option value={10}>10 min (Tolerância)</option>
                        <option value={45}>45 min (1ª hora)</option>
                        <option value={80}>1h 20m (+2 frações)</option>
                        <option value={160}>2h 40m</option>
                      </select>
                    </div>

                    {clienteReconhecido && (
                      <div className="font-medium text-sky-800">
                        Cliente identificado: {clienteReconhecido.nome}
                        {clienteReconhecido.vaga_fixa_codigo
                          ? ` · Vaga Fixa ${clienteReconhecido.vaga_fixa_codigo} (Isento)`
                          : ' · Cadastro Rotativo'}
                      </div>
                    )}
                  </div>

                  {erroEntrada && (
                    <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                      {erroEntrada}
                    </div>
                  )}
                </section>

                {/* Saída Rápida com Ticket (tictic) ou Placa */}
                <section className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 xl:col-span-4">
                  <div>
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                      <div className="flex items-center gap-2">
                        <Ticket className="h-4 w-4 text-sky-700" />
                        <h2 className="text-base font-semibold text-slate-900">
                          Saída com Ticket
                        </h2>
                      </div>
                      <button
                        type="button"
                        onClick={() => setChatbotAberto(true)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-700 hover:underline"
                      >
                        <Bell className="h-3.5 w-3.5" />
                        <span>Avisos ({dashboard.metricas.avisos_nao_lidos})</span>
                      </button>
                    </div>
                    <p className="mt-2 text-xs text-slate-500">
                      Leia o código do ticket (ex: <code className="font-mono">TK-...</code>) ou digite a placa para cobrar e liberar a cancela.
                    </p>
                  </div>

                  <form onSubmit={handleBuscarSaidaTicket} className="mt-4 space-y-3">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        placeholder="Ticket TK-... ou Placa"
                        value={ticketSaidaInput}
                        onChange={(e) => setTicketSaidaInput(e.target.value.toUpperCase())}
                        className="flex-1 rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm uppercase text-slate-900 placeholder:font-sans placeholder:normal-case placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={buscandoTicket || !ticketSaidaInput.trim()}
                        className="rounded-lg bg-sky-700 px-4 py-2 text-xs font-medium text-white hover:bg-sky-800 disabled:opacity-50 whitespace-nowrap"
                      >
                        {buscandoTicket ? '...' : 'Validar'}
                      </button>
                    </div>
                    {erroTicketSaida && (
                      <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                        {erroTicketSaida}
                      </div>
                    )}
                  </form>
                </section>
              </div>

              {/* Grid Principal: Pátio Ativo + Mapa de Vagas & Histórico */}
              <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
                {/* Tabela de Estadias Ativas */}
                <section className="rounded-xl border border-slate-200 bg-white xl:col-span-8">
                  <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-4">
                    <div>
                      <h2 className="text-base font-semibold text-slate-900">
                        Veículos Estacionados ({estadiasFiltradas.length})
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Tickets ativos, clientes de vaga fixa e ocorrências de entrada/vaga errada
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <div className="relative">
                        <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
                        <input
                          type="text"
                          placeholder="Buscar placa, ticket ou vaga..."
                          value={buscaPlaca}
                          onChange={(e) => setBuscaPlaca(e.target.value)}
                          className="w-48 rounded-lg border border-slate-200 py-1.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
                        />
                      </div>

                      <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                        {(
                          [
                            ['TODOS', 'Todos'],
                            ['ESTACIONADO', 'No Pátio'],
                            ['AGUARDANDO_SAIDA', 'Pagos'],
                            ['ALERTAS', 'Vaga Errada'],
                          ] as const
                        ).map(([chave, rotulo]) => (
                          <button
                            key={chave}
                            type="button"
                            onClick={() => setFiltroStatus(chave)}
                            className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                              filtroStatus === chave
                                ? 'bg-white text-slate-900 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {rotulo}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {estadiasFiltradas.length === 0 ? (
                    <div className="p-12 text-center">
                      <p className="text-sm font-medium text-slate-700">
                        Nenhum veículo encontrado neste filtro.
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Registre uma nova placa acima para emitir um ticket de entrada.
                      </p>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                            <th className="px-6 py-3">Placa · Ticket</th>
                            <th className="px-4 py-3">Vaga · Modalidade</th>
                            <th className="px-4 py-3">Permanência</th>
                            <th className="px-4 py-3">Regra / Ocorrência</th>
                            <th className="px-4 py-3 text-right">Valor</th>
                            <th className="px-6 py-3 text-right">Ações</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {estadiasFiltradas.map((estadia) => {
                            const segAtual =
                              estadia.status === 'ESTACIONADO'
                                ? estadia.segundos_decorridos + deltaSegundos
                                : estadia.segundos_decorridos;
                            const pago = estadia.status === 'AGUARDANDO_SAIDA';
                            const ocupado = acaoEmCursoId === estadia.id;

                            return (
                              <tr
                                key={estadia.id}
                                className={`transition-colors hover:bg-slate-50/70 ${
                                  estadia.alerta_vaga_errada ? 'bg-amber-50/40' : ''
                                }`}
                              >
                                <td className="px-6 py-3.5">
                                  <MercosulPlate
                                    placa={estadia.placa}
                                    padrao={estadia.padrao_placa}
                                    size="sm"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => setEstadiaTicket(estadia)}
                                    className="mt-1.5 flex items-center gap-1 font-mono text-[11px] font-medium text-sky-700 hover:underline"
                                  >
                                    <Ticket className="h-3 w-3" />
                                    <span>{estadia.ticket_codigo}</span>
                                  </button>
                                </td>
                                <td className="px-4 py-3.5">
                                  <div className="font-mono text-xs font-semibold text-slate-900">
                                    Vaga {estadia.vaga_codigo}
                                  </div>
                                  <div className="mt-0.5 text-xs text-slate-500">
                                    {estadia.eh_vaga_fixa
                                      ? `Vaga Fixa · ${estadia.cliente_nome}`
                                      : estadia.cliente_nome
                                        ? `${estadia.cliente_nome} · Rotativo`
                                        : estadia.tipo_veiculo_rotulo}
                                  </div>
                                </td>
                                <td className="px-4 py-3.5">
                                  <div className="flex items-center gap-1.5 font-mono text-xs font-semibold text-slate-900 tabular-nums">
                                    <Clock className="h-3.5 w-3.5 text-slate-400" />
                                    <span>{formatarCronometro(segAtual)}</span>
                                  </div>
                                  <div className="mt-0.5 text-[11px] text-slate-500">
                                    Entrada{' '}
                                    {new Date(estadia.entrada_em).toLocaleTimeString('pt-BR', {
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}
                                  </div>
                                </td>
                                <td className="px-4 py-3.5">
                                  <div className="text-xs font-medium text-slate-800">
                                    {estadia.calculo_ast.blocos_cobrados_label}
                                  </div>
                                  {estadia.alerta_vaga_errada ? (
                                    <div className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-red-700">
                                      <AlertTriangle className="h-3 w-3 shrink-0" />
                                      <span>Vaga errada (corrigir)</span>
                                    </div>
                                  ) : (
                                    <div
                                      className={`mt-0.5 text-[11px] font-medium ${
                                        pago
                                          ? 'text-emerald-700'
                                          : estadia.eh_vaga_fixa
                                            ? 'text-sky-800'
                                            : 'text-amber-700'
                                      }`}
                                    >
                                      {pago
                                        ? 'Pago · Aguardando saída'
                                        : estadia.eh_vaga_fixa
                                          ? 'Mensalista · Saída direta'
                                          : 'Em permanência rotativa'}
                                    </div>
                                  )}
                                </td>
                                <td className="px-4 py-3.5 text-right font-mono text-sm font-bold text-slate-900 tabular-nums">
                                  {estadia.calculo_ast.valor_brl}
                                </td>
                                <td className="px-6 py-3.5 text-right">
                                  <div className="inline-flex items-center justify-end gap-1.5">
                                    {!pago && !estadia.eh_vaga_fixa && (
                                      <button
                                        type="button"
                                        disabled={ocupado}
                                        onClick={() => handleAvancarTempo(estadia.id, 15)}
                                        title="Simular +15 minutos"
                                        className="rounded-md border border-slate-200 bg-white px-2 py-1.5 font-mono text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                                      >
                                        +15m
                                      </button>
                                    )}

                                    <button
                                      type="button"
                                      disabled={ocupado}
                                      onClick={() => setEstadiaErroVaga(estadia)}
                                      title="Tratar entrada errada ou trocar de vaga"
                                      className={`rounded-md border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                                        estadia.alerta_vaga_errada
                                          ? 'border-red-300 bg-red-50 text-red-800 hover:bg-red-100'
                                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                                      }`}
                                    >
                                      Erro
                                    </button>

                                    {pago || estadia.eh_vaga_fixa ? (
                                      <button
                                        type="button"
                                        disabled={ocupado}
                                        onClick={() => handleLiberarSaida(estadia.id)}
                                        className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
                                      >
                                        <DoorOpen className="h-3.5 w-3.5" />
                                        <span>Sair</span>
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        disabled={ocupado}
                                        onClick={() => setEstadiaCheckout(estadia)}
                                        className="inline-flex items-center gap-1.5 rounded-md bg-sky-700 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-sky-800 disabled:opacity-50 whitespace-nowrap"
                                      >
                                        <ArrowRightLeft className="h-3.5 w-3.5" />
                                        <span>Cobrar</span>
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                {/* Coluna Direita: Mapa de Vagas + Saídas & Ocorrências */}
                <div className="space-y-6 xl:col-span-4">
                  <section className="rounded-xl border border-slate-200 bg-white p-5">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                      <div className="flex items-center gap-2">
                        <LayoutGrid className="h-4 w-4 text-slate-500" />
                        <h3 className="text-sm font-semibold text-slate-900">Mapa de Vagas (SCV)</h3>
                      </div>
                      <span className="font-mono text-xs text-slate-500 tabular-nums">
                        {dashboard.metricas.vagas_livres} livres · {dashboard.metricas.vagas_fixas_total} fixas
                      </span>
                    </div>

                    <div className="mt-4 grid grid-cols-3 gap-2.5">
                      {dashboard.vagas.map((vaga) => {
                        const estadiaDaVaga = vaga.estadia_atual_id
                          ? dashboard.estadias_ativas.find((e) => e.id === vaga.estadia_atual_id)
                          : undefined;

                        const invasao = Boolean(estadiaDaVaga?.alerta_vaga_errada);

                        return (
                          <button
                            key={vaga.codigo}
                            type="button"
                            onClick={() => {
                              if (vaga.ocupada && estadiaDaVaga) {
                                setEstadiaCheckout(estadiaDaVaga);
                              } else if (!vaga.ocupada) {
                                setVagaCodigo(vaga.codigo);
                                focarNovaEntrada();
                              }
                            }}
                            className={`flex flex-col items-start justify-between rounded-lg border p-2.5 text-left transition-colors ${
                              invasao
                                ? 'border-red-300 bg-red-50 hover:bg-red-100/80'
                                : vaga.ocupada
                                  ? 'border-amber-200 bg-amber-50/70 hover:bg-amber-50'
                                  : vaga.eh_vaga_fixa
                                    ? 'border-sky-200 bg-sky-50/70 hover:bg-sky-50'
                                    : 'border-slate-200 bg-slate-50 hover:border-sky-400 hover:bg-sky-50/50'
                            }`}
                          >
                            <div className="flex w-full items-center justify-between">
                              <span className="font-mono text-xs font-bold text-slate-900">
                                {vaga.codigo}
                              </span>
                              <span
                                className={`text-[10px] font-semibold ${
                                  invasao
                                    ? 'text-red-700'
                                    : vaga.ocupada
                                      ? 'text-amber-800'
                                      : vaga.eh_vaga_fixa
                                        ? 'text-sky-800'
                                        : 'text-emerald-700'
                                }`}
                              >
                                {invasao
                                  ? 'Errada'
                                  : vaga.ocupada
                                    ? 'Ocupada'
                                    : vaga.eh_vaga_fixa
                                      ? 'Fixa'
                                      : 'Livre'}
                              </span>
                            </div>
                            <div className="mt-1.5 w-full truncate font-mono text-[11px] text-slate-600">
                              {vaga.placa_atual ||
                                (vaga.eh_vaga_fixa
                                  ? vaga.vaga_fixa_cliente_nome?.split(' ')[0]
                                  : vaga.tipo_preferencial.slice(0, 5))}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  <section className="rounded-xl border border-slate-200 bg-white p-5">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                      <h3 className="text-sm font-semibold text-slate-900">
                        Saídas & Entradas Erradas
                      </h3>
                      <span className="font-mono text-xs text-slate-500 tabular-nums">
                        {dashboard.historico_finalizadas.length} registros
                      </span>
                    </div>

                    {dashboard.historico_finalizadas.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-500">
                        Nenhuma saída concluída ainda.
                      </p>
                    ) : (
                      <ul className="mt-2 divide-y divide-slate-100">
                        {dashboard.historico_finalizadas.slice(0, 6).map((item) => {
                          const ehErro = item.status === 'ENTRADA_ERRADA';
                          return (
                            <li
                              key={item.id}
                              className="flex items-center justify-between gap-3 py-2.5 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="font-mono font-semibold text-slate-900 truncate">
                                  {item.placa} · {item.ticket_codigo} · Vaga {item.vaga_codigo}
                                </div>
                                <div className="text-[11px] text-slate-500 truncate">
                                  {ehErro
                                    ? `Entrada errada: ${item.motivo_entrada_errada}`
                                    : `${item.minutos_decorridos} min · ${
                                        item.eh_vaga_fixa
                                          ? 'Vaga Fixa'
                                          : item.metodo_pagamento ?? 'Isento'
                                      }`}
                                </div>
                              </div>
                              <span
                                className={`font-mono font-semibold tabular-nums shrink-0 ${
                                  ehErro ? 'text-red-700' : 'text-emerald-700'
                                }`}
                              >
                                {item.calculo_ast.valor_brl}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </section>
                </div>
              </div>
            </div>
          ) : aba === 'clientes' ? (
            <ClientsView
              clientes={dashboard.clientes}
              vagas={dashboard.vagas}
              onClienteCadastrado={carregarDashboard}
              onAbrirPrivacidade={() => {
                setSecaoLegal('privacidade');
                setAba('privacidade');
              }}
            />
          ) : aba === 'tarifa' ? (
            <TariffAstView tarifa={dashboard.tarifa} onAtualizarTarifa={carregarDashboard} />
          ) : aba === 'bpmn' ? (
            <BpmnDiagramView
              definicao={dashboard.bpmn.definicao}
              tokensPorNo={dashboard.bpmn.tokens_por_no}
              estadiasAtivas={dashboard.estadias_ativas}
              historicoFinalizadas={dashboard.historico_finalizadas}
            />
          ) : aba === 'privacidade' ? (
            <LegalPoliciesView
              secaoInicial={secaoLegal}
              tarifa={dashboard.tarifa}
              onSolicitacaoRegistrada={carregarDashboard}
            />
          ) : (
            <ArchitectureInspectorView
              sistemasSos={dashboard.sos.sistemas}
              eventosSos={dashboard.sos.eventos}
            />
          )}
        </main>

        <footer className="border-t border-slate-200 bg-white px-4 py-4 sm:px-8">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
            <span>© 2026 PátioRotativo · Conformidade LGPD (Lei nº 13.709/2018)</span>
            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => {
                  setSecaoLegal('privacidade');
                  setAba('privacidade');
                }}
                className="hover:text-slate-900 hover:underline whitespace-nowrap"
              >
                Política de Privacidade
              </button>
              <button
                type="button"
                onClick={() => {
                  setSecaoLegal('termos');
                  setAba('privacidade');
                }}
                className="hover:text-slate-900 hover:underline whitespace-nowrap"
              >
                Termos de Uso & Regulamento
              </button>
              <button
                type="button"
                onClick={() => {
                  setSecaoLegal('cookies');
                  setAba('privacidade');
                }}
                className="hover:text-slate-900 hover:underline whitespace-nowrap"
              >
                Cookies & Segurança
              </button>
              <button
                type="button"
                onClick={() => {
                  setSecaoLegal('direitos');
                  setAba('privacidade');
                }}
                className="hover:text-slate-900 hover:underline whitespace-nowrap"
              >
                Canal do Titular (DPO)
              </button>
            </div>
          </div>
        </footer>
      </div>

      {estadiaCheckout && (
        <CheckoutModal
          estadia={estadiaCheckout}
          onClose={() => setEstadiaCheckout(null)}
          onConfirmarPagamento={handleConfirmarPagamento}
          onLiberarSaida={handleLiberarSaida}
          onAbrirTicket={(est) => setEstadiaTicket(est)}
        />
      )}

      {estadiaTicket && (
        <TicketModal
          estadia={estadiaTicket}
          onClose={() => setEstadiaTicket(null)}
          onIrParaSaida={(est) => setEstadiaCheckout(est)}
        />
      )}

      {estadiaErroVaga && (
        <WrongEntryModal
          estadia={estadiaErroVaga}
          vagasLivres={vagasLivres}
          onClose={() => setEstadiaErroVaga(null)}
          onCancelarEntradaErrada={handleCancelarEntradaErrada}
          onRealocarVaga={handleRealocarVaga}
        />
      )}

      <NotificationChatbotDrawer
        aberto={chatbotAberto}
        avisos={dashboard?.avisos_chatbot ?? []}
        onFechar={() => setChatbotAberto(false)}
        onAtualizarDashboard={carregarDashboard}
      />
    </div>
  );
}
