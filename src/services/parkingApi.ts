import type {
  ArquiteturaAstResponse,
  AvaliacaoAstResponse,
  AvisoChatbotItem,
  ClienteItem,
  DashboardPayload,
  EstadiaItem,
  MetodoPagamento,
  ModalidadeCliente,
  PoliticaTarifa,
  ReciboPagamento,
  ResetDiarioInfo,
  TipoVeiculo,
} from '../types/parking';

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers ?? {}),
    },
    ...options,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.erro || `Falha na requisição (${res.status})`);
  }
  return data as T;
}

export const parkingApi = {
  obterDashboard(): Promise<DashboardPayload> {
    return requestJson<DashboardPayload>('/api/dashboard');
  },

  registrarEntrada(payload: {
    placa: string;
    tipo_veiculo: TipoVeiculo;
    vaga_codigo?: string;
    minutos_retroativos?: number;
  }): Promise<EstadiaItem> {
    return requestJson<EstadiaItem>('/api/estadias/entrada', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  buscarPorTicketOuPlaca(codigo: string): Promise<EstadiaItem> {
    return requestJson<EstadiaItem>(
      `/api/estadias/buscar?codigo=${encodeURIComponent(codigo)}`,
    );
  },

  cadastrarCliente(payload: {
    nome: string;
    documento: string;
    telefone: string;
    modalidade: ModalidadeCliente;
    placas: string;
    vaga_fixa_codigo?: string;
    mensalidade_reais: number;
  }): Promise<ClienteItem> {
    return requestJson<ClienteItem>('/api/clientes', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  registrarEntradaErrada(estadiaId: string, motivo: string): Promise<EstadiaItem> {
    return requestJson<EstadiaItem>(`/api/estadias/${estadiaId}/entrada-errada`, {
      method: 'POST',
      body: JSON.stringify({ motivo }),
    });
  },

  realocarVaga(estadiaId: string, novaVagaCodigo: string): Promise<EstadiaItem> {
    return requestJson<EstadiaItem>(`/api/estadias/${estadiaId}/realocar-vaga`, {
      method: 'POST',
      body: JSON.stringify({ nova_vaga_codigo: novaVagaCodigo }),
    });
  },

  simularTempo(estadiaId: string, adicionarMinutos: number): Promise<EstadiaItem> {
    return requestJson<EstadiaItem>(`/api/estadias/${estadiaId}/simular-tempo`, {
      method: 'POST',
      body: JSON.stringify({ adicionar_minutos: adicionarMinutos }),
    });
  },

  efetuarPagamento(
    estadiaId: string,
    metodoPagamento: MetodoPagamento,
  ): Promise<{ estadia: EstadiaItem; recibo: ReciboPagamento }> {
    return requestJson<{ estadia: EstadiaItem; recibo: ReciboPagamento }>(
      `/api/estadias/${estadiaId}/pagamento`,
      {
        method: 'POST',
        body: JSON.stringify({ metodo_pagamento: metodoPagamento }),
      },
    );
  },

  liberarSaida(estadiaId: string): Promise<EstadiaItem> {
    return requestJson<EstadiaItem>(`/api/estadias/${estadiaId}/saida`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  marcarAvisosLidos(): Promise<{ ok: boolean }> {
    return requestJson<{ ok: boolean }>('/api/avisos/lidos', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  emitirAviso(payload: {
    nivel: 'INFO' | 'ALERTA' | 'CRITICO' | 'SUCESSO';
    titulo: string;
    mensagem: string;
    placa?: string;
    vaga_codigo?: string;
  }): Promise<AvisoChatbotItem> {
    return requestJson<AvisoChatbotItem>('/api/avisos', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  perguntarChatbot(payload: {
    mensagem: string;
    historico: Array<{ role: 'user' | 'assistant'; texto: string }>;
  }): Promise<{ resposta: string }> {
    return requestJson<{ resposta: string }>('/api/chatbot', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  atualizarTarifa(payload: {
    tolerancia_minutos: number;
    fracao_minutos: number;
    valor_primeira_hora_reais: number;
    valor_fracao_reais: number;
    teto_diario_reais: number;
    formula_ast: string;
  }): Promise<PoliticaTarifa> {
    return requestJson<PoliticaTarifa>('/api/tarifa', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  avaliarAst(payload: {
    minutos: number;
    tipo_veiculo: TipoVeiculo;
    formula_ast?: string;
  }): Promise<AvaliacaoAstResponse> {
    return requestJson<AvaliacaoAstResponse>('/api/ast/avaliar', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  obterArquiteturaAst(): Promise<ArquiteturaAstResponse> {
    return requestJson<ArquiteturaAstResponse>('/api/arquitetura/ast');
  },

  resetarSistemaDiario(): Promise<ResetDiarioInfo> {
    return requestJson<ResetDiarioInfo>('/api/sistema/reset', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },
};
