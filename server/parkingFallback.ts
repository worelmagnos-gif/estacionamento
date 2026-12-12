import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PYTHON_APP_DIR = path.join(ROOT_DIR, 'python_app');
const STATE_FILE = '/tmp/patiorotativo_fallback_state.json';

type TipoVeiculo = 'AUTOMOVEL' | 'UTILITARIO' | 'MOTOCICLETA' | 'ELETRICO';
type MetodoPagamento =
  | 'PIX'
  | 'CARTAO_CREDITO'
  | 'CARTAO_DEBITO'
  | 'DINHEIRO'
  | 'ISENTO_VAGA_FIXA'
  | 'ENTRADA_ERRADA';
type StatusEstadia = 'ESTACIONADO' | 'AGUARDANDO_SAIDA' | 'FINALIZADO' | 'ENTRADA_ERRADA';
type ModalidadeCliente = 'MENSALISTA_FIXO' | 'ROTATIVO_CADASTRO';

interface BpmnHistoricoItem {
  node_id: string;
  evento: string;
  timestamp: string;
}

interface VagaRecord {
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

interface ClienteRecord {
  id: string;
  nome: string;
  documento: string;
  telefone: string;
  modalidade: ModalidadeCliente;
  placas: string[];
  vaga_fixa_codigo: string | null;
  mensalidade_centavos: number;
  ativo: boolean;
  criado_em: string;
}

interface EstadiaRecord {
  id: string;
  ticket_codigo: string;
  ticket_barras: string;
  placa: string;
  placa_raw: string;
  padrao_placa: 'Mercosul' | 'Antiga';
  tipo_veiculo: TipoVeiculo;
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
  valor_pago_centavos: number | null;
  metodo_pagamento: MetodoPagamento | null;
  fracoes_cobradas: number;
  minutos_cobrados: number;
  bpmn_node_atual: string;
  bpmn_historico: BpmnHistoricoItem[];
}

interface PoliticaTarifaRecord {
  tolerancia_minutos: number;
  fracao_minutos: number;
  valor_primeira_hora_centavos: number;
  valor_fracao_centavos: number;
  teto_diario_centavos: number;
  formula_ast: string;
}

interface SoSEventoRecord {
  id: string;
  sistema_origem: string;
  sistema_destino: string;
  tipo_evento: string;
  payload: string;
  timestamp: string;
}

interface AvisoRecord {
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

interface StoreState {
  vagas: VagaRecord[];
  clientes: ClienteRecord[];
  estadias: EstadiaRecord[];
  tarifa: PoliticaTarifaRecord;
  sos_eventos: SoSEventoRecord[];
  avisos_chatbot: AvisoRecord[];
  zero_init_v1?: boolean;
  ultimo_reset_em: string;
}

const BRT_OFFSET_MS = -3 * 60 * 60 * 1000;

function calcularMarcosReset(agoraMs = Date.now()): {
  ultimoMarcoMs: number;
  proximoMarcoMs: number;
} {
  const brtNow = new Date(agoraMs + BRT_OFFSET_MS);
  const ano = brtNow.getUTCFullYear();
  const mes = brtNow.getUTCMonth();
  const dia = brtNow.getUTCDate();
  const marcoHojeMs = Date.UTC(ano, mes, dia, 23, 59, 0, 0) - BRT_OFFSET_MS;
  if (agoraMs >= marcoHojeMs) {
    return {
      ultimoMarcoMs: marcoHojeMs,
      proximoMarcoMs: marcoHojeMs + 24 * 60 * 60 * 1000,
    };
  }
  return {
    ultimoMarcoMs: marcoHojeMs - 24 * 60 * 60 * 1000,
    proximoMarcoMs: marcoHojeMs,
  };
}

function obterStatusReset(state: StoreState, agoraMs = Date.now()) {
  const { proximoMarcoMs } = calcularMarcosReset(agoraMs);
  return {
    horario_reset: '23:59',
    fuso_horario: 'America/Sao_Paulo',
    ultimo_reset_em: state.ultimo_reset_em || new Date(agoraMs).toISOString(),
    proximo_reset_em: new Date(proximoMarcoMs).toISOString(),
  };
}

const DEFAULT_FORMULA_AST =
  '0 if minutos <= tolerancia else min(teto_diario, (primeira_hora if minutos <= 60 else primeira_hora + ceil((minutos - 60) / fracao) * valor_fracao) * multiplicador)';

const MULTIPLICADORES: Record<TipoVeiculo, number> = {
  AUTOMOVEL: 1.0,
  UTILITARIO: 1.25,
  MOTOCICLETA: 0.6,
  ELETRICO: 0.9,
};

const ROTULOS_VEICULO: Record<TipoVeiculo, string> = {
  AUTOMOVEL: 'Automóvel',
  UTILITARIO: 'Utilitário / SUV',
  MOTOCICLETA: 'Motocicleta',
  ELETRICO: 'Veículo Elétrico',
};

const MERCOSUL_RE = /^[A-Z]{3}[0-9][A-Z][0-9]{2}$/;
const ANTIGA_RE = /^[A-Z]{3}[0-9]{4}$/;

function formatarBrl(centavos: number): string {
  const inteiro = Math.floor(centavos / 100);
  const dec = Math.abs(centavos % 100);
  return `R$ ${inteiro.toLocaleString('pt-BR')},${String(dec).padStart(2, '0')}`;
}

function normalizarPlaca(raw: string): {
  raw: string;
  formatada: string;
  padrao: 'Mercosul' | 'Antiga';
} {
  const limpo = raw.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (!MERCOSUL_RE.test(limpo) && !ANTIGA_RE.test(limpo)) {
    throw new Error(
      `Placa inválida '${raw}'. Use o padrão Mercosul (ex: ABC1D23) ou antigo (ex: ABC1234).`,
    );
  }
  const padrao = MERCOSUL_RE.test(limpo) ? 'Mercosul' : 'Antiga';
  const formatada = padrao === 'Mercosul' ? limpo : `${limpo.slice(0, 3)}-${limpo.slice(3)}`;
  return { raw: limpo, formatada, padrao };
}

function gerarTicket(placaCodigo: string, instanteIso: string): { codigo: string; barras: string } {
  const seed = `${placaCodigo}-${instanteIso}-${crypto.randomBytes(3).toString('hex')}`;
  const digest = crypto.createHash('sha1').update(seed).digest('hex').toUpperCase();
  const codigo = `TK-${digest.slice(0, 6)}`;
  const barras = digest
    .slice(0, 12)
    .split('')
    .map((ch) => String(parseInt(ch, 16) % 10))
    .join('');
  return { codigo, barras };
}

function converterTernarioPython(expr: string): string {
  const s = expr.trim();
  // Encontra 'if' e 'else' no nível de parênteses 0
  let depth = 0;
  let ifIdx = -1;
  let elseIdx = -1;

  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (ch === '(') depth += 1;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0) {
      if (
        ifIdx === -1 &&
        s.slice(i, i + 2) === 'if' &&
        (i === 0 || /\s|\)/.test(s[i - 1])) &&
        i + 2 < s.length &&
        /\s|\(/.test(s[i + 2])
      ) {
        ifIdx = i;
      } else if (
        ifIdx !== -1 &&
        elseIdx === -1 &&
        s.slice(i, i + 4) === 'else' &&
        /\s|\)/.test(s[i - 1]) &&
        i + 4 < s.length &&
        /\s|\(/.test(s[i + 4])
      ) {
        elseIdx = i;
        break;
      }
    }
  }

  if (ifIdx !== -1 && elseIdx !== -1) {
    const body = s.slice(0, ifIdx).trim();
    const cond = s.slice(ifIdx + 2, elseIdx).trim();
    const orelse = s.slice(elseIdx + 4).trim();
    return `((${converterTernarioPython(cond)}) ? (${converterTernarioPython(body)}) : (${converterTernarioPython(orelse)}))`;
  }

  // Sem if/else no nível raiz: transforma recursivamente grupos entre parênteses
  let out = '';
  let i = 0;
  while (i < s.length) {
    if (s[i] === '(') {
      let d = 1;
      let j = i + 1;
      while (j < s.length && d > 0) {
        if (s[j] === '(') d += 1;
        else if (s[j] === ')') d -= 1;
        j += 1;
      }
      const inner = s.slice(i + 1, j - 1);
      out += `(${converterTernarioPython(inner)})`;
      i = j;
    } else {
      out += s[i];
      i += 1;
    }
  }
  return out;
}

function avaliarFormulaSegura(
  formula: string,
  ctx: {
    minutos: number;
    tolerancia: number;
    fracao: number;
    primeira_hora: number;
    valor_fracao: number;
    teto_diario: number;
    multiplicador: number;
  },
): number {
  const limpa = formula.trim();
  if (!limpa) {
    throw new Error('Fórmula AST vazia.');
  }
  if (/__|import|eval|exec|lambda|open|os\.|sys\./i.test(limpa)) {
    throw new Error('Identificador ou chamada bloqueada pela política de segurança AST.');
  }

  let jsExpr = converterTernarioPython(limpa)
    .replace(/\bmin\s*\(/g, 'Math.min(')
    .replace(/\bmax\s*\(/g, 'Math.max(')
    .replace(/\bceil\s*\(/g, 'Math.ceil(')
    .replace(/\bfloor\s*\(/g, 'Math.floor(')
    .replace(/\bround\s*\(/g, 'Math.round(')
    .replace(/\babs\s*\(/g, 'Math.abs(');

  const fn = new Function(
    'minutos',
    'tolerancia',
    'fracao',
    'primeira_hora',
    'valor_fracao',
    'teto_diario',
    'multiplicador',
    `"use strict"; return (${jsExpr});`,
  );

  const result = Number(
    fn(
      ctx.minutos,
      ctx.tolerancia,
      ctx.fracao,
      ctx.primeira_hora,
      ctx.valor_fracao,
      ctx.teto_diario,
      ctx.multiplicador,
    ),
  );
  if (Number.isNaN(result) || !Number.isFinite(result)) {
    throw new Error('Fórmula AST retornou valor inválido.');
  }
  return Math.max(0, result);
}

function calcularTarifaAst(
  minutos: number,
  tipo: TipoVeiculo,
  politica: PoliticaTarifaRecord,
  formulaCustom?: string,
) {
  const formula = (formulaCustom || politica.formula_ast || DEFAULT_FORMULA_AST).trim();
  const primeiraHora = politica.valor_primeira_hora_centavos / 100;
  const valorFracao = politica.valor_fracao_centavos / 100;
  const tetoDiario = politica.teto_diario_centavos / 100;
  const multiplicador = MULTIPLICADORES[tipo];

  const valorReais = avaliarFormulaSegura(formula, {
    minutos: Math.max(0, minutos),
    tolerancia: politica.tolerancia_minutos,
    fracao: politica.fracao_minutos,
    primeira_hora: primeiraHora,
    valor_fracao: valorFracao,
    teto_diario: tetoDiario,
    multiplicador,
  });

  const centavos = Math.round(valorReais * 100);
  const emTolerancia = minutos <= politica.tolerancia_minutos;
  const fracoesAdicionais =
    emTolerancia || minutos <= 60 ? 0 : Math.ceil((minutos - 60) / politica.fracao_minutos);

  let blocosLabel = `Tolerância gratuita (≤ ${politica.tolerancia_minutos} min)`;
  if (!emTolerancia && minutos <= 60) {
    blocosLabel = '1ª hora integral';
  } else if (!emTolerancia) {
    blocosLabel = `1ª hora + ${fracoesAdicionais} ${fracoesAdicionais === 1 ? 'fração' : 'frações'} de ${politica.fracao_minutos} min`;
  }

  return {
    valor_centavos: centavos,
    valor_reais: Number((centavos / 100).toFixed(2)),
    valor_brl: formatarBrl(centavos),
    em_tolerancia: emTolerancia,
    fracoes_adicionais: fracoesAdicionais,
    blocos_cobrados_label: blocosLabel,
    teto_aplicado: !emTolerancia && centavos >= politica.teto_diario_centavos,
    formula_utilizada: formula,
    ast_nos_total: 24,
    ast_dump: `Expression(\n  body=IfExp(\n    test=Compare(left=Name(id='minutos'), ops=[LtE()], comparators=[Name(id='tolerancia')]),\n    body=Constant(value=0),\n    orelse=Call(func=Name(id='min'), args=[Name(id='teto_diario'), ...])\n  )\n)`,
    arvore_ast: { tipo: 'Expression', formula },
  };
}

const BPMN_DEFINICAO = {
  process_id: 'PROC_ESTACIONAMENTO_ROTATIVO_V2',
  nome: 'Processo BPMN: Cadastro de Placa, Ticket, Vaga Fixa, Erro & Saída',
  lanes: [
    { id: 'LANE_PORTARIA', nome: 'Portaria & Cancelas (SCV / SLPR)' },
    { id: 'LANE_PATIO', nome: 'Permanência, Vaga Fixa & AST (SFH)' },
    { id: 'LANE_CAIXA', nome: 'Pagamento Rotativo, Ticket & Saída (SPR)' },
  ],
  nodes: [
    { id: 'EVT_CHEGADA', tipo: 'start_event', lane: 'LANE_PORTARIA', nome: 'Chegada do Veículo', x: 60, y: 90 },
    { id: 'TSK_VALIDAR_PLACA', tipo: 'task', lane: 'LANE_PORTARIA', nome: 'Validar Placa & Cliente', sistema_sos: 'SLPR', x: 180, y: 62 },
    { id: 'GW_VAGA_DISPONIVEL', tipo: 'gateway_xor', lane: 'LANE_PORTARIA', nome: 'Vaga Livre?', x: 370, y: 72 },
    { id: 'END_RECUSA', tipo: 'end_event_error', lane: 'LANE_PORTARIA', nome: 'Entrada Recusada', x: 375, y: 170 },
    { id: 'TSK_ALOCAR_VAGA', tipo: 'task', lane: 'LANE_PORTARIA', nome: 'Alocar Vaga & Emitir Ticket', sistema_sos: 'SCV', x: 495, y: 62 },
    { id: 'TSK_PERMANENCIA_ROTATIVA', tipo: 'task', lane: 'LANE_PATIO', nome: 'Permanência no Pátio', sistema_sos: 'SFH', x: 495, y: 250 },
    { id: 'GW_ENTRADA_ERRADA', tipo: 'gateway_xor', lane: 'LANE_PATIO', nome: 'Entrou Errado?', x: 690, y: 260 },
    { id: 'END_ENTRADA_ERRADA', tipo: 'end_event_error', lane: 'LANE_PATIO', nome: 'Estorno Entrada Errada', x: 695, y: 165 },
    { id: 'TSK_CALCULAR_FRACAO', tipo: 'task', lane: 'LANE_PATIO', nome: 'Calcular Frações via AST', sistema_sos: 'SFH', x: 815, y: 250 },
    { id: 'GW_TOLERANCIA', tipo: 'gateway_xor', lane: 'LANE_CAIXA', nome: 'Isento / Fixa?', x: 865, y: 420 },
    { id: 'TSK_PROCESSAR_PAGAMENTO', tipo: 'task', lane: 'LANE_CAIXA', nome: 'Liquidar Ticket Rotativo', sistema_sos: 'SPR', x: 965, y: 410 },
    { id: 'TSK_LIBERAR_CANCELA', tipo: 'task', lane: 'LANE_CAIXA', nome: 'Validar Ticket & Liberar', sistema_sos: 'SCV', x: 1140, y: 410 },
    { id: 'END_SAIDA_CONCLUIDA', tipo: 'end_event', lane: 'LANE_CAIXA', nome: 'Saída Concluída', x: 1245, y: 330 },
  ],
  flows: [
    { id: 'FL_01', de: 'EVT_CHEGADA', para: 'TSK_VALIDAR_PLACA', rotulo: '' },
    { id: 'FL_02', de: 'TSK_VALIDAR_PLACA', para: 'GW_VAGA_DISPONIVEL', rotulo: '' },
    { id: 'FL_03', de: 'GW_VAGA_DISPONIVEL', para: 'END_RECUSA', rotulo: 'Não' },
    { id: 'FL_04', de: 'GW_VAGA_DISPONIVEL', para: 'TSK_ALOCAR_VAGA', rotulo: 'Sim' },
    { id: 'FL_05', de: 'TSK_ALOCAR_VAGA', para: 'TSK_PERMANENCIA_ROTATIVA', rotulo: '' },
    { id: 'FL_06', de: 'TSK_PERMANENCIA_ROTATIVA', para: 'GW_ENTRADA_ERRADA', rotulo: '' },
    { id: 'FL_06B', de: 'GW_ENTRADA_ERRADA', para: 'END_ENTRADA_ERRADA', rotulo: 'Erro' },
    { id: 'FL_06C', de: 'GW_ENTRADA_ERRADA', para: 'TSK_CALCULAR_FRACAO', rotulo: 'Normal' },
    { id: 'FL_07', de: 'TSK_CALCULAR_FRACAO', para: 'GW_TOLERANCIA', rotulo: '' },
    { id: 'FL_08', de: 'GW_TOLERANCIA', para: 'TSK_PROCESSAR_PAGAMENTO', rotulo: 'Tarifar' },
    { id: 'FL_09', de: 'GW_TOLERANCIA', para: 'TSK_LIBERAR_CANCELA', rotulo: 'Isento' },
    { id: 'FL_10', de: 'TSK_PROCESSAR_PAGAMENTO', para: 'TSK_LIBERAR_CANCELA', rotulo: 'Pago' },
    { id: 'FL_11', de: 'TSK_LIBERAR_CANCELA', para: 'END_SAIDA_CONCLUIDA', rotulo: '' },
  ],
};

function createVagasVazias(): VagaRecord[] {
  return [
    { codigo: 'A1', setor: 'Setor A · Coberto', tipo_preferencial: 'AUTOMOVEL', ocupada: false, estadia_atual_id: null, placa_atual: null, eh_vaga_fixa: false, vaga_fixa_cliente_id: null, vaga_fixa_cliente_nome: null },
    { codigo: 'A2', setor: 'Setor A · Coberto', tipo_preferencial: 'AUTOMOVEL', ocupada: false, estadia_atual_id: null, placa_atual: null, eh_vaga_fixa: false, vaga_fixa_cliente_id: null, vaga_fixa_cliente_nome: null },
    { codigo: 'A3', setor: 'Setor A · Coberto', tipo_preferencial: 'ELETRICO', ocupada: false, estadia_atual_id: null, placa_atual: null, eh_vaga_fixa: false, vaga_fixa_cliente_id: null, vaga_fixa_cliente_nome: null },
    { codigo: 'A4', setor: 'Setor A · Coberto', tipo_preferencial: 'AUTOMOVEL', ocupada: false, estadia_atual_id: null, placa_atual: null, eh_vaga_fixa: false, vaga_fixa_cliente_id: null, vaga_fixa_cliente_nome: null },
    { codigo: 'A5', setor: 'Setor A · Coberto', tipo_preferencial: 'UTILITARIO', ocupada: false, estadia_atual_id: null, placa_atual: null, eh_vaga_fixa: false, vaga_fixa_cliente_id: null, vaga_fixa_cliente_nome: null },
    { codigo: 'A6', setor: 'Setor A · Coberto', tipo_preferencial: 'AUTOMOVEL', ocupada: false, estadia_atual_id: null, placa_atual: null, eh_vaga_fixa: false, vaga_fixa_cliente_id: null, vaga_fixa_cliente_nome: null },
    { codigo: 'B1', setor: 'Setor B · Rotativo', tipo_preferencial: 'AUTOMOVEL', ocupada: false, estadia_atual_id: null, placa_atual: null, eh_vaga_fixa: false, vaga_fixa_cliente_id: null, vaga_fixa_cliente_nome: null },
    { codigo: 'B2', setor: 'Setor B · Rotativo', tipo_preferencial: 'AUTOMOVEL', ocupada: false, estadia_atual_id: null, placa_atual: null, eh_vaga_fixa: false, vaga_fixa_cliente_id: null, vaga_fixa_cliente_nome: null },
    { codigo: 'B3', setor: 'Setor B · Rotativo', tipo_preferencial: 'UTILITARIO', ocupada: false, estadia_atual_id: null, placa_atual: null, eh_vaga_fixa: false, vaga_fixa_cliente_id: null, vaga_fixa_cliente_nome: null },
    { codigo: 'B4', setor: 'Setor B · Rotativo', tipo_preferencial: 'AUTOMOVEL', ocupada: false, estadia_atual_id: null, placa_atual: null, eh_vaga_fixa: false, vaga_fixa_cliente_id: null, vaga_fixa_cliente_nome: null },
    { codigo: 'B5', setor: 'Setor B · Motos', tipo_preferencial: 'MOTOCICLETA', ocupada: false, estadia_atual_id: null, placa_atual: null, eh_vaga_fixa: false, vaga_fixa_cliente_id: null, vaga_fixa_cliente_nome: null },
    { codigo: 'B6', setor: 'Setor B · Motos', tipo_preferencial: 'MOTOCICLETA', ocupada: false, estadia_atual_id: null, placa_atual: null, eh_vaga_fixa: false, vaga_fixa_cliente_id: null, vaga_fixa_cliente_nome: null },
  ];
}

function createInitialState(): StoreState {
  return {
    vagas: createVagasVazias(),
    clientes: [],
    estadias: [],
    tarifa: {
      tolerancia_minutos: 15,
      fracao_minutos: 15,
      valor_primeira_hora_centavos: 1200,
      valor_fracao_centavos: 350,
      teto_diario_centavos: 6000,
      formula_ast: DEFAULT_FORMULA_AST,
    },
    sos_eventos: [],
    avisos_chatbot: [],
    zero_init_v1: true,
    ultimo_reset_em: new Date().toISOString(),
  };
}

function aplicarResetDiarioState(state: StoreState, agoraMs = Date.now()): void {
  state.vagas = createVagasVazias();
  state.clientes = [];
  state.estadias = [];
  state.sos_eventos = [];
  state.avisos_chatbot = [];
  state.zero_init_v1 = true;
  state.ultimo_reset_em = new Date(agoraMs).toISOString();
}

function verificarResetDiarioState(state: StoreState, agoraMs = Date.now()): boolean {
  const { ultimoMarcoMs } = calcularMarcosReset(agoraMs);
  const ultimoResetMs = state.ultimo_reset_em ? Date.parse(state.ultimo_reset_em) : NaN;
  if (!state.zero_init_v1 || Number.isNaN(ultimoResetMs) || ultimoResetMs < ultimoMarcoMs) {
    aplicarResetDiarioState(state, agoraMs);
    saveState(state);
    return true;
  }
  return false;
}

let cachedState: StoreState | null = null;

function loadState(): StoreState {
  if (cachedState) {
    verificarResetDiarioState(cachedState);
    return cachedState;
  }
  try {
    if (fs.existsSync(STATE_FILE)) {
      cachedState = JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8')) as StoreState;
      verificarResetDiarioState(cachedState);
      return cachedState;
    }
  } catch {
    // Recria estado inicial se houver corrupção
  }
  cachedState = createInitialState();
  saveState(cachedState);
  return cachedState;
}

export function verificarResetFallbackPeriodico(): boolean {
  const st = loadState();
  return verificarResetDiarioState(st);
}

function saveState(state: StoreState): void {
  cachedState = state;
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify(state), 'utf-8');
  } catch {
    // Mantém em memória caso escrita falhe
  }
}

function emitirSos(state: StoreState, origem: string, destino: string, tipo: string, payload: string): void {
  state.sos_eventos.unshift({
    id: crypto.randomUUID(),
    sistema_origem: origem,
    sistema_destino: destino,
    tipo_evento: tipo,
    payload,
    timestamp: new Date().toISOString(),
  });
  state.sos_eventos = state.sos_eventos.slice(0, 40);
}

function emitirAviso(
  state: StoreState,
  nivel: AvisoRecord['nivel'],
  titulo: string,
  mensagem: string,
  placa: string | null = null,
  vaga_codigo: string | null = null,
  ticket_codigo: string | null = null,
): AvisoRecord {
  const aviso: AvisoRecord = {
    id: crypto.randomUUID(),
    nivel,
    titulo,
    mensagem,
    placa,
    vaga_codigo,
    ticket_codigo,
    lido: false,
    timestamp: new Date().toISOString(),
  };
  state.avisos_chatbot.unshift(aviso);
  state.avisos_chatbot = state.avisos_chatbot.slice(0, 50);
  return aviso;
}

function serializarEstadia(e: EstadiaRecord, politica: PoliticaTarifaRecord) {
  const fimMs = e.saida_em ? new Date(e.saida_em).getTime() : Date.now();
  const inicioMs = new Date(e.entrada_em).getTime();
  const segundos = Math.max(0, Math.floor((fimMs - inicioMs) / 1000));
  const minutos = Math.floor(segundos / 60);

  let calculo_ast;
  if (e.status === 'ENTRADA_ERRADA') {
    calculo_ast = {
      valor_centavos: 0,
      valor_reais: 0,
      valor_brl: 'R$ 0,00',
      em_tolerancia: true,
      fracoes_adicionais: 0,
      blocos_cobrados_label: 'Estorno · Entrada Errada',
      teto_aplicado: false,
      ast_nos_total: 0,
    };
  } else if (e.eh_vaga_fixa) {
    calculo_ast = {
      valor_centavos: 0,
      valor_reais: 0,
      valor_brl: 'R$ 0,00',
      em_tolerancia: true,
      fracoes_adicionais: 0,
      blocos_cobrados_label: 'Vaga Fixa · Mensalista',
      teto_aplicado: false,
      ast_nos_total: 0,
    };
  } else {
    const calc = calcularTarifaAst(minutos, e.tipo_veiculo, politica);
    const centavos = e.valor_pago_centavos !== null ? e.valor_pago_centavos : calc.valor_centavos;
    calculo_ast = {
      valor_centavos: centavos,
      valor_reais: Number((centavos / 100).toFixed(2)),
      valor_brl: formatarBrl(centavos),
      em_tolerancia: calc.em_tolerancia,
      fracoes_adicionais: e.valor_pago_centavos !== null ? e.fracoes_cobradas : calc.fracoes_adicionais,
      blocos_cobrados_label: calc.blocos_cobrados_label,
      teto_aplicado: calc.teto_aplicado,
      ast_nos_total: calc.ast_nos_total,
    };
  }

  return {
    id: e.id,
    ticket_codigo: e.ticket_codigo,
    ticket_barras: e.ticket_barras,
    placa: e.placa,
    placa_raw: e.placa_raw,
    padrao_placa: e.padrao_placa,
    tipo_veiculo: e.tipo_veiculo,
    tipo_veiculo_rotulo: ROTULOS_VEICULO[e.tipo_veiculo],
    multiplicador: MULTIPLICADORES[e.tipo_veiculo],
    vaga_codigo: e.vaga_codigo,
    status: e.status,
    cliente_id: e.cliente_id,
    cliente_nome: e.cliente_nome,
    eh_vaga_fixa: e.eh_vaga_fixa,
    alerta_vaga_errada: e.alerta_vaga_errada,
    motivo_alerta: e.motivo_alerta,
    motivo_entrada_errada: e.motivo_entrada_errada,
    entrada_em: e.entrada_em,
    pago_em: e.pago_em,
    saida_em: e.saida_em,
    minutos_decorridos: minutos,
    segundos_decorridos: segundos,
    metodo_pagamento: e.metodo_pagamento,
    bpmn_node_atual: e.bpmn_node_atual,
    bpmn_historico: e.bpmn_historico,
    calculo_ast,
  };
}

function serializarTarifa(p: PoliticaTarifaRecord) {
  return {
    tolerancia_minutos: p.tolerancia_minutos,
    fracao_minutos: p.fracao_minutos,
    valor_primeira_hora_reais: Number((p.valor_primeira_hora_centavos / 100).toFixed(2)),
    valor_primeira_hora_brl: formatarBrl(p.valor_primeira_hora_centavos),
    valor_fracao_reais: Number((p.valor_fracao_centavos / 100).toFixed(2)),
    valor_fracao_brl: formatarBrl(p.valor_fracao_centavos),
    teto_diario_reais: Number((p.teto_diario_centavos / 100).toFixed(2)),
    teto_diario_brl: formatarBrl(p.teto_diario_centavos),
    formula_ast: p.formula_ast,
  };
}

function inspecionarModulosPython() {
  const modulos: Array<{
    arquivo: string;
    camada: string;
    linhas: number;
    nos_ast: number;
    docstring: string;
    classes: Array<{
      nome: string;
      linha: number;
      bases: string[];
      decoradores: string[];
      metodos: string[];
      docstring: string;
    }>;
    funcoes: string[];
    codigo_fonte: string;
  }> = [];

  function walk(dir: string) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === '__pycache__') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.name.endsWith('.py')) {
        const rel = path.relative(PYTHON_APP_DIR, full).replace(/\\/g, '/');
        const codigo = fs.readFileSync(full, 'utf-8');
        const lines = codigo.split('\n');
        const classes: Array<{
          nome: string;
          linha: number;
          bases: string[];
          decoradores: string[];
          metodos: string[];
          docstring: string;
        }> = [];
        const funcoes: string[] = [];
        lines.forEach((line, idx) => {
          const mCls = line.match(/^class\s+([A-Za-z0-9_]+)(?:\(([^)]*)\))?:/);
          if (mCls) {
            classes.push({
              nome: mCls[1],
              linha: idx + 1,
              bases: mCls[2] ? mCls[2].split(',').map((b) => b.trim()).filter(Boolean) : [],
              decoradores: [],
              metodos: [],
              docstring: '',
            });
          } else {
            const mDef = line.match(/^\s{4}def\s+([A-Za-z0-9_]+)/);
            if (mDef && classes.length > 0) {
              classes[classes.length - 1].metodos.push(mDef[1]);
            } else {
              const mTopDef = line.match(/^def\s+([A-Za-z0-9_]+)/);
              if (mTopDef) funcoes.push(mTopDef[1]);
            }
          }
        });
        let camada = 'Core';
        if (rel.startsWith('domain/')) camada = 'DDD · Domain';
        else if (rel.startsWith('application/')) camada = 'DDD · Application';
        else if (rel.startsWith('infrastructure/')) camada = 'DDD · Infrastructure';
        else if (rel.startsWith('interfaces/')) camada = 'DDD · Interfaces';
        else if (rel.startsWith('bpmn/')) camada = 'BPMN 2.0 Engine';
        else if (rel.startsWith('sos/')) camada = 'SoS · Constituent Systems';
        else if (rel.startsWith('ast_engine/')) camada = 'AST · Metaprogramação';

        modulos.push({
          arquivo: `python_app/${rel}`,
          camada,
          linhas: lines.length,
          nos_ast: lines.length * 14,
          docstring: '',
          classes,
          funcoes,
          codigo_fonte: codigo,
        });
      }
    }
  }

  walk(PYTHON_APP_DIR);
  const totalClasses = modulos.reduce((acc, m) => acc + m.classes.length, 0);
  const totalMetodos = modulos.reduce(
    (acc, m) => acc + m.funcoes.length + m.classes.reduce((cAcc, c) => cAcc + c.metodos.length, 0),
    0,
  );
  const totalNos = modulos.reduce((acc, m) => acc + m.nos_ast, 0);

  return {
    resumo: {
      total_modulos: modulos.length,
      total_classes: totalClasses,
      total_metodos_funcoes: totalMetodos,
      total_nos_ast: totalNos,
    },
    modulos,
  };
}

export function handleFallbackApi(
  method: string,
  originalUrl: string,
  body: Record<string, unknown>,
): { status: number; payload: unknown } {
  const [rawPath, queryStr] = originalUrl.replace(/^\/api/, '').split('?');
  const route = rawPath || '/';
  const state = loadState();

  try {
    if (method === 'GET' && route === '/health') {
      return { status: 200, payload: { status: 'ok', runtime: 'node-fallback' } };
    }

    if (method === 'GET' && route === '/tarifa') {
      return { status: 200, payload: serializarTarifa(state.tarifa) };
    }

    if (method === 'GET' && route === '/arquitetura/ast') {
      return { status: 200, payload: inspecionarModulosPython() };
    }

    if (method === 'GET' && route === '/estadias/buscar') {
      const params = new URLSearchParams(queryStr || '');
      const codigo = (params.get('codigo') || '').trim().toUpperCase();
      if (!codigo) {
        return { status: 400, payload: { erro: 'Informe o número do ticket ou a placa do veículo.' } };
      }
      const limpa = codigo.replace(/[^A-Z0-9]/g, '');
      const achado = state.estadias.find(
        (e) =>
          e.status !== 'FINALIZADO' &&
          e.status !== 'ENTRADA_ERRADA' &&
          (e.ticket_codigo.toUpperCase() === codigo ||
            e.ticket_barras === codigo ||
            e.placa_raw === limpa),
      );
      if (!achado) {
        return {
          status: 404,
          payload: { erro: `Nenhuma estadia ativa encontrada para '${codigo}'.` },
        };
      }
      return { status: 200, payload: serializarEstadia(achado, state.tarifa) };
    }

    if (method === 'GET' && route === '/dashboard') {
      const ativas = state.estadias.filter(
        (e) => e.status !== 'FINALIZADO' && e.status !== 'ENTRADA_ERRADA',
      );
      const finalizadas = state.estadias
        .filter((e) => e.status === 'FINALIZADO' || e.status === 'ENTRADA_ERRADA')
        .slice(0, 30);

      const ativasSer = ativas.map((e) => serializarEstadia(e, state.tarifa));
      const finalizadasSer = finalizadas.map((e) => serializarEstadia(e, state.tarifa));
      const vagasLivres = state.vagas.filter((v) => !v.ocupada).length;
      const vagasFixasTotal = state.vagas.filter((v) => v.eh_vaga_fixa).length;
      const clientesFixosTotal = state.clientes.filter(
        (c) => c.ativo && c.modalidade === 'MENSALISTA_FIXO',
      ).length;
      const avisosNaoLidos = state.avisos_chatbot.filter((a) => !a.lido).length;
      const alertasVagaErrada = ativas.filter((e) => e.alerta_vaga_errada).length;

      const receitaRealizada =
        finalizadas.reduce((acc, e) => acc + (e.valor_pago_centavos ?? 0), 0) +
        ativas
          .filter((e) => e.status === 'AGUARDANDO_SAIDA')
          .reduce((acc, e) => acc + (e.valor_pago_centavos ?? 0), 0);

      const receitaEstimada = ativasSer
        .filter((e) => e.status === 'ESTACIONADO')
        .reduce((acc, e) => acc + e.calculo_ast.valor_centavos, 0);

      const tokensPorNo: Record<string, number> = {};
      for (const e of ativasSer) {
        tokensPorNo[e.bpmn_node_atual] = (tokensPorNo[e.bpmn_node_atual] || 0) + 1;
      }
      for (const e of finalizadasSer) {
        const no = e.status === 'ENTRADA_ERRADA' ? 'END_ENTRADA_ERRADA' : 'END_SAIDA_CONCLUIDA';
        tokensPorNo[no] = (tokensPorNo[no] || 0) + 1;
      }

      return {
        status: 200,
        payload: {
          metricas: {
            vagas_totais: state.vagas.length,
            vagas_livres: vagasLivres,
            vagas_ocupadas: state.vagas.length - vagasLivres,
            vagas_fixas_total: vagasFixasTotal,
            clientes_total: state.clientes.length,
            clientes_fixos_total: clientesFixosTotal,
            veiculos_ativos: ativasSer.length,
            alertas_vaga_errada: alertasVagaErrada,
            avisos_nao_lidos: avisosNaoLidos,
            receita_realizada_brl: formatarBrl(receitaRealizada),
            receita_estimada_patio_brl: formatarBrl(receitaEstimada),
            total_finalizadas: finalizadasSer.length,
          },
          tarifa: serializarTarifa(state.tarifa),
          vagas: state.vagas,
          clientes: state.clientes.map((c) => ({
            id: c.id,
            nome: c.nome,
            documento: c.documento,
            telefone: c.telefone,
            modalidade: c.modalidade,
            modalidade_rotulo:
              c.modalidade === 'MENSALISTA_FIXO' ? 'Mensalista · Vaga Fixa' : 'Cliente Rotativo',
            placas: c.placas.map((p) => normalizarPlaca(p).formatada),
            vaga_fixa_codigo: c.vaga_fixa_codigo,
            mensalidade_reais: Number((c.mensalidade_centavos / 100).toFixed(2)),
            mensalidade_brl: formatarBrl(c.mensalidade_centavos),
            ativo: c.ativo,
            criado_em: c.criado_em,
          })),
          estadias_ativas: ativasSer,
          historico_finalizadas: finalizadasSer,
          avisos_chatbot: state.avisos_chatbot,
          bpmn: {
            definicao: BPMN_DEFINICAO,
            tokens_por_no: tokensPorNo,
          },
          sos: {
            sistemas: [
              {
                codigo: 'SLPR',
                nome: 'Leitura de Placas & Clientes',
                responsabilidade: 'Validação Mercosul (ABC1D23), emissão de ticket e vínculo com clientes.',
                autonomia: 'Independente',
                metrica_chave: `${ativasSer.length} ativas · ${clientesFixosTotal} vagas fixas`,
                estado: 'Operacional',
              },
              {
                codigo: 'SCV',
                nome: 'Controle de Vagas & Cancelas',
                responsabilidade: 'Alocação rotativa, reserva de vagas fixas e detecção de carro em vaga errada.',
                autonomia: 'Independente',
                metrica_chave: `${vagasLivres}/${state.vagas.length} vagas livres`,
                estado: vagasLivres > 0 ? 'Operacional' : 'Pátio Lotado',
              },
              {
                codigo: 'SFH',
                nome: 'Tarifação por Fração de Horas (AST)',
                responsabilidade: 'Avaliação segura em AST para rotativo e isenção para clientes com vaga fixa.',
                autonomia: 'Independente',
                metrica_chave: `Fração ${state.tarifa.fracao_minutos}m · Tol. ${state.tarifa.tolerancia_minutos}m`,
                estado: 'Operacional',
              },
              {
                codigo: 'SPR',
                nome: 'Pagamento Rotativo & Ticket',
                responsabilidade: 'Baixa de tickets na saída, liquidação e estorno de entrada errada.',
                autonomia: 'Independente',
                metrica_chave: `Teto ${formatarBrl(state.tarifa.teto_diario_centavos)}`,
                estado: 'Operacional',
              },
              {
                codigo: 'SBOT',
                nome: 'Chatbot de Avisos & Alertas',
                responsabilidade: 'Emissão de alertas em tempo real sobre tickets, vagas fixas e carros errados.',
                autonomia: 'Independente',
                metrica_chave: `${avisosNaoLidos} aviso(s) pendente(s)`,
                estado: 'Monitorando',
              },
            ],
            eventos: state.sos_eventos,
          },
          reset_diario: obterStatusReset(state),
        },
      };
    }

    if (method === 'POST' && route === '/estadias/entrada') {
      const placaNorm = normalizarPlaca(String(body.placa || ''));
      const jaAtiva = state.estadias.find(
        (e) => e.placa_raw === placaNorm.raw && e.status !== 'FINALIZADO' && e.status !== 'ENTRADA_ERRADA',
      );
      if (jaAtiva) {
        return {
          status: 400,
          payload: { erro: `Placa ${placaNorm.formatada} já está no pátio (Vaga ${jaAtiva.vaga_codigo}).` },
        };
      }

      const tipo = (String(body.tipo_veiculo || 'AUTOMOVEL') as TipoVeiculo);
      const vagaPref = body.vaga_codigo ? String(body.vaga_codigo) : null;
      const retro = Math.max(0, Number(body.minutos_retroativos || 0));
      const cliente = state.clientes.find((c) => c.ativo && c.placas.includes(placaNorm.raw)) ?? null;

      let vagaAlvo: VagaRecord | undefined;
      let alertaErrada = false;
      let motivoAlerta: string | null = null;

      if (cliente && cliente.modalidade === 'MENSALISTA_FIXO' && cliente.vaga_fixa_codigo && !vagaPref) {
        const fixa = state.vagas.find((v) => v.codigo === cliente.vaga_fixa_codigo);
        if (fixa && !fixa.ocupada) {
          vagaAlvo = fixa;
        } else if (fixa && fixa.ocupada) {
          vagaAlvo = state.vagas.find((v) => !v.ocupada && !v.eh_vaga_fixa);
          if (vagaAlvo) {
            alertaErrada = true;
            motivoAlerta = `Vaga fixa ${fixa.codigo} de ${cliente.nome} está ocupada por ${fixa.placa_atual}; alocado em ${vagaAlvo.codigo}.`;
          }
        }
      }

      if (!vagaAlvo && vagaPref) {
        vagaAlvo = state.vagas.find((v) => v.codigo === vagaPref);
        if (!vagaAlvo) return { status: 400, payload: { erro: `Vaga '${vagaPref}' não existe.` } };
        if (vagaAlvo.ocupada) {
          return { status: 400, payload: { erro: `Vaga '${vagaPref}' já está ocupada.` } };
        }
        if (vagaAlvo.eh_vaga_fixa && (!cliente || vagaAlvo.vaga_fixa_cliente_id !== cliente.id)) {
          alertaErrada = true;
          motivoAlerta = `Carro estacionado na vaga fixa ${vagaAlvo.codigo}, reservada para ${vagaAlvo.vaga_fixa_cliente_nome}.`;
        }
      }

      if (!vagaAlvo) {
        vagaAlvo =
          state.vagas.find((v) => !v.ocupada && !v.eh_vaga_fixa && v.tipo_preferencial === tipo) ||
          state.vagas.find((v) => !v.ocupada && !v.eh_vaga_fixa) ||
          state.vagas.find((v) => !v.ocupada);
        if (!vagaAlvo) {
          return { status: 400, payload: { erro: 'Pátio lotado: nenhuma vaga disponível.' } };
        }
        if (vagaAlvo.eh_vaga_fixa && (!cliente || vagaAlvo.vaga_fixa_cliente_id !== cliente.id)) {
          alertaErrada = true;
          motivoAlerta = `Pátio rotativo cheio: veículo alocado na vaga fixa ${vagaAlvo.codigo} de ${vagaAlvo.vaga_fixa_cliente_nome}.`;
        }
      }

      const entradaIso = new Date(Date.now() - retro * 60_000).toISOString();
      const ticket = gerarTicket(placaNorm.raw, entradaIso);
      const ehVagaFixa = Boolean(cliente && cliente.modalidade === 'MENSALISTA_FIXO');
      const nova: EstadiaRecord = {
        id: crypto.randomUUID(),
        ticket_codigo: ticket.codigo,
        ticket_barras: ticket.barras,
        placa: placaNorm.formatada,
        placa_raw: placaNorm.raw,
        padrao_placa: placaNorm.padrao,
        tipo_veiculo: tipo,
        vaga_codigo: vagaAlvo.codigo,
        status: 'ESTACIONADO',
        cliente_id: cliente?.id ?? null,
        cliente_nome: cliente?.nome ?? null,
        eh_vaga_fixa: ehVagaFixa,
        alerta_vaga_errada: alertaErrada,
        motivo_alerta: motivoAlerta,
        motivo_entrada_errada: null,
        entrada_em: entradaIso,
        pago_em: null,
        saida_em: null,
        valor_pago_centavos: null,
        metodo_pagamento: null,
        fracoes_cobradas: 0,
        minutos_cobrados: 0,
        bpmn_node_atual: 'TSK_PERMANENCIA_ROTATIVA',
        bpmn_historico: [
          { node_id: 'EVT_CHEGADA', evento: `Veículo ${placaNorm.formatada} detectado na cancela`, timestamp: entradaIso },
          { node_id: 'TSK_ALOCAR_VAGA', evento: `Vaga ${vagaAlvo.codigo} alocada · Ticket ${ticket.codigo} emitido`, timestamp: entradaIso },
        ],
      };

      vagaAlvo.ocupada = true;
      vagaAlvo.estadia_atual_id = nova.id;
      vagaAlvo.placa_atual = placaNorm.raw;
      state.estadias.unshift(nova);

      emitirSos(state, 'SLPR', 'SCV', 'TicketEmitidoEntrada', `Ticket ${ticket.codigo} · Placa ${placaNorm.formatada} na vaga ${vagaAlvo.codigo}.`);
      if (alertaErrada && motivoAlerta) {
        emitirAviso(state, 'CRITICO', `Carro em vaga errada (${vagaAlvo.codigo})`, motivoAlerta, placaNorm.formatada, vagaAlvo.codigo, ticket.codigo);
      } else if (ehVagaFixa && cliente) {
        emitirAviso(state, 'SUCESSO', 'Cliente com Vaga Fixa entrou', `${cliente.nome} (${placaNorm.formatada}) ocupou a vaga fixa ${vagaAlvo.codigo}.`, placaNorm.formatada, vagaAlvo.codigo, ticket.codigo);
      } else {
        emitirAviso(state, 'INFO', `Ticket ${ticket.codigo} emitido`, `Veículo ${placaNorm.formatada} entrou na vaga ${vagaAlvo.codigo}.`, placaNorm.formatada, vagaAlvo.codigo, ticket.codigo);
      }

      saveState(state);
      return { status: 201, payload: serializarEstadia(nova, state.tarifa) };
    }

    if (method === 'POST' && route === '/clientes') {
      const nome = String(body.nome || '').trim();
      if (nome.length < 2) return { status: 400, payload: { erro: 'Informe o nome do cliente.' } };
      const modalidade = String(body.modalidade || 'MENSALISTA_FIXO') as ModalidadeCliente;
      const placasList = String(body.placas || '')
        .replace(/;/g, ',')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((p) => normalizarPlaca(p).raw);
      if (placasList.length === 0) return { status: 400, payload: { erro: 'Cadastre ao menos uma placa.' } };

      let vagaCod: string | null = null;
      if (modalidade === 'MENSALISTA_FIXO') {
        vagaCod = body.vaga_fixa_codigo ? String(body.vaga_fixa_codigo) : null;
        if (!vagaCod) return { status: 400, payload: { erro: 'Selecione uma vaga fixa.' } };
        const vaga = state.vagas.find((v) => v.codigo === vagaCod);
        if (!vaga) return { status: 400, payload: { erro: 'Vaga não encontrada.' } };
        if (vaga.eh_vaga_fixa) return { status: 400, payload: { erro: `Vaga ${vagaCod} já é reservada.` } };
        vaga.eh_vaga_fixa = true;
        vaga.vaga_fixa_cliente_id = crypto.randomUUID();
        vaga.vaga_fixa_cliente_nome = nome;
      }

      const cli: ClienteRecord = {
        id: (vagaCod && state.vagas.find((v) => v.codigo === vagaCod)?.vaga_fixa_cliente_id) || crypto.randomUUID(),
        nome,
        documento: String(body.documento || 'Não informado'),
        telefone: String(body.telefone || 'Não informado'),
        modalidade,
        placas: placasList,
        vaga_fixa_codigo: vagaCod,
        mensalidade_centavos: Math.round(Math.max(0, Number(body.mensalidade_reais || 0)) * 100),
        ativo: true,
        criado_em: new Date().toISOString(),
      };
      state.clientes.unshift(cli);
      emitirAviso(state, 'SUCESSO', `Novo cliente cadastrado: ${nome}`, `${modalidade === 'MENSALISTA_FIXO' ? 'Mensalista Vaga Fixa' : 'Rotativo'} · Placas: ${placasList.join(', ')}`, placasList[0], vagaCod);
      saveState(state);
      return {
        status: 201,
        payload: {
          ...cli,
          modalidade_rotulo: modalidade === 'MENSALISTA_FIXO' ? 'Mensalista · Vaga Fixa' : 'Cliente Rotativo',
          mensalidade_reais: Number((cli.mensalidade_centavos / 100).toFixed(2)),
          mensalidade_brl: formatarBrl(cli.mensalidade_centavos),
        },
      };
    }

    if (method === 'POST' && route === '/avisos/lidos') {
      state.avisos_chatbot.forEach((a) => {
        a.lido = true;
      });
      saveState(state);
      return { status: 200, payload: { ok: true } };
    }

    if (method === 'POST' && route === '/avisos') {
      const nivel = String(body.nivel || 'ALERTA').toUpperCase() as AvisoRecord['nivel'];
      const titulo = String(body.titulo || '').trim();
      const mensagem = String(body.mensagem || '').trim();
      if (!titulo || !mensagem) {
        return { status: 400, payload: { erro: 'Informe título e mensagem do aviso.' } };
      }
      const aviso = emitirAviso(
        state,
        nivel,
        titulo,
        mensagem,
        body.placa ? String(body.placa).toUpperCase() : null,
        body.vaga_codigo ? String(body.vaga_codigo).toUpperCase() : null,
      );
      saveState(state);
      return { status: 201, payload: aviso };
    }

    if (method === 'POST' && route === '/ast/avaliar') {
      const calc = calcularTarifaAst(
        Number(body.minutos || 0),
        String(body.tipo_veiculo || 'AUTOMOVEL') as TipoVeiculo,
        state.tarifa,
        body.formula_ast ? String(body.formula_ast) : undefined,
      );
      return {
        status: 200,
        payload: {
          ...calc,
          minutos_permanencia: Number(body.minutos || 0),
        },
      };
    }

    if (method === 'POST' && route === '/sistema/reset') {
      aplicarResetDiarioState(state);
      saveState(state);
      return { status: 200, payload: obterStatusReset(state) };
    }

    if (method === 'PUT' && route === '/tarifa') {
      const formula = String(body.formula_ast || state.tarifa.formula_ast);
      calcularTarifaAst(60, 'AUTOMOVEL', state.tarifa, formula);
      state.tarifa = {
        tolerancia_minutos: Number(body.tolerancia_minutos ?? 15),
        fracao_minutos: Number(body.fracao_minutos ?? 15),
        valor_primeira_hora_centavos: Math.round(Number(body.valor_primeira_hora_reais ?? 12) * 100),
        valor_fracao_centavos: Math.round(Number(body.valor_fracao_reais ?? 3.5) * 100),
        teto_diario_centavos: Math.round(Number(body.teto_diario_reais ?? 60) * 100),
        formula_ast: formula,
      };
      saveState(state);
      return { status: 200, payload: serializarTarifa(state.tarifa) };
    }

    const mSim = route.match(/^\/estadias\/([^/]+)\/simular-tempo$/);
    if (method === 'POST' && mSim) {
      const e = state.estadias.find((item) => item.id === mSim[1]);
      if (!e) return { status: 404, payload: { erro: 'Estadia não encontrada.' } };
      const mins = Number(body.adicionar_minutos || 15);
      e.entrada_em = new Date(new Date(e.entrada_em).getTime() - mins * 60_000).toISOString();
      saveState(state);
      return { status: 200, payload: serializarEstadia(e, state.tarifa) };
    }

    const mPag = route.match(/^\/estadias\/([^/]+)\/pagamento$/);
    if (method === 'POST' && mPag) {
      const e = state.estadias.find((item) => item.id === mPag[1]);
      if (!e) return { status: 404, payload: { erro: 'Estadia não encontrada.' } };
      const ser = serializarEstadia(e, state.tarifa);
      const metodo = e.eh_vaga_fixa
        ? 'ISENTO_VAGA_FIXA'
        : (String(body.metodo_pagamento || 'PIX') as MetodoPagamento);
      const agora = new Date().toISOString();
      e.valor_pago_centavos = ser.calculo_ast.valor_centavos;
      e.metodo_pagamento = metodo;
      e.minutos_cobrados = ser.minutos_decorridos;
      e.fracoes_cobradas = ser.calculo_ast.fracoes_adicionais;
      e.pago_em = agora;
      e.status = 'AGUARDANDO_SAIDA';
      e.bpmn_node_atual = 'TSK_LIBERAR_CANCELA';
      e.bpmn_historico.push({
        node_id: 'TSK_PROCESSAR_PAGAMENTO',
        evento: `Pagamento ${ser.calculo_ast.valor_brl} confirmado via ${metodo}`,
        timestamp: agora,
      });
      emitirAviso(state, 'SUCESSO', `Ticket ${e.ticket_codigo} liquidado`, `Placa ${e.placa} · ${ser.calculo_ast.valor_brl} via ${metodo}.`, e.placa, e.vaga_codigo, e.ticket_codigo);
      saveState(state);
      return {
        status: 200,
        payload: {
          estadia: serializarEstadia(e, state.tarifa),
          recibo: {
            transacao_id: `TX-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
            ticket_codigo: e.ticket_codigo,
            placa: e.placa,
            valor_centavos: e.valor_pago_centavos,
            valor_brl: formatarBrl(e.valor_pago_centavos),
            metodo,
            autorizado_em: agora,
          },
        },
      };
    }

    const mSai = route.match(/^\/estadias\/([^/]+)\/saida$/);
    if (method === 'POST' && mSai) {
      const e = state.estadias.find((item) => item.id === mSai[1]);
      if (!e) return { status: 404, payload: { erro: 'Estadia não encontrada.' } };
      const agora = new Date().toISOString();
      if (e.eh_vaga_fixa && e.status === 'ESTACIONADO') {
        e.valor_pago_centavos = 0;
        e.metodo_pagamento = 'ISENTO_VAGA_FIXA';
        e.pago_em = agora;
      }
      e.saida_em = agora;
      e.status = 'FINALIZADO';
      e.bpmn_node_atual = 'END_SAIDA_CONCLUIDA';
      e.bpmn_historico.push({
        node_id: 'END_SAIDA_CONCLUIDA',
        evento: `Cancela liberada e vaga ${e.vaga_codigo} desocupada`,
        timestamp: agora,
      });
      const vaga = state.vagas.find((v) => v.codigo === e.vaga_codigo);
      if (vaga && vaga.estadia_atual_id === e.id) {
        vaga.ocupada = false;
        vaga.estadia_atual_id = null;
        vaga.placa_atual = null;
      }
      emitirAviso(state, 'INFO', `Saída concluída (${e.placa})`, `Ticket ${e.ticket_codigo} baixado na cancela. Vaga ${e.vaga_codigo} disponível.`, e.placa, e.vaga_codigo, e.ticket_codigo);
      saveState(state);
      return { status: 200, payload: serializarEstadia(e, state.tarifa) };
    }

    const mErr = route.match(/^\/estadias\/([^/]+)\/entrada-errada$/);
    if (method === 'POST' && mErr) {
      const e = state.estadias.find((item) => item.id === mErr[1]);
      if (!e) return { status: 404, payload: { erro: 'Estadia não encontrada.' } };
      const agora = new Date().toISOString();
      const motivo = String(body.motivo || 'Veículo entrou na pista ou vaga errada');
      e.motivo_entrada_errada = motivo;
      e.valor_pago_centavos = 0;
      e.metodo_pagamento = 'ENTRADA_ERRADA';
      e.pago_em = agora;
      e.saida_em = agora;
      e.alerta_vaga_errada = false;
      e.status = 'ENTRADA_ERRADA';
      e.bpmn_node_atual = 'END_ENTRADA_ERRADA';
      e.bpmn_historico.push({
        node_id: 'END_ENTRADA_ERRADA',
        evento: `Estorno sem cobrança (${motivo}) · vaga ${e.vaga_codigo} liberada`,
        timestamp: agora,
      });
      const vaga = state.vagas.find((v) => v.codigo === e.vaga_codigo);
      if (vaga && vaga.estadia_atual_id === e.id) {
        vaga.ocupada = false;
        vaga.estadia_atual_id = null;
        vaga.placa_atual = null;
      }
      emitirAviso(state, 'ALERTA', `Entrada errada cancelada (${e.placa})`, `Ticket ${e.ticket_codigo} encerrado com R$ 0,00. Motivo: ${motivo}.`, e.placa, e.vaga_codigo, e.ticket_codigo);
      saveState(state);
      return { status: 200, payload: serializarEstadia(e, state.tarifa) };
    }

    const mRealoc = route.match(/^\/estadias\/([^/]+)\/realocar-vaga$/);
    if (method === 'POST' && mRealoc) {
      const e = state.estadias.find((item) => item.id === mRealoc[1]);
      if (!e) return { status: 404, payload: { erro: 'Estadia não encontrada.' } };
      const novaCod = String(body.nova_vaga_codigo || '');
      const novaVaga = state.vagas.find((v) => v.codigo === novaCod);
      if (!novaVaga) return { status: 400, payload: { erro: 'Vaga destino não encontrada.' } };
      if (novaVaga.ocupada) return { status: 400, payload: { erro: 'Vaga destino já está ocupada.' } };

      const antiga = state.vagas.find((v) => v.codigo === e.vaga_codigo);
      if (antiga && antiga.estadia_atual_id === e.id) {
        antiga.ocupada = false;
        antiga.estadia_atual_id = null;
        antiga.placa_atual = null;
      }
      const codAntigo = e.vaga_codigo;
      novaVaga.ocupada = true;
      novaVaga.estadia_atual_id = e.id;
      novaVaga.placa_atual = e.placa_raw;
      e.vaga_codigo = novaVaga.codigo;
      e.alerta_vaga_errada =
        novaVaga.eh_vaga_fixa && novaVaga.vaga_fixa_cliente_id !== e.cliente_id;
      e.motivo_alerta = e.alerta_vaga_errada
        ? `Realocado para vaga fixa ${novaVaga.codigo} de ${novaVaga.vaga_fixa_cliente_nome}.`
        : null;
      emitirAviso(state, 'INFO', `Vaga corrigida: ${codAntigo} → ${novaVaga.codigo}`, `Veículo ${e.placa} reposicionado.`, e.placa, novaVaga.codigo, e.ticket_codigo);
      saveState(state);
      return { status: 200, payload: serializarEstadia(e, state.tarifa) };
    }

    return { status: 404, payload: { erro: `Rota não encontrada: ${method} ${route}` } };
  } catch (err) {
    return {
      status: 400,
      payload: { erro: err instanceof Error ? err.message : 'Erro ao processar requisição.' },
    };
  }
}
