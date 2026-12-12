export type TipoVeiculo = 'AUTOMOVEL' | 'UTILITARIO' | 'MOTOCICLETA' | 'ELETRICO';
export type MetodoPagamento =
  | 'PIX'
  | 'CARTAO_CREDITO'
  | 'CARTAO_DEBITO'
  | 'DINHEIRO'
  | 'ISENTO_VAGA_FIXA'
  | 'ENTRADA_ERRADA';
export type StatusEstadia = 'ESTACIONADO' | 'AGUARDANDO_SAIDA' | 'FINALIZADO' | 'ENTRADA_ERRADA';
export type ModalidadeCliente = 'MENSALISTA_FIXO' | 'ROTATIVO_CADASTRO';

export interface CalculoAstResumo {
  valor_centavos: number;
  valor_reais: number;
  valor_brl: string;
  em_tolerancia: boolean;
  fracoes_adicionais: number;
  blocos_cobrados_label: string;
  teto_aplicado: boolean;
  ast_nos_total: number;
}

export interface BpmnHistoricoItem {
  node_id: string;
  evento: string;
  timestamp: string;
}

export interface EstadiaItem {
  id: string;
  ticket_codigo: string;
  ticket_barras: string;
  placa: string;
  placa_raw: string;
  padrao_placa: 'Mercosul' | 'Antiga';
  tipo_veiculo: TipoVeiculo;
  tipo_veiculo_rotulo: string;
  multiplicador: number;
  vaga_codigo: string;
  status: StatusEstadia;
  cliente_id: string | null;
  cliente_nome: string | null;
  eh_vaga_fixa: boolean;
  alerta_vaga_errada: boolean;
  motivo_alerta: string | null;
  motivo_entrada_errada: string | null;
  entrada_em: string;
  pago_em: string | null;
  saida_em: string | null;
  minutos_decorridos: number;
  segundos_decorridos: number;
  metodo_pagamento: MetodoPagamento | null;
  bpmn_node_atual: string;
  bpmn_historico: BpmnHistoricoItem[];
  calculo_ast: CalculoAstResumo;
}

export interface VagaItem {
  codigo: string;
  setor: string;
  tipo_preferencial: string;
  ocupada: boolean;
  estadia_atual_id: string | null;
  placa_atual: string | null;
  eh_vaga_fixa: boolean;
  vaga_fixa_cliente_id: string | null;
  vaga_fixa_cliente_nome: string | null;
}

export interface ClienteItem {
  id: string;
  nome: string;
  documento: string;
  telefone: string;
  modalidade: ModalidadeCliente;
  modalidade_rotulo: string;
  placas: string[];
  vaga_fixa_codigo: string | null;
  mensalidade_reais: number;
  mensalidade_brl: string;
  ativo: boolean;
  criado_em: string;
}

export interface AvisoChatbotItem {
  id: string;
  nivel: 'INFO' | 'ALERTA' | 'CRITICO' | 'SUCESSO';
  titulo: string;
  mensagem: string;
  placa: string | null;
  vaga_codigo: string | null;
  ticket_codigo: string | null;
  lido: boolean;
  timestamp: string;
}

export interface PoliticaTarifa {
  tolerancia_minutos: number;
  fracao_minutos: number;
  valor_primeira_hora_reais: number;
  valor_primeira_hora_brl: string;
  valor_fracao_reais: number;
  valor_fracao_brl: string;
  teto_diario_reais: number;
  teto_diario_brl: string;
  formula_ast: string;
}

export interface BpmnLane {
  id: string;
  nome: string;
}

export interface BpmnNode {
  id: string;
  tipo: 'start_event' | 'task' | 'gateway_xor' | 'end_event' | 'end_event_error';
  lane: string;
  nome: string;
  sistema_sos?: string;
  x: number;
  y: number;
}

export interface BpmnFlow {
  id: string;
  de: string;
  para: string;
  rotulo: string;
}

export interface BpmnDefinicao {
  process_id: string;
  nome: string;
  lanes: BpmnLane[];
  nodes: BpmnNode[];
  flows: BpmnFlow[];
}

export interface SoSSistemaItem {
  codigo: string;
  nome: string;
  responsabilidade: string;
  autonomia: string;
  metrica_chave: string;
  estado: string;
}

export interface SoSEventoItem {
  id: string;
  sistema_origem: string;
  sistema_destino: string;
  tipo_evento: string;
  payload: string;
  timestamp: string;
}

export interface ResetDiarioInfo {
  horario_reset: string;
  fuso_horario: string;
  ultimo_reset_em: string;
  proximo_reset_em: string;
}

export interface DashboardPayload {
  metricas: {
    vagas_totais: number;
    vagas_livres: number;
    vagas_ocupadas: number;
    vagas_fixas_total: number;
    clientes_total: number;
    clientes_fixos_total: number;
    veiculos_ativos: number;
    alertas_vaga_errada: number;
    avisos_nao_lidos: number;
    receita_realizada_brl: string;
    receita_estimada_patio_brl: string;
    total_finalizadas: number;
  };
  tarifa: PoliticaTarifa;
  vagas: VagaItem[];
  clientes: ClienteItem[];
  estadias_ativas: EstadiaItem[];
  historico_finalizadas: EstadiaItem[];
  avisos_chatbot: AvisoChatbotItem[];
  bpmn: {
    definicao: BpmnDefinicao;
    tokens_por_no: Record<string, number>;
  };
  sos: {
    sistemas: SoSSistemaItem[];
    eventos: SoSEventoItem[];
  };
  reset_diario?: ResetDiarioInfo;
}

export interface ReciboPagamento {
  transacao_id: string;
  ticket_codigo: string;
  placa: string;
  valor_centavos: number;
  valor_brl: string;
  metodo: MetodoPagamento;
  autorizado_em: string;
}

export interface AvaliacaoAstResponse {
  valor_reais: number;
  valor_brl: string;
  minutos_permanencia: number;
  em_tolerancia: boolean;
  fracoes_adicionais: number;
  blocos_cobrados_label: string;
  teto_aplicado: boolean;
  formula_utilizada: string;
  ast_nos_total: number;
  ast_dump: string;
  arvore_ast: Record<string, unknown>;
}

export interface ModuloAstClasse {
  nome: string;
  linha: number;
  bases: string[];
  decoradores: string[];
  metodos: string[];
  docstring: string;
}

export interface ModuloAstItem {
  arquivo: string;
  camada: string;
  linhas: number;
  nos_ast: number;
  docstring: string;
  classes: ModuloAstClasse[];
  funcoes: string[];
  codigo_fonte: string;
}

export interface ArquiteturaAstResponse {
  resumo: {
    total_modulos: number;
    total_classes: number;
    total_metodos_funcoes: number;
    total_nos_ast: number;
  };
  modulos: ModuloAstItem[];
}
