import React, { useState } from 'react';
import { AlertTriangle, ArrowRightLeft, Ban, X } from 'lucide-react';
import type { EstadiaItem, VagaItem } from '../types/parking';
import { MercosulPlate } from './MercosulPlate';

interface WrongEntryModalProps {
  estadia: EstadiaItem;
  vagasLivres: VagaItem[];
  onClose: () => void;
  onCancelarEntradaErrada: (estadiaId: string, motivo: string) => Promise<void>;
  onRealocarVaga: (estadiaId: string, novaVagaCodigo: string) => Promise<void>;
}

const MOTIVOS_PADRAO = [
  'Veículo entrou na cancela errada (retorno imediato)',
  'Placa digitada incorretamente na portaria',
  'Motorista desistiu da vaga por falta de espaço adequado',
  'Veículo invadiu vaga fixa e saiu em seguida',
];

export const WrongEntryModal: React.FC<WrongEntryModalProps> = ({
  estadia,
  vagasLivres,
  onClose,
  onCancelarEntradaErrada,
  onRealocarVaga,
}) => {
  const [modo, setModo] = useState<'cancelar' | 'realocar'>(
    estadia.alerta_vaga_errada && vagasLivres.length > 0 ? 'realocar' : 'cancelar',
  );
  const [motivo, setMotivo] = useState<string>(MOTIVOS_PADRAO[0]);
  const [novaVaga, setNovaVaga] = useState<string>(vagasLivres[0]?.codigo ?? '');
  const [processando, setProcessando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const handleConfirmar = async (e: React.FormEvent) => {
    e.preventDefault();
    setProcessando(true);
    setErro(null);
    try {
      if (modo === 'cancelar') {
        await onCancelarEntradaErrada(estadia.id, motivo);
      } else {
        if (!novaVaga) {
          throw new Error('Selecione uma vaga livre para realocar o veículo.');
        }
        await onRealocarVaga(estadia.id, novaVaga);
      }
      onClose();
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao processar ocorrência.');
    } finally {
      setProcessando(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wrong-entry-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            <h2 id="wrong-entry-title" className="text-base font-semibold text-slate-900">
              Tratar Carro em Entrada / Vaga Errada
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Fechar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleConfirmar} className="space-y-5 p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-center gap-3">
              <MercosulPlate placa={estadia.placa} padrao={estadia.padrao_placa} size="sm" />
              <div>
                <div className="font-mono text-xs font-semibold text-slate-900">
                  Ticket {estadia.ticket_codigo} · Vaga {estadia.vaga_codigo}
                </div>
                <div className="text-xs text-slate-500">
                  {estadia.alerta_vaga_errada
                    ? estadia.motivo_alerta
                    : 'Veículo com entrada ativa no pátio'}
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setModo('cancelar')}
              className={`flex items-center justify-center gap-2 rounded-md px-3 py-2 text-xs font-medium transition-colors ${
                modo === 'cancelar'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Ban className="h-3.5 w-3.5" />
              <span>Cancelar Entrada (R$ 0,00)</span>
            </button>
            <button
              type="button"
              onClick={() => setModo('realocar')}
              disabled={vagasLivres.length === 0 || estadia.status !== 'ESTACIONADO'}
              className={`flex items-center justify-center gap-2 rounded-md px-3 py-2 text-xs font-medium transition-colors disabled:opacity-50 ${
                modo === 'realocar'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ArrowRightLeft className="h-3.5 w-3.5" />
              <span>Trocar de Vaga</span>
            </button>
          </div>

          {modo === 'cancelar' ? (
            <div className="space-y-3">
              <label htmlFor="motivo-entrada-errada" className="block text-xs font-medium text-slate-700">
                Motivo do cancelamento / estorno sem cobrança
              </label>
              <select
                id="motivo-entrada-errada"
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
              >
                {MOTIVOS_PADRAO.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <p className="text-xs text-slate-500">
                Esta ação libera a vaga {estadia.vaga_codigo} imediatamente, encerra o ticket{' '}
                <span className="font-mono">{estadia.ticket_codigo}</span> com valor R$ 0,00 e registra aviso no Chatbot.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <label htmlFor="nova-vaga-select" className="block text-xs font-medium text-slate-700">
                Mover veículo da vaga {estadia.vaga_codigo} para nova vaga livre
              </label>
              <select
                id="nova-vaga-select"
                value={novaVaga}
                onChange={(e) => setNovaVaga(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
              >
                {vagasLivres.map((v) => (
                  <option key={v.codigo} value={v.codigo}>
                    {v.codigo} · {v.setor}
                    {v.eh_vaga_fixa ? ` (Fixa: ${v.vaga_fixa_cliente_nome})` : ' (Rotativa Livre)'}
                  </option>
                ))}
              </select>
            </div>
          )}

          {erro && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {erro}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Fechar
            </button>
            <button
              type="submit"
              disabled={processando}
              className={`rounded-lg px-4 py-2 text-xs font-medium text-white disabled:opacity-60 ${
                modo === 'cancelar'
                  ? 'bg-red-700 hover:bg-red-800'
                  : 'bg-sky-700 hover:bg-sky-800'
              }`}
            >
              {processando
                ? 'Processando...'
                : modo === 'cancelar'
                  ? 'Confirmar Entrada Errada'
                  : 'Confirmar Troca de Vaga'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
