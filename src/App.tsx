import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  CarFront,
  Clock,
  Code2,
  DoorOpen,
  GitBranch,
  LayoutGrid,
  Menu,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { ArchitectureInspectorView } from './components/ArchitectureInspectorView';
import { BpmnDiagramView } from './components/BpmnDiagramView';
import { CheckoutModal } from './components/CheckoutModal';
import { MercosulPlate } from './components/MercosulPlate';
import { TariffAstView } from './components/TariffAstView';
import { parkingApi } from './services/parkingApi';
import type {
  DashboardPayload,
  EstadiaItem,
  MetodoPagamento,
  ReciboPagamento,
  TipoVeiculo,
} from './types/parking';

type AbaAtiva = 'operacao' | 'tarifa' | 'bpmn' | 'arquitetura';

const TITULOS_ABAS: Record<AbaAtiva, string> = {
  operacao: 'Operação & Pátio',
  tarifa: 'Tarifário & Motor AST',
  bpmn: 'Fluxo BPMN 2.0',
  arquitetura: 'Arquitetura SoS & DDD',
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
  const [menuMobileAberto, setMenuMobileAberto] = useState(false);

  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erroGeral, setErroGeral] = useState<string | null>(null);

  // Relógio local para atualizar cronômetros a cada segundo
  const [tickMs, setTickMs] = useState<number>(() => Date.now());
  const [ultimaSincronizacaoMs, setUltimaSincronizacaoMs] = useState<number>(() => Date.now());

  // Formulário de cadastro rápido de placa
  const [placaInput, setPlacaInput] = useState('');
  const [tipoVeiculo, setTipoVeiculo] = useState<TipoVeiculo>('AUTOMOVEL');
  const [vagaCodigo, setVagaCodigo] = useState('');
  const [minutosRetroativos, setMinutosRetroativos] = useState<number>(0);
  const [enviandoEntrada, setEnviandoEntrada] = useState(false);
  const [erroEntrada, setErroEntrada] = useState<string | null>(null);

  // Filtros do pátio ativo
  const [buscaPlaca, setBuscaPlaca] = useState('');
  const [filtroStatus, setFiltroStatus] = useState<'TODOS' | 'ESTACIONADO' | 'AGUARDANDO_SAIDA'>('TODOS');

  // Modal de checkout / pagamento rotativo
  const [estadiaCheckout, setEstadiaCheckout] = useState<EstadiaItem | null>(null);
  const [acaoEmCursoId, setAcaoEmCursoId] = useState<string | null>(null);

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

  const estadiasFiltradas = useMemo(() => {
    if (!dashboard) return [];
    const termo = buscaPlaca.trim().toUpperCase();
    return dashboard.estadias_ativas.filter((e) => {
      if (filtroStatus !== 'TODOS' && e.status !== filtroStatus) return false;
      if (termo && !e.placa.includes(termo) && !e.vaga_codigo.includes(termo)) return false;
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
      await parkingApi.registrarEntrada({
        placa: placaInput.trim(),
        tipo_veiculo: tipoVeiculo,
        vaga_codigo: vagaCodigo || undefined,
        minutos_retroativos: minutosRetroativos,
      });
      setPlacaInput('');
      setVagaCodigo('');
      setMinutosRetroativos(0);
      await carregarDashboard();
    } catch (err) {
      setErroEntrada(err instanceof Error ? err.message : 'Não foi possível registrar a entrada.');
    } finally {
      setEnviandoEntrada(false);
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
            </dl>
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
                      {dashboard.metricas.vagas_ocupadas} ocupadas
                    </span>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-xs font-medium text-slate-500">Veículos em Rotativo</div>
                  <div className="mt-2 flex items-baseline justify-between">
                    <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                      {dashboard.metricas.veiculos_ativos}
                    </span>
                    <span className="text-xs text-slate-500">
                      Fração de {dashboard.tarifa.fracao_minutos} min
                    </span>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-xs font-medium text-slate-500">Em Aberto no Pátio (AST)</div>
                  <div className="mt-2 flex items-baseline justify-between">
                    <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                      {dashboard.metricas.receita_estimada_patio_brl}
                    </span>
                    <span className="text-xs text-slate-500">Cálculo em tempo real</span>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-xs font-medium text-slate-500">Receita Liquidada</div>
                  <div className="mt-2 flex items-baseline justify-between">
                    <span className="font-mono text-2xl font-bold text-emerald-700 tabular-nums">
                      {dashboard.metricas.receita_realizada_brl}
                    </span>
                    <span className="text-xs text-slate-500">
                      {dashboard.metricas.total_finalizadas} saída(s)
                    </span>
                  </div>
                </div>
              </div>

              {/* Cadastro de Placa & Entrada Rotativa */}
              <section className="rounded-xl border border-slate-200 bg-white p-6">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      Cadastro de Placa & Entrada Rotativa
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Validação pelo subsistema SLPR, alocação de vaga SCV e início da contagem por fração de horas.
                    </p>
                  </div>
                  <span className="text-xs text-slate-500">
                    Padrão Mercosul (ABC1D23) ou antigo (ABC1234)
                  </span>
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

                  <div className="md:col-span-2">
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
                          {v.codigo} · {v.setor.split('·')[0].trim()}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="md:col-span-2">
                    <label htmlFor="retro-entrada" className="block text-xs font-medium text-slate-700">
                      Entrada Inicial
                    </label>
                    <select
                      id="retro-entrada"
                      value={minutosRetroativos}
                      onChange={(e) => setMinutosRetroativos(Number(e.target.value))}
                      className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                    >
                      <option value={0}>Agora (0 min)</option>
                      <option value={10}>Simular 10 min (Tol.)</option>
                      <option value={45}>Simular 45 min (1ª h)</option>
                      <option value={80}>Simular 1h 20m (+2 fraç.)</option>
                      <option value={160}>Simular 2h 40m</option>
                    </select>
                  </div>

                  <div className="md:col-span-1">
                    <button
                      type="submit"
                      disabled={enviandoEntrada || vagasLivres.length === 0}
                      className="w-full rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                    >
                      {enviandoEntrada ? '...' : 'Entrar'}
                    </button>
                  </div>
                </form>

                {erroEntrada && (
                  <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                    {erroEntrada}
                  </div>
                )}
              </section>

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
                        Atualização automática por fração de {dashboard.tarifa.fracao_minutos} minutos
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <div className="relative">
                        <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
                        <input
                          type="text"
                          placeholder="Buscar placa ou vaga..."
                          value={buscaPlaca}
                          onChange={(e) => setBuscaPlaca(e.target.value)}
                          className="w-44 rounded-lg border border-slate-200 py-1.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
                        />
                      </div>

                      <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                        {(
                          [
                            ['TODOS', 'Todos'],
                            ['ESTACIONADO', 'No Pátio'],
                            ['AGUARDANDO_SAIDA', 'Pagos'],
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
                        Registre uma nova placa no formulário acima para iniciar uma estadia rotativa.
                      </p>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                            <th className="px-6 py-3">Placa</th>
                            <th className="px-4 py-3">Vaga · Veículo</th>
                            <th className="px-4 py-3">Permanência</th>
                            <th className="px-4 py-3">Frações (AST)</th>
                            <th className="px-4 py-3 text-right">Valor Atual</th>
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
                              <tr key={estadia.id} className="transition-colors hover:bg-slate-50/70">
                                <td className="px-6 py-3.5">
                                  <MercosulPlate
                                    placa={estadia.placa}
                                    padrao={estadia.padrao_placa}
                                    size="sm"
                                  />
                                </td>
                                <td className="px-4 py-3.5">
                                  <div className="font-mono text-xs font-semibold text-slate-900">
                                    Vaga {estadia.vaga_codigo}
                                  </div>
                                  <div className="mt-0.5 text-xs text-slate-500">
                                    {estadia.tipo_veiculo_rotulo}
                                  </div>
                                </td>
                                <td className="px-4 py-3.5">
                                  <div className="flex items-center gap-1.5 font-mono text-xs font-semibold text-slate-900 tabular-nums">
                                    <Clock className="h-3.5 w-3.5 text-slate-400" />
                                    <span>{formatarCronometro(segAtual)}</span>
                                  </div>
                                  <div className="mt-0.5 text-[11px] text-slate-500">
                                    Entrada {new Date(estadia.entrada_em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                                  </div>
                                </td>
                                <td className="px-4 py-3.5">
                                  <div className="text-xs font-medium text-slate-800">
                                    {estadia.calculo_ast.blocos_cobrados_label}
                                  </div>
                                  <div
                                    className={`mt-0.5 text-[11px] font-medium ${
                                      pago ? 'text-emerald-700' : 'text-amber-700'
                                    }`}
                                  >
                                    {pago ? 'Pago · Aguardando saída' : 'Em permanência rotativa'}
                                  </div>
                                </td>
                                <td className="px-4 py-3.5 text-right font-mono text-sm font-bold text-slate-900 tabular-nums">
                                  {estadia.calculo_ast.valor_brl}
                                </td>
                                <td className="px-6 py-3.5 text-right">
                                  <div className="inline-flex items-center justify-end gap-2">
                                    {!pago && (
                                      <button
                                        type="button"
                                        disabled={ocupado}
                                        onClick={() => handleAvancarTempo(estadia.id, 15)}
                                        title="Simular +15 minutos de permanência"
                                        className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                                      >
                                        +15m
                                      </button>
                                    )}

                                    {pago ? (
                                      <button
                                        type="button"
                                        disabled={ocupado}
                                        onClick={() => handleLiberarSaida(estadia.id)}
                                        className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
                                      >
                                        <DoorOpen className="h-3.5 w-3.5" />
                                        <span>Liberar</span>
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

                {/* Coluna Direita: Mapa de Vagas + Saídas Concluídas */}
                <div className="space-y-6 xl:col-span-4">
                  <section className="rounded-xl border border-slate-200 bg-white p-5">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                      <div className="flex items-center gap-2">
                        <LayoutGrid className="h-4 w-4 text-slate-500" />
                        <h3 className="text-sm font-semibold text-slate-900">Mapa de Vagas (SCV)</h3>
                      </div>
                      <span className="font-mono text-xs text-slate-500 tabular-nums">
                        {dashboard.metricas.vagas_livres} livres
                      </span>
                    </div>

                    <div className="mt-4 grid grid-cols-3 gap-2.5">
                      {dashboard.vagas.map((vaga) => {
                        const estadiaDaVaga = vaga.estadia_atual_id
                          ? dashboard.estadias_ativas.find((e) => e.id === vaga.estadia_atual_id)
                          : undefined;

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
                              vaga.ocupada
                                ? 'border-amber-200 bg-amber-50/70 hover:bg-amber-50'
                                : 'border-slate-200 bg-slate-50 hover:border-sky-400 hover:bg-sky-50/50'
                            }`}
                          >
                            <div className="flex w-full items-center justify-between">
                              <span className="font-mono text-xs font-bold text-slate-900">
                                {vaga.codigo}
                              </span>
                              <span
                                className={`text-[10px] font-semibold ${
                                  vaga.ocupada ? 'text-amber-800' : 'text-emerald-700'
                                }`}
                              >
                                {vaga.ocupada ? 'Ocupada' : 'Livre'}
                              </span>
                            </div>
                            <div className="mt-1.5 w-full truncate font-mono text-[11px] text-slate-600">
                              {vaga.placa_atual || vaga.tipo_preferencial.slice(0, 5)}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  <section className="rounded-xl border border-slate-200 bg-white p-5">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                      <h3 className="text-sm font-semibold text-slate-900">Saídas Recentes</h3>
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
                        {dashboard.historico_finalizadas.slice(0, 6).map((item) => (
                          <li key={item.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                            <div>
                              <div className="font-mono font-semibold text-slate-900">
                                {item.placa} · Vaga {item.vaga_codigo}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {item.minutos_decorridos} min · {item.metodo_pagamento ?? 'Isento'}
                              </div>
                            </div>
                            <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                              {item.calculo_ast.valor_brl}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                </div>
              </div>
            </div>
          ) : aba === 'tarifa' ? (
            <TariffAstView tarifa={dashboard.tarifa} onAtualizarTarifa={carregarDashboard} />
          ) : aba === 'bpmn' ? (
            <BpmnDiagramView
              definicao={dashboard.bpmn.definicao}
              tokensPorNo={dashboard.bpmn.tokens_por_no}
              estadiasAtivas={dashboard.estadias_ativas}
              historicoFinalizadas={dashboard.historico_finalizadas}
            />
          ) : (
            <ArchitectureInspectorView
              sistemasSos={dashboard.sos.sistemas}
              eventosSos={dashboard.sos.eventos}
            />
          )}
        </main>
      </div>

      {estadiaCheckout && (
        <CheckoutModal
          estadia={estadiaCheckout}
          onClose={() => setEstadiaCheckout(null)}
          onConfirmarPagamento={handleConfirmarPagamento}
          onLiberarSaida={handleLiberarSaida}
        />
      )}
    </div>
  );
}
