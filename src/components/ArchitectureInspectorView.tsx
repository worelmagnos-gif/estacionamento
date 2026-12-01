import React, { useEffect, useState } from 'react';
import { Code2, Cpu, Layers } from 'lucide-react';
import type { ArquiteturaAstResponse, ModuloAstItem, SoSEventoItem, SoSSistemaItem } from '../types/parking';
import { parkingApi } from '../services/parkingApi';

interface ArchitectureInspectorViewProps {
  sistemasSos: SoSSistemaItem[];
  eventosSos: SoSEventoItem[];
}

export const ArchitectureInspectorView: React.FC<ArchitectureInspectorViewProps> = ({
  sistemasSos,
  eventosSos,
}) => {
  const [arqAst, setArqAst] = useState<ArquiteturaAstResponse | null>(null);
  const [moduloSelecionado, setModuloSelecionado] = useState<ModuloAstItem | null>(null);
  const [filtroCamada, setFiltroCamada] = useState<string>('TODAS');
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    let ativo = true;
    parkingApi
      .obterArquiteturaAst()
      .then((res) => {
        if (!ativo) return;
        setArqAst(res);
        setModuloSelecionado(res.modulos[0] ?? null);
      })
      .finally(() => {
        if (ativo) setCarregando(false);
      });
    return () => {
      ativo = false;
    };
  }, []);

  const camadas = arqAst
    ? ['TODAS', ...Array.from(new Set(arqAst.modulos.map((m) => m.camada)))]
    : ['TODAS'];

  const modulosFiltrados =
    arqAst?.modulos.filter((m) => filtroCamada === 'TODAS' || m.camada === filtroCamada) ?? [];

  return (
    <div className="space-y-8">
      {/* Seção SoS (System of Systems) */}
      <section className="space-y-4">
        <div className="border-b border-slate-200 pb-3">
          <h2 className="text-lg font-semibold text-slate-900">
            System of Systems (SoS) · Sistemas Constituintes Autônomos
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">
            Quatro subsistemas independentes coordenados via barramento de eventos em Python para entregar a capacidade emergente de estacionamento rotativo.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {sistemasSos.map((sys) => (
            <div
              key={sys.codigo}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5"
            >
              <div>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono font-bold text-sky-800">{sys.codigo}</span>
                  <span className="font-medium text-emerald-700">{sys.estado}</span>
                </div>
                <h3 className="mt-2 text-sm font-semibold text-slate-900">{sys.nome}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{sys.responsabilidade}</p>
              </div>
              <div className="mt-4 border-t border-slate-100 pt-3 font-mono text-xs text-slate-700 tabular-nums">
                {sys.metrica_chave}
              </div>
            </div>
          ))}
        </div>

        {/* Barramento de Eventos SoS */}
        <div className="rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-slate-500" />
              <h3 className="text-sm font-semibold text-slate-900">
                Barramento de Eventos SoS (Persistido em SQLite)
              </h3>
            </div>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              {eventosSos.length} eventos recentes
            </span>
          </div>
          <div className="max-h-60 divide-y divide-slate-100 overflow-y-auto">
            {eventosSos.map((ev) => (
              <div key={ev.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-semibold text-sky-800">
                    {ev.sistema_origem} → {ev.sistema_destino}
                  </span>
                  <span className="text-slate-300">·</span>
                  <span className="font-mono font-medium text-slate-800">{ev.tipo_evento}</span>
                  <span className="text-slate-300">·</span>
                  <span className="text-slate-600">{ev.payload}</span>
                </div>
                <span className="font-mono text-slate-400 tabular-nums">
                  {new Date(ev.timestamp).toLocaleTimeString('pt-BR')}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Seção Introspecção AST & Camadas DDD */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Introspecção Python AST & Camadas DDD
            </h2>
            <p className="mt-0.5 text-sm text-slate-500">
              Leitura real dos arquivos <code className="font-mono text-xs">.py</code> em execução usando{' '}
              <code className="font-mono text-xs">ast.parse()</code> e <code className="font-mono text-xs">ast.walk()</code>.
            </p>
          </div>
          {arqAst && (
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 font-mono tabular-nums">
              <span>{arqAst.resumo.total_modulos} módulos</span>
              <span>·</span>
              <span>{arqAst.resumo.total_classes} classes</span>
              <span>·</span>
              <span>{arqAst.resumo.total_metodos_funcoes} métodos</span>
              <span>·</span>
              <span className="font-semibold text-slate-900">{arqAst.resumo.total_nos_ast.toLocaleString('pt-BR')} nós AST</span>
            </div>
          )}
        </div>

        {/* Filtro de Camada */}
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
          {camadas.map((camada) => (
            <button
              key={camada}
              type="button"
              onClick={() => setFiltroCamada(camada)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                filtroCamada === camada
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {camada}
            </button>
          ))}
        </div>

        {carregando ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            Executando ast.parse() nos módulos Python...
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Lista de módulos */}
            <div className="max-h-[540px] divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white lg:col-span-5">
              {modulosFiltrados.map((mod) => {
                const ativo = moduloSelecionado?.arquivo === mod.arquivo;
                return (
                  <button
                    key={mod.arquivo}
                    type="button"
                    onClick={() => setModuloSelecionado(mod)}
                    className={`w-full px-4 py-3 text-left transition-colors ${
                      ativo ? 'bg-sky-50' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-900 truncate">
                        {mod.arquivo}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                        {mod.nos_ast} nós
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-500">
                      <span>{mod.camada}</span>
                      <span>·</span>
                      <span>{mod.classes.length} classe(s)</span>
                      <span>·</span>
                      <span>{mod.linhas} linhas</span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Detalhes & Código-Fonte Python */}
            {moduloSelecionado && (
              <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Code2 className="h-4 w-4 text-sky-700" />
                      <h3 className="font-mono text-sm font-semibold text-slate-900">
                        {moduloSelecionado.arquivo}
                      </h3>
                    </div>
                    {moduloSelecionado.docstring && (
                      <p className="mt-1 text-xs text-slate-500">{moduloSelecionado.docstring}</p>
                    )}
                  </div>
                  <span className="text-xs font-medium text-slate-600">{moduloSelecionado.camada}</span>
                </div>

                {moduloSelecionado.classes.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                      <Layers className="h-3.5 w-3.5 text-slate-500" />
                      <span>Classes extraídas via AST</span>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {moduloSelecionado.classes.map((cls) => (
                        <div
                          key={cls.nome}
                          className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs"
                        >
                          <div className="font-mono font-semibold text-slate-900">
                            class {cls.nome}
                            {cls.bases.length > 0 ? `(${cls.bases.join(', ')})` : ''}
                          </div>
                          <div className="mt-1 text-[11px] text-slate-500">
                            Linha {cls.linha} · {cls.metodos.length} método(s)
                          </div>
                          {cls.metodos.length > 0 && (
                            <div className="mt-1.5 font-mono text-[11px] text-slate-700 truncate">
                              {cls.metodos.join(', ')}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <div className="mb-1.5 text-xs font-medium text-slate-700">Código-fonte Python</div>
                  <pre className="max-h-80 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-4 font-mono text-[11px] leading-relaxed text-slate-100">
                    {moduloSelecionado.codigo_fonte}
                  </pre>
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
