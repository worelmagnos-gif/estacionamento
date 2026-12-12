import React, { useState } from 'react';
import { Banknote, CheckCircle2, CreditCard, DoorOpen, QrCode, Ticket, X } from 'lucide-react';
import type { EstadiaItem, MetodoPagamento, ReciboPagamento } from '../types/parking';
import { MercosulPlate } from './MercosulPlate';

interface CheckoutModalProps {
  estadia: EstadiaItem;
  onClose: () => void;
  onConfirmarPagamento: (estadiaId: string, metodo: MetodoPagamento) => Promise<{
    estadia: EstadiaItem;
    recibo: ReciboPagamento;
  }>;
  onLiberarSaida: (estadiaId: string) => Promise<void>;
  onAbrirTicket?: (estadia: EstadiaItem) => void;
}

const METODOS: Array<{ id: MetodoPagamento; rotulo: string; icon: React.ReactNode }> = [
  { id: 'PIX', rotulo: 'Pix Instantâneo', icon: <QrCode className="h-4 w-4" /> },
  { id: 'CARTAO_CREDITO', rotulo: 'Cartão de Crédito', icon: <CreditCard className="h-4 w-4" /> },
  { id: 'CARTAO_DEBITO', rotulo: 'Cartão de Débito', icon: <CreditCard className="h-4 w-4" /> },
  { id: 'DINHEIRO', rotulo: 'Dinheiro', icon: <Banknote className="h-4 w-4" /> },
];

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  estadia,
  onClose,
  onConfirmarPagamento,
  onLiberarSaida,
  onAbrirTicket,
}) => {
  const [metodo, setMetodo] = useState<MetodoPagamento>(
    estadia.eh_vaga_fixa ? 'ISENTO_VAGA_FIXA' : 'PIX',
  );
  const [processando, setProcessando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [recibo, setRecibo] = useState<ReciboPagamento | null>(null);
  const [estadiaAtual, setEstadiaAtual] = useState<EstadiaItem>(estadia);

  const horas = Math.floor(estadiaAtual.minutos_decorridos / 60);
  const mins = estadiaAtual.minutos_decorridos % 60;

  const handlePagar = async () => {
    setProcessando(true);
    setErro(null);
    try {
      const res = await onConfirmarPagamento(estadiaAtual.id, metodo);
      setEstadiaAtual(res.estadia);
      setRecibo(res.recibo);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao processar pagamento.');
    } finally {
      setProcessando(false);
    }
  };

  const handleLiberar = async () => {
    setProcessando(true);
    setErro(null);
    try {
      await onLiberarSaida(estadiaAtual.id);
      onClose();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao liberar saída.');
    } finally {
      setProcessando(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="checkout-modal-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="checkout-modal-title" className="text-base font-semibold text-slate-900">
              {estadiaAtual.eh_vaga_fixa
                ? 'Saída de Cliente com Vaga Fixa'
                : estadiaAtual.status === 'AGUARDANDO_SAIDA'
                  ? 'Validação de Ticket & Liberação de Cancela'
                  : 'Baixa de Ticket & Pagamento Rotativo'}
            </h2>
            <p className="mt-0.5 font-mono text-xs text-slate-500">
              Ticket {estadiaAtual.ticket_codigo} · Vaga {estadiaAtual.vaga_codigo} ·{' '}
              {estadiaAtual.tipo_veiculo_rotulo}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
            aria-label="Fechar janela"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-5">
            <div>
              <MercosulPlate placa={estadiaAtual.placa} padrao={estadiaAtual.padrao_placa} size="md" />
              {estadiaAtual.cliente_nome && (
                <div className="mt-2 text-xs font-medium text-slate-700">
                  Cliente: {estadiaAtual.cliente_nome}
                  {estadiaAtual.eh_vaga_fixa ? ' (Mensalista Vaga Fixa)' : ''}
                </div>
              )}
            </div>
            <div className="text-right">
              <div className="text-xs font-medium text-slate-500">Tempo apurado</div>
              <div className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {String(horas).padStart(2, '0')}h {String(mins).padStart(2, '0')}m
              </div>
              <div className="mt-0.5 text-xs text-slate-500">
                {estadiaAtual.calculo_ast.blocos_cobrados_label}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
            <div>
              <div className="text-xs text-slate-500">Regra aplicada (AST)</div>
              <div className="mt-1 text-sm font-medium text-slate-900">
                {estadiaAtual.eh_vaga_fixa
                  ? 'Isento · Mensalista Vaga Fixa'
                  : estadiaAtual.calculo_ast.em_tolerancia
                    ? 'Isenção por tolerância'
                    : `${estadiaAtual.calculo_ast.fracoes_adicionais} fração(ões) extra(s)`}
              </div>
              <div className="mt-0.5 text-xs text-slate-500">
                Ticket {estadiaAtual.ticket_codigo} · {estadiaAtual.multiplicador}x
              </div>
            </div>
            <div className="text-right">
              <div className="text-xs text-slate-500">Total a liquidar</div>
              <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {estadiaAtual.calculo_ast.valor_brl}
              </div>
              {estadiaAtual.calculo_ast.teto_aplicado && (
                <div className="mt-0.5 text-xs font-medium text-amber-700">Teto diário aplicado</div>
              )}
            </div>
          </div>

          {estadiaAtual.status === 'ESTACIONADO' && !estadiaAtual.eh_vaga_fixa && (
            <div>
              <div className="mb-2 text-xs font-medium text-slate-700">Método de Pagamento Rotativo</div>
              <div className="grid grid-cols-2 gap-2">
                {METODOS.map((item) => {
                  const ativo = metodo === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setMetodo(item.id)}
                      className={`flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left text-xs font-medium transition-colors ${
                        ativo
                          ? 'border-sky-600 bg-sky-50 text-sky-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {item.icon}
                      <span className="whitespace-nowrap">{item.rotulo}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {recibo && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                <span>Ticket {recibo.ticket_codigo} liquidado pelo sistema SPR</span>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 font-mono tabular-nums">
                <span>Transação: {recibo.transacao_id}</span>
                <span className="text-right">{recibo.valor_brl}</span>
              </div>
            </div>
          )}

          {erro && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {erro}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-6 py-4">
          {onAbrirTicket ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onAbrirTicket(estadiaAtual);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Ticket className="h-3.5 w-3.5" />
              <span>Ver Ticket</span>
            </button>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              Fechar
            </button>

            {estadiaAtual.eh_vaga_fixa || estadiaAtual.status === 'AGUARDANDO_SAIDA' ? (
              <button
                type="button"
                onClick={handleLiberar}
                disabled={processando}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-emerald-800 disabled:opacity-60 whitespace-nowrap"
              >
                <DoorOpen className="h-3.5 w-3.5" />
                <span>{processando ? 'Liberando...' : 'Validar Ticket & Liberar Saída'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handlePagar}
                disabled={processando}
                className="rounded-lg bg-sky-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-sky-800 disabled:opacity-60 whitespace-nowrap"
              >
                {processando ? 'Processando...' : `Confirmar Pagamento (${estadiaAtual.calculo_ast.valor_brl})`}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
