import type {
  ArquiteturaAstResponse,
  AvaliacaoAstResponse,
  DashboardPayload,
  EstadiaItem,
  MetodoPagamento,
  PoliticaTarifa,
  ReciboPagamento,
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
};
