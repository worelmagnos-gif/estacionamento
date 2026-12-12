import React, { useState } from 'react';
import { Check, Copy, Printer, Ticket, X } from 'lucide-react';
import type { EstadiaItem } from '../types/parking';
import { MercosulPlate } from './MercosulPlate';

interface TicketModalProps {
  estadia: EstadiaItem;
  onClose: () => void;
  onIrParaSaida?: (estadia: EstadiaItem) => void;
}

export const TicketModal: React.FC<TicketModalProps> = ({
  estadia,
  onClose,
  onIrParaSaida,
}) => {
  const [copiado, setCopiado] = useState(false);

  const barras = (estadia.ticket_barras || '849201734512')
    .split('')
    .map((d, idx) => {
      const n = Number(d) || 0;
      const largura = (n % 3) + 1;
      const x = idx * 14;
      return { x, largura, n };
    });

  const handleCopiar = async () => {
    try {
      await navigator.clipboard.writeText(estadia.ticket_codigo);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 1800);
    } catch {
      // ignora erro de clipboard
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ticket-modal-title"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2">
            <Ticket className="h-4 w-4 text-sky-700" />
            <h2 id="ticket-modal-title" className="text-base font-semibold text-slate-900">
              Ticket de Estacionamento
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
            aria-label="Fechar ticket"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6">
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5">
            <div className="flex items-start justify-between gap-3 border-b border-dashed border-slate-300 pb-4">
              <div>
                <div className="text-xs font-medium text-slate-500">Comprovante de Entrada</div>
                <div className="mt-0.5 font-mono text-xl font-bold tracking-wider text-slate-950 tabular-nums">
                  {estadia.ticket_codigo}
                </div>
                <div className="mt-1 text-xs text-slate-600">
                  {estadia.eh_vaga_fixa
                    ? `Vaga Fixa · ${estadia.cliente_nome ?? 'Mensalista'}`
                    : estadia.cliente_nome
                      ? `Rotativo · ${estadia.cliente_nome}`
                      : 'Rotativo por Fração de Horas'}
                </div>
              </div>
              <MercosulPlate placa={estadia.placa} padrao={estadia.padrao_placa} size="sm" />
            </div>

            <dl className="my-4 grid grid-cols-2 gap-y-2.5 text-xs">
              <div>
                <dt className="text-slate-500">Vaga alocada</dt>
                <dd className="mt-0.5 font-mono font-semibold text-slate-900">
                  Vaga {estadia.vaga_codigo}
                </dd>
              </div>
              <div className="text-right">
                <dt className="text-slate-500">Categoria</dt>
                <dd className="mt-0.5 font-medium text-slate-900">{estadia.tipo_veiculo_rotulo}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Data e hora entrada</dt>
                <dd className="mt-0.5 font-mono text-slate-900 tabular-nums">
                  {new Date(estadia.entrada_em).toLocaleString('pt-BR', {
                    day: '2-digit',
                    month: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </dd>
              </div>
              <div className="text-right">
                <dt className="text-slate-500">Apuração atual</dt>
                <dd className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                  {estadia.calculo_ast.valor_brl}
                </dd>
              </div>
            </dl>

            {/* Código de Barras SVG */}
            <div className="border-t border-dashed border-slate-300 pt-4 text-center">
              <svg
                viewBox="0 0 172 42"
                className="mx-auto h-11 w-48"
                role="img"
                aria-label={`Código de barras do ticket ${estadia.ticket_codigo}`}
              >
                {barras.map((b, i) => (
                  <g key={i}>
                    <rect x={b.x + 2} y={2} width={b.largura * 2} height={36} fill="#0f172a" />
                    <rect x={b.x + 8} y={2} width={((b.n + 1) % 2) + 1} height={36} fill="#0f172a" />
                  </g>
                ))}
              </svg>
              <div className="mt-1 font-mono text-[11px] tracking-[0.22em] text-slate-600 tabular-nums">
                {estadia.ticket_barras}
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopiar}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              {copiado ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiado ? 'Copiado' : 'Copiar Código'}</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Imprimir</span>
            </button>
          </div>

          {onIrParaSaida && estadia.status !== 'FINALIZADO' && estadia.status !== 'ENTRADA_ERRADA' && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onIrParaSaida(estadia);
              }}
              className="rounded-lg bg-sky-700 px-4 py-2 text-xs font-medium text-white hover:bg-sky-800 whitespace-nowrap"
            >
              Validar Saída
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
