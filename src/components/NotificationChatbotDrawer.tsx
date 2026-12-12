import React, { useState } from 'react';
import { AlertTriangle, Bell, CheckCheck, MessageSquare, Send, X } from 'lucide-react';
import type { AvisoChatbotItem } from '../types/parking';
import { parkingApi } from '../services/parkingApi';

interface NotificationChatbotDrawerProps {
  aberto: boolean;
  avisos: AvisoChatbotItem[];
  onFechar: () => void;
  onAtualizarDashboard: () => Promise<void>;
}

interface ChatMensagem {
  role: 'user' | 'assistant';
  texto: string;
}

const PERGUNTAS_RAPIDAS = [
  'Tem algum carro em vaga errada ou entrada errada?',
  'Quais clientes com vaga fixa estão no pátio?',
  'Resumo dos tickets ativos e valores atuais',
];

export const NotificationChatbotDrawer: React.FC<NotificationChatbotDrawerProps> = ({
  aberto,
  avisos,
  onFechar,
  onAtualizarDashboard,
}) => {
  const [abaInterna, setAbaInterna] = useState<'avisos' | 'chat'>('avisos');

  // Novo aviso operacional
  const [novoTitulo, setNovoTitulo] = useState('');
  const [novaMensagem, setNovaMensagem] = useState('');
  const [novaPlaca, setNovaPlaca] = useState('');
  const [nivelAviso, setNivelAviso] = useState<'ALERTA' | 'CRITICO' | 'INFO'>('ALERTA');
  const [enviandoAviso, setEnviandoAviso] = useState(false);

  // Chat Gemini
  const [mensagens, setMensagens] = useState<ChatMensagem[]>([
    {
      role: 'assistant',
      texto:
        'Olá! Sou o Chatbot de Avisos do PátioRotativo. Posso verificar tickets emitidos, vagas fixas reservadas, carros que entraram errado ou consultar qualquer placa no pátio.',
    },
  ]);
  const [inputChat, setInputChat] = useState('');
  const [pensando, setPensando] = useState(false);
  const [erroChat, setErroChat] = useState<string | null>(null);

  if (!aberto) return null;

  const handleMarcarLidos = async () => {
    await parkingApi.marcarAvisosLidos();
    await onAtualizarDashboard();
  };

  const handleCriarAviso = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!novoTitulo.trim() || !novaMensagem.trim()) return;
    setEnviandoAviso(true);
    try {
      await parkingApi.emitirAviso({
        nivel: nivelAviso,
        titulo: novoTitulo,
        mensagem: novaMensagem,
        placa: novaPlaca || undefined,
      });
      setNovoTitulo('');
      setNovaMensagem('');
      setNovaPlaca('');
      await onAtualizarDashboard();
    } finally {
      setEnviandoAviso(false);
    }
  };

  const enviarPerguntaChat = async (textoPergunta: string) => {
    const pergunta = textoPergunta.trim();
    if (!pergunta || pensando) return;

    const historicoAtual = [...mensagens, { role: 'user' as const, texto: pergunta }];
    setMensagens(historicoAtual);
    setInputChat('');
    setPensando(true);
    setErroChat(null);

    try {
      const res = await parkingApi.perguntarChatbot({
        mensagem: pergunta,
        historico: historicoAtual,
      });
      setMensagens([...historicoAtual, { role: 'assistant', texto: res.resposta }]);
    } catch (err) {
      setErroChat(err instanceof Error ? err.message : 'Erro ao consultar o Chatbot.');
    } finally {
      setPensando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/40" role="dialog" aria-modal="true" aria-label="Chatbot de Avisos">
      <div className="flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-sky-700" />
            <h2 className="text-base font-semibold text-slate-900">Chatbot de Avisos</h2>
          </div>
          <button
            type="button"
            onClick={onFechar}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Fechar Chatbot"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Abas internas */}
        <div className="grid grid-cols-2 gap-1 border-b border-slate-200 bg-slate-50 p-2">
          <button
            type="button"
            onClick={() => setAbaInterna('avisos')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              abaInterna === 'avisos'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Central de Avisos ({avisos.length})
          </button>
          <button
            type="button"
            onClick={() => setAbaInterna('chat')}
            className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              abaInterna === 'chat'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            <span>Conversar</span>
          </button>
        </div>

        {abaInterna === 'avisos' ? (
          <div className="flex flex-1 flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-2.5 text-xs">
              <span className="text-slate-500">Alertas automáticos (SBOT / SCV)</span>
              <button
                type="button"
                onClick={handleMarcarLidos}
                className="inline-flex items-center gap-1 font-medium text-sky-700 hover:text-sky-900"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                <span>Marcar lidos</span>
              </button>
            </div>

            <div className="flex-1 divide-y divide-slate-100 overflow-y-auto px-5">
              {avisos.map((aviso) => (
                <div key={aviso.id} className="py-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`font-semibold ${
                        aviso.nivel === 'CRITICO'
                          ? 'text-red-700'
                          : aviso.nivel === 'ALERTA'
                            ? 'text-amber-700'
                            : aviso.nivel === 'SUCESSO'
                              ? 'text-emerald-700'
                              : 'text-sky-800'
                      }`}
                    >
                      {aviso.nivel === 'CRITICO' && (
                        <AlertTriangle className="mr-1 inline h-3.5 w-3.5" />
                      )}
                      {aviso.titulo}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                      {new Date(aviso.timestamp).toLocaleTimeString('pt-BR', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <p className="mt-1 leading-relaxed text-slate-600">{aviso.mensagem}</p>
                  {(aviso.placa || aviso.ticket_codigo || aviso.vaga_codigo) && (
                    <div className="mt-1.5 font-mono text-[11px] text-slate-500">
                      {[aviso.ticket_codigo, aviso.placa, aviso.vaga_codigo && `Vaga ${aviso.vaga_codigo}`]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Emitir aviso manual */}
            <form onSubmit={handleCriarAviso} className="space-y-2.5 border-t border-slate-200 bg-slate-50 p-4">
              <div className="text-xs font-semibold text-slate-800">Emitir Aviso no Painel</div>
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={nivelAviso}
                  onChange={(e) => setNivelAviso(e.target.value as 'ALERTA' | 'CRITICO' | 'INFO')}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-900"
                >
                  <option value="ALERTA">Alerta</option>
                  <option value="CRITICO">Crítico</option>
                  <option value="INFO">Informativo</option>
                </select>
                <input
                  type="text"
                  placeholder="Placa (opcional)"
                  value={novaPlaca}
                  onChange={(e) => setNovaPlaca(e.target.value.toUpperCase())}
                  className="col-span-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs uppercase text-slate-900"
                />
              </div>
              <input
                type="text"
                required
                placeholder="Título (ex: Farol aceso na vaga A2)"
                value={novoTitulo}
                onChange={(e) => setNovoTitulo(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  placeholder="Mensagem de aviso para portaria/cliente..."
                  value={novaMensagem}
                  onChange={(e) => setNovaMensagem(e.target.value)}
                  className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900"
                />
                <button
                  type="submit"
                  disabled={enviandoAviso}
                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  Enviar
                </button>
              </div>
            </form>
          </div>
        ) : (
          <div className="flex flex-1 flex-col overflow-hidden">
            <div className="border-b border-slate-100 px-4 py-2.5">
              <div className="flex flex-wrap gap-1.5">
                {PERGUNTAS_RAPIDAS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => enviarPerguntaChat(q)}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-left text-[11px] text-slate-700 hover:bg-slate-100"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {mensagens.map((m, idx) => (
                <div
                  key={idx}
                  className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                      m.role === 'user'
                        ? 'bg-sky-700 text-white'
                        : 'border border-slate-200 bg-slate-50 text-slate-800'
                    }`}
                  >
                    {m.texto}
                  </div>
                </div>
              ))}
              {pensando && (
                <div className="text-xs text-slate-500">Consultando estado do pátio...</div>
              )}
              {erroChat && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {erroChat}
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                enviarPerguntaChat(inputChat);
              }}
              className="flex items-center gap-2 border-t border-slate-200 p-4"
            >
              <input
                type="text"
                placeholder="Pergunte sobre placas, tickets ou avisos..."
                value={inputChat}
                onChange={(e) => setInputChat(e.target.value)}
                className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
              />
              <button
                type="submit"
                disabled={pensando || !inputChat.trim()}
                className="inline-flex items-center justify-center rounded-lg bg-sky-700 p-2 text-white hover:bg-sky-800 disabled:opacity-50"
                aria-label="Enviar mensagem"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
