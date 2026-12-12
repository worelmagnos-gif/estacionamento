import React, { useMemo, useState } from 'react';
import { UserPlus, ShieldCheck } from 'lucide-react';
import type { ClienteItem, ModalidadeCliente, VagaItem } from '../types/parking';
import { parkingApi } from '../services/parkingApi';
import { MercosulPlate } from './MercosulPlate';

interface ClientsViewProps {
  clientes: ClienteItem[];
  vagas: VagaItem[];
  onClienteCadastrado: () => Promise<void>;
  onAbrirPrivacidade?: () => void;
}

export const ClientsView: React.FC<ClientsViewProps> = ({
  clientes,
  vagas,
  onClienteCadastrado,
  onAbrirPrivacidade,
}) => {
  const [nome, setNome] = useState('');
  const [documento, setDocumento] = useState('');
  const [telefone, setTelefone] = useState('');
  const [modalidade, setModalidade] = useState<ModalidadeCliente>('MENSALISTA_FIXO');
  const [placas, setPlacas] = useState('');
  const [vagaFixa, setVagaFixa] = useState('');
  const [mensalidade, setMensalidade] = useState('0');

  const [salvando, setSalvando] = useState(false);
  const [mensagem, setMensagem] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);

  const vagasDisponiveisParaReserva = useMemo(
    () => vagas.filter((v) => !v.eh_vaga_fixa),
    [vagas],
  );

  const handleCadastrar = async (e: React.FormEvent) => {
    e.preventDefault();
    setSalvando(true);
    setMensagem(null);
    try {
      const criado = await parkingApi.cadastrarCliente({
        nome,
        documento,
        telefone,
        modalidade,
        placas,
        vaga_fixa_codigo: modalidade === 'MENSALISTA_FIXO' ? vagaFixa : undefined,
        mensalidade_reais: modalidade === 'MENSALISTA_FIXO' ? Number(mensalidade) || 0 : 0,
      });
      setNome('');
      setDocumento('');
      setTelefone('');
      setPlacas('');
      setVagaFixa('');
      await onClienteCadastrado();
      setMensagem({
        tipo: 'ok',
        texto: `Cliente ${criado.nome} cadastrado com sucesso${
          criado.vaga_fixa_codigo ? ` na vaga fixa ${criado.vaga_fixa_codigo}` : ''
        }.`,
      });
    } catch (err) {
      setMensagem({
        tipo: 'erro',
        texto: err instanceof Error ? err.message : 'Erro ao cadastrar cliente.',
      });
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-4">
        <h2 className="text-lg font-semibold text-slate-900">
          Clientes com Vaga Fixa & Cadastro de Novos Clientes
        </h2>
        <p className="mt-0.5 text-sm text-slate-500">
          Gerencie mensalistas com vaga fixa exclusiva e cadastros rotativos. Ao entrar pela portaria, veículos de vaga fixa são alocados automaticamente e isentos da tarifa fracionada.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Formulário de Novo Cliente */}
        <form
          onSubmit={handleCadastrar}
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5"
        >
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <UserPlus className="h-4 w-4 text-sky-700" />
            <h3 className="text-sm font-semibold text-slate-900">Novo Cliente</h3>
          </div>

          <div>
            <label htmlFor="cli-modalidade" className="block text-xs font-medium text-slate-700">
              Modalidade de Plano
            </label>
            <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setModalidade('MENSALISTA_FIXO')}
                className={`rounded-md px-3 py-2 text-xs font-medium transition-colors ${
                  modalidade === 'MENSALISTA_FIXO'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Vaga Fixa (Mensalista)
              </button>
              <button
                type="button"
                onClick={() => setModalidade('ROTATIVO_CADASTRO')}
                className={`rounded-md px-3 py-2 text-xs font-medium transition-colors ${
                  modalidade === 'ROTATIVO_CADASTRO'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Novo Cliente Rotativo
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="cli-nome" className="block text-xs font-medium text-slate-700">
              Nome Completo / Razão Social
            </label>
            <input
              id="cli-nome"
              type="text"
              required
              placeholder="Ex: Ana Paula Ferreira"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="cli-doc" className="block text-xs font-medium text-slate-700">
                CPF / CNPJ
              </label>
              <input
                id="cli-doc"
                type="text"
                placeholder="000.000.000-00"
                value={documento}
                onChange={(e) => setDocumento(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="cli-tel" className="block text-xs font-medium text-slate-700">
                Telefone / WhatsApp
              </label>
              <input
                id="cli-tel"
                type="text"
                placeholder="(11) 99999-0000"
                value={telefone}
                onChange={(e) => setTelefone(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="cli-placas" className="block text-xs font-medium text-slate-700">
              Placa(s) Vinculada(s) (separe por vírgula)
            </label>
            <input
              id="cli-placas"
              type="text"
              required
              placeholder="Ex: RTY4U55, ABC1D23"
              value={placas}
              onChange={(e) => setPlacas(e.target.value.toUpperCase())}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm uppercase text-slate-900 focus:border-sky-600 focus:outline-none"
            />
          </div>

          {modalidade === 'MENSALISTA_FIXO' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="cli-vaga" className="block text-xs font-medium text-slate-700">
                  Vaga Fixa Reservada
                </label>
                <select
                  id="cli-vaga"
                  required
                  value={vagaFixa}
                  onChange={(e) => setVagaFixa(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
                >
                  <option value="">Selecionar vaga...</option>
                  {vagasDisponiveisParaReserva.map((v) => (
                    <option key={v.codigo} value={v.codigo}>
                      {v.codigo} · {v.setor.split('·')[0].trim()}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="cli-mensal" className="block text-xs font-medium text-slate-700">
                  Mensalidade (R$)
                </label>
                <input
                  id="cli-mensal"
                  type="number"
                  min={0}
                  step="10"
                  value={mensalidade}
                  onChange={(e) => setMensalidade(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>
            </div>
          )}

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

          <p className="text-[11px] leading-relaxed text-slate-500">
            Os dados cadastrais e placas são tratados exclusivamente para controle de acesso, cobrança e reserva de vaga fixa conforme a{' '}
            <button
              type="button"
              onClick={onAbrirPrivacidade}
              className="font-medium text-sky-700 hover:underline"
            >
              Política de Privacidade (LGPD)
            </button>
            .
          </p>

          <button
            type="submit"
            disabled={salvando}
            className="w-full rounded-lg bg-sky-700 px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-sky-800 disabled:opacity-60"
          >
            {salvando ? 'Cadastrando...' : 'Cadastrar Cliente'}
          </button>
        </form>

        {/* Lista de Clientes */}
        <div className="rounded-xl border border-slate-200 bg-white lg:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-slate-500" />
              <h3 className="text-sm font-semibold text-slate-900">
                Base de Clientes ({clientes.length})
              </h3>
            </div>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              {clientes.filter((c) => c.modalidade === 'MENSALISTA_FIXO').length} com vaga fixa
            </span>
          </div>

          {clientes.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Nenhum cliente cadastrado até o momento.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {clientes.map((c) => (
                <div key={c.id} className="flex flex-wrap items-center justify-between gap-4 px-6 py-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">{c.nome}</span>
                      <span className="text-slate-300">·</span>
                      <span
                        className={`text-xs font-medium ${
                          c.modalidade === 'MENSALISTA_FIXO' ? 'text-sky-800' : 'text-slate-600'
                        }`}
                      >
                        {c.modalidade_rotulo}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 font-mono">
                      {c.documento} · {c.telefone}
                    </div>
                    <div className="flex flex-wrap gap-2 pt-1">
                      {c.placas.map((pl) => (
                        <MercosulPlate
                          key={pl}
                          placa={pl}
                          padrao={pl.includes('-') ? 'Antiga' : 'Mercosul'}
                          size="sm"
                        />
                      ))}
                    </div>
                  </div>

                  <div className="text-right">
                    {c.vaga_fixa_codigo ? (
                      <>
                        <div className="font-mono text-sm font-bold text-slate-900">
                          Vaga Fixa {c.vaga_fixa_codigo}
                        </div>
                        <div className="mt-0.5 font-mono text-xs text-emerald-700 tabular-nums">
                          {c.mensalidade_brl}/mês
                        </div>
                      </>
                    ) : (
                      <div className="text-xs text-slate-500">Tarifação Rotativa AST</div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
