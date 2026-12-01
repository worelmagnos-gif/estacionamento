import React, { useEffect, useState } from 'react';
import { Play, RotateCcw, Save } from 'lucide-react';
import type { AvaliacaoAstResponse, PoliticaTarifa, TipoVeiculo } from '../types/parking';
import { parkingApi } from '../services/parkingApi';

interface TariffAstViewProps {
  tarifa: PoliticaTarifa;
  onAtualizarTarifa: () => Promise<void>;
}

const FORMULA_PADRAO =
  '0 if minutos <= tolerancia else min(teto_diario, (primeira_hora if minutos <= 60 else primeira_hora + ceil((minutos - 60) / fracao) * valor_fracao) * multiplicador)';

export const TariffAstView: React.FC<TariffAstViewProps> = ({ tarifa, onAtualizarTarifa }) => {
  const [tolerancia, setTolerancia] = useState<number>(tarifa.tolerancia_minutos);
  const [fracao, setFracao] = useState<number>(tarifa.fracao_minutos);
  const [primeiraHora, setPrimeiraHora] = useState<string>(String(tarifa.valor_primeira_hora_reais));
  const [valorFracao, setValorFracao] = useState<string>(String(tarifa.valor_fracao_reais));
  const [tetoDiario, setTetoDiario] = useState<string>(String(tarifa.teto_diario_reais));
  const [formulaAst, setFormulaAst] = useState<string>(tarifa.formula_ast);

  const [simMinutos, setSimMinutos] = useState<number>(78);
  const [simTipo, setSimTipo] = useState<TipoVeiculo>('AUTOMOVEL');
  const [simulacao, setSimulacao] = useState<AvaliacaoAstResponse | null>(null);

  const [salvando, setSalvando] = useState(false);
  const [mensagem, setMensagem] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);

  const executarSimulacaoAst = async (mins = simMinutos, tipo = simTipo, formula = formulaAst) => {
    try {
      const res = await parkingApi.avaliarAst({
        minutos: mins,
        tipo_veiculo: tipo,
        formula_ast: formula,
      });
      setSimulacao(res);
      setMensagem((prev) => (prev?.tipo === 'erro' ? null : prev));
    } catch (e) {
      setMensagem({
        tipo: 'erro',
        texto: e instanceof Error ? e.message : 'Fórmula AST inválida.',
      });
    }
  };

  useEffect(() => {
    executarSimulacaoAst(simMinutos, simTipo, formulaAst);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSalvar = async (e: React.FormEvent) => {
    e.preventDefault();
    setSalvando(true);
    setMensagem(null);
    try {
      await parkingApi.atualizarTarifa({
        tolerancia_minutos: Number(tolerancia),
        fracao_minutos: Number(fracao),
        valor_primeira_hora_reais: Number(primeiraHora),
        valor_fracao_reais: Number(valorFracao),
        teto_diario_reais: Number(tetoDiario),
        formula_ast: formulaAst,
      });
      await onAtualizarTarifa();
      await executarSimulacaoAst(simMinutos, simTipo, formulaAst);
      setMensagem({
        tipo: 'ok',
        texto: 'Política de fração de horas e expressão AST validadas e gravadas.',
      });
    } catch (err) {
      setMensagem({
        tipo: 'erro',
        texto: err instanceof Error ? err.message : 'Erro ao atualizar tarifário.',
      });
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-4">
        <h2 className="text-lg font-semibold text-slate-900">
          Tarifário por Fração de Horas & Motor Python AST
        </h2>
        <p className="mt-0.5 text-sm text-slate-500">
          As regras de cobrança rotativa são compiladas e validadas em árvore sintática abstrata (módulo nativo{' '}
          <code className="font-mono text-xs text-slate-800">ast</code> do Python) sem execução arbitrária.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Formulário de Tarifário + Fórmula AST */}
        <form
          onSubmit={handleSalvar}
          className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="tolerancia-input" className="block text-xs font-medium text-slate-700">
                Tolerância gratuita (min)
              </label>
              <input
                id="tolerancia-input"
                type="number"
                min={0}
                max={60}
                value={tolerancia}
                onChange={(e) => setTolerancia(Number(e.target.value))}
                className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-sky-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="fracao-select" className="block text-xs font-medium text-slate-700">
                Intervalo da fração de hora
              </label>
              <select
                id="fracao-select"
                value={fracao}
                onChange={(e) => setFracao(Number(e.target.value))}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
              >
                <option value={15}>15 minutos (1/4 de hora)</option>
                <option value={20}>20 minutos (1/3 de hora)</option>
                <option value={30}>30 minutos (1/2 hora)</option>
                <option value={60}>60 minutos (hora cheia)</option>
              </select>
            </div>

            <div>
              <label htmlFor="primeira-hora-input" className="block text-xs font-medium text-slate-700">
                Valor da 1ª hora (R$)
              </label>
              <input
                id="primeira-hora-input"
                type="number"
                step="0.50"
                min={1}
                value={primeiraHora}
                onChange={(e) => setPrimeiraHora(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-sky-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="valor-fracao-input" className="block text-xs font-medium text-slate-700">
                Valor por fração adicional (R$)
              </label>
              <input
                id="valor-fracao-input"
                type="number"
                step="0.50"
                min={0.5}
                value={valorFracao}
                onChange={(e) => setValorFracao(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-sky-600 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="teto-diario-input" className="block text-xs font-medium text-slate-700">
                Teto diário máximo (R$)
              </label>
              <input
                id="teto-diario-input"
                type="number"
                step="1"
                min={10}
                value={tetoDiario}
                onChange={(e) => setTetoDiario(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-sky-600 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="formula-ast-input" className="text-xs font-medium text-slate-700">
                Expressão Python AST (sandbox validado por ast.NodeVisitor)
              </label>
              <button
                type="button"
                onClick={() => setFormulaAst(FORMULA_PADRAO)}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Restaurar padrão</span>
              </button>
            </div>
            <textarea
              id="formula-ast-input"
              rows={3}
              value={formulaAst}
              onChange={(e) => setFormulaAst(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-900 focus:border-sky-600 focus:bg-white focus:outline-none"
            />
            <p className="mt-1.5 text-[11px] text-slate-500">
              Variáveis permitidas: <code className="font-mono">minutos</code>,{' '}
              <code className="font-mono">tolerancia</code>, <code className="font-mono">fracao</code>,{' '}
              <code className="font-mono">primeira_hora</code>, <code className="font-mono">valor_fracao</code>,{' '}
              <code className="font-mono">teto_diario</code>, <code className="font-mono">multiplicador</code> · Funções:{' '}
              <code className="font-mono">min, max, ceil, floor, round</code>
            </p>
          </div>

          {mensagem && (
            <div
              className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                mensagem.tipo === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-red-200 bg-red-50 text-red-700'
              }`}
            >
              {mensagem.texto}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => executarSimulacaoAst(simMinutos, simTipo, formulaAst)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Play className="h-3.5 w-3.5" />
              <span>Testar Expressão AST</span>
            </button>
            <button
              type="submit"
              disabled={salvando}
              className="inline-flex items-center gap-2 rounded-lg bg-sky-700 px-4 py-2 text-xs font-medium text-white hover:bg-sky-800 disabled:opacity-60 whitespace-nowrap"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{salvando ? 'Salvando...' : 'Salvar Tarifário'}</span>
            </button>
          </div>
        </form>

        {/* Simulador AST em tempo real */}
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Simulador & Árvore Sintática (AST)</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Inspecione o cálculo por fração de horas e o dump real gerado por{' '}
              <code className="font-mono">ast.dump()</code>.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="sim-min-input" className="block text-xs font-medium text-slate-700">
                Permanência (min)
              </label>
              <input
                id="sim-min-input"
                type="number"
                min={0}
                max={1440}
                value={simMinutos}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setSimMinutos(v);
                  executarSimulacaoAst(v, simTipo, formulaAst);
                }}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-sm tabular-nums focus:border-sky-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="sim-tipo-select" className="block text-xs font-medium text-slate-700">
                Categoria
              </label>
              <select
                id="sim-tipo-select"
                value={simTipo}
                onChange={(e) => {
                  const t = e.target.value as TipoVeiculo;
                  setSimTipo(t);
                  executarSimulacaoAst(simMinutos, t, formulaAst);
                }}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
              >
                <option value="AUTOMOVEL">Automóvel (1.0x)</option>
                <option value="UTILITARIO">Utilitário (1.25x)</option>
                <option value="ELETRICO">Elétrico (0.9x)</option>
                <option value="MOTOCICLETA">Motocicleta (0.6x)</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {[10, 45, 65, 78, 135, 300].map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setSimMinutos(m);
                  executarSimulacaoAst(m, simTipo, formulaAst);
                }}
                className={`rounded-md border px-2.5 py-1 font-mono text-xs tabular-nums transition-colors ${
                  simMinutos === m
                    ? 'border-sky-600 bg-sky-50 font-semibold text-sky-900'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {m}m
              </button>
            ))}
          </div>

          {simulacao && (
            <>
              <div className="flex items-baseline justify-between rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                <div>
                  <div className="text-xs text-slate-500">{simulacao.blocos_cobrados_label}</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    {simulacao.ast_nos_total} nós AST avaliados
                    {simulacao.teto_aplicado ? ' · Teto diário aplicado' : ''}
                  </div>
                </div>
                <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                  {simulacao.valor_brl}
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-xs font-medium text-slate-700">
                  Saída <code className="font-mono">ast.dump(tree)</code>
                </div>
                <pre className="max-h-60 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-slate-200">
                  {simulacao.ast_dump}
                </pre>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
