"""Definição e Motor Executável BPMN 2.0 do Estacionamento Rotativo."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any


BPMN_DEFINICAO: dict[str, Any] = {
    "process_id": "PROC_ESTACIONAMENTO_ROTATIVO_V2",
    "nome": "Processo BPMN: Cadastro de Placa, Ticket, Vaga Fixa, Erro & Saída",
    "lanes": [
        {"id": "LANE_PORTARIA", "nome": "Portaria & Cancelas (SCV / SLPR)"},
        {"id": "LANE_PATIO", "nome": "Permanência, Vaga Fixa & AST (SFH)"},
        {"id": "LANE_CAIXA", "nome": "Pagamento Rotativo, Ticket & Saída (SPR)"},
    ],
    "nodes": [
        {
            "id": "EVT_CHEGADA",
            "tipo": "start_event",
            "lane": "LANE_PORTARIA",
            "nome": "Chegada do Veículo",
            "x": 60,
            "y": 90,
        },
        {
            "id": "TSK_VALIDAR_PLACA",
            "tipo": "task",
            "lane": "LANE_PORTARIA",
            "nome": "Validar Placa & Cliente",
            "sistema_sos": "SLPR",
            "x": 180,
            "y": 62,
        },
        {
            "id": "GW_VAGA_DISPONIVEL",
            "tipo": "gateway_xor",
            "lane": "LANE_PORTARIA",
            "nome": "Vaga Livre?",
            "x": 370,
            "y": 72,
        },
        {
            "id": "END_RECUSA",
            "tipo": "end_event_error",
            "lane": "LANE_PORTARIA",
            "nome": "Entrada Recusada",
            "x": 375,
            "y": 170,
        },
        {
            "id": "TSK_ALOCAR_VAGA",
            "tipo": "task",
            "lane": "LANE_PORTARIA",
            "nome": "Alocar Vaga & Emitir Ticket",
            "sistema_sos": "SCV",
            "x": 495,
            "y": 62,
        },
        {
            "id": "TSK_PERMANENCIA_ROTATIVA",
            "tipo": "task",
            "lane": "LANE_PATIO",
            "nome": "Permanência no Pátio",
            "sistema_sos": "SFH",
            "x": 495,
            "y": 250,
        },
        {
            "id": "GW_ENTRADA_ERRADA",
            "tipo": "gateway_xor",
            "lane": "LANE_PATIO",
            "nome": "Entrou Errado?",
            "x": 690,
            "y": 260,
        },
        {
            "id": "END_ENTRADA_ERRADA",
            "tipo": "end_event_error",
            "lane": "LANE_PATIO",
            "nome": "Estorno Entrada Errada",
            "x": 695,
            "y": 165,
        },
        {
            "id": "TSK_CALCULAR_FRACAO",
            "tipo": "task",
            "lane": "LANE_PATIO",
            "nome": "Calcular Frações via AST",
            "sistema_sos": "SFH",
            "x": 815,
            "y": 250,
        },
        {
            "id": "GW_TOLERANCIA",
            "tipo": "gateway_xor",
            "lane": "LANE_CAIXA",
            "nome": "Isento / Fixa?",
            "x": 865,
            "y": 420,
        },
        {
            "id": "TSK_PROCESSAR_PAGAMENTO",
            "tipo": "task",
            "lane": "LANE_CAIXA",
            "nome": "Liquidar Ticket Rotativo",
            "sistema_sos": "SPR",
            "x": 965,
            "y": 410,
        },
        {
            "id": "TSK_LIBERAR_CANCELA",
            "tipo": "task",
            "lane": "LANE_CAIXA",
            "nome": "Validar Ticket & Liberar",
            "sistema_sos": "SCV",
            "x": 1140,
            "y": 410,
        },
        {
            "id": "END_SAIDA_CONCLUIDA",
            "tipo": "end_event",
            "lane": "LANE_CAIXA",
            "nome": "Saída Concluída",
            "x": 1245,
            "y": 330,
        },
    ],
    "flows": [
        {"id": "FL_01", "de": "EVT_CHEGADA", "para": "TSK_VALIDAR_PLACA", "rotulo": ""},
        {"id": "FL_02", "de": "TSK_VALIDAR_PLACA", "para": "GW_VAGA_DISPONIVEL", "rotulo": ""},
        {"id": "FL_03", "de": "GW_VAGA_DISPONIVEL", "para": "END_RECUSA", "rotulo": "Não"},
        {"id": "FL_04", "de": "GW_VAGA_DISPONIVEL", "para": "TSK_ALOCAR_VAGA", "rotulo": "Sim"},
        {"id": "FL_05", "de": "TSK_ALOCAR_VAGA", "para": "TSK_PERMANENCIA_ROTATIVA", "rotulo": ""},
        {"id": "FL_06", "de": "TSK_PERMANENCIA_ROTATIVA", "para": "GW_ENTRADA_ERRADA", "rotulo": ""},
        {"id": "FL_06B", "de": "GW_ENTRADA_ERRADA", "para": "END_ENTRADA_ERRADA", "rotulo": "Erro"},
        {"id": "FL_06C", "de": "GW_ENTRADA_ERRADA", "para": "TSK_CALCULAR_FRACAO", "rotulo": "Normal"},
        {"id": "FL_07", "de": "TSK_CALCULAR_FRACAO", "para": "GW_TOLERANCIA", "rotulo": ""},
        {"id": "FL_08", "de": "GW_TOLERANCIA", "para": "TSK_PROCESSAR_PAGAMENTO", "rotulo": "Tarifar"},
        {"id": "FL_09", "de": "GW_TOLERANCIA", "para": "TSK_LIBERAR_CANCELA", "rotulo": "Isento"},
        {"id": "FL_10", "de": "TSK_PROCESSAR_PAGAMENTO", "para": "TSK_LIBERAR_CANCELA", "rotulo": "Pago"},
        {"id": "FL_11", "de": "TSK_LIBERAR_CANCELA", "para": "END_SAIDA_CONCLUIDA", "rotulo": ""},
    ],
}


class BpmnWorkflowEngine:
    """Registra e avança tokens BPMN 2.0 nas instâncias de estadia."""

    @staticmethod
    def criar_trilha_entrada(
        placa: str,
        vaga: str,
        ticket_codigo: str,
        eh_vaga_fixa: bool = False,
    ) -> tuple[str, list[dict[str, str]]]:
        agora = datetime.now(timezone.utc).isoformat()
        modalidade_txt = "Vaga Fixa Mensalista" if eh_vaga_fixa else "Rotativo por Fração"
        trilha = [
            {"node_id": "EVT_CHEGADA", "evento": f"Veículo {placa} detectado na cancela", "timestamp": agora},
            {"node_id": "TSK_VALIDAR_PLACA", "evento": f"Placa {placa} validada ({modalidade_txt})", "timestamp": agora},
            {"node_id": "GW_VAGA_DISPONIVEL", "evento": f"Gateway XOR aprovado: vaga {vaga}", "timestamp": agora},
            {"node_id": "TSK_ALOCAR_VAGA", "evento": f"Vaga {vaga} alocada · Ticket {ticket_codigo} emitido", "timestamp": agora},
            {"node_id": "TSK_PERMANENCIA_ROTATIVA", "evento": f"Permanência iniciada ({modalidade_txt})", "timestamp": agora},
        ]
        return "TSK_PERMANENCIA_ROTATIVA", trilha

    @staticmethod
    def registrar_transicao_pagamento(
        historico: list[dict[str, str]],
        em_tolerancia: bool,
        valor_brl: str,
        metodo: str,
    ) -> tuple[str, list[dict[str, str]]]:
        agora = datetime.now(timezone.utc).isoformat()
        nova_trilha = list(historico)
        nova_trilha.append(
            {"node_id": "GW_ENTRADA_ERRADA", "evento": "Gateway XOR: estadia válida para saída", "timestamp": agora}
        )
        nova_trilha.append(
            {"node_id": "TSK_CALCULAR_FRACAO", "evento": f"Motor AST apurou {valor_brl}", "timestamp": agora}
        )
        if em_tolerancia:
            nova_trilha.append(
                {"node_id": "GW_TOLERANCIA", "evento": "Gateway XOR: isenção aplicada", "timestamp": agora}
            )
        else:
            nova_trilha.append(
                {"node_id": "GW_TOLERANCIA", "evento": "Gateway XOR: pagamento exigido", "timestamp": agora}
            )
            nova_trilha.append(
                {
                    "node_id": "TSK_PROCESSAR_PAGAMENTO",
                    "evento": f"Pagamento {valor_brl} confirmado via {metodo}",
                    "timestamp": agora,
                }
            )
        nova_trilha.append(
            {"node_id": "TSK_LIBERAR_CANCELA", "evento": "Ticket validado · aguardando saída na cancela", "timestamp": agora}
        )
        return "TSK_LIBERAR_CANCELA", nova_trilha

    @staticmethod
    def registrar_transicao_saida(
        historico: list[dict[str, str]],
        vaga: str,
        ticket_codigo: str,
        eh_vaga_fixa: bool = False,
    ) -> tuple[str, list[dict[str, str]]]:
        agora = datetime.now(timezone.utc).isoformat()
        nova_trilha = list(historico)
        if eh_vaga_fixa:
            nova_trilha.append(
                {"node_id": "GW_TOLERANCIA", "evento": "Gateway XOR: Cliente com Vaga Fixa (Isento)", "timestamp": agora}
            )
            nova_trilha.append(
                {"node_id": "TSK_LIBERAR_CANCELA", "evento": f"Ticket {ticket_codigo} validado para vaga fixa", "timestamp": agora}
            )
        nova_trilha.append(
            {"node_id": "END_SAIDA_CONCLUIDA", "evento": f"Cancela liberada e vaga {vaga} desocupada", "timestamp": agora}
        )
        return "END_SAIDA_CONCLUIDA", nova_trilha

    @staticmethod
    def registrar_transicao_entrada_errada(
        historico: list[dict[str, str]],
        vaga: str,
        motivo: str,
    ) -> tuple[str, list[dict[str, str]]]:
        agora = datetime.now(timezone.utc).isoformat()
        nova_trilha = list(historico)
        nova_trilha.append(
            {"node_id": "GW_ENTRADA_ERRADA", "evento": f"Gateway XOR: Entrada errada detectada ({motivo})", "timestamp": agora}
        )
        nova_trilha.append(
            {"node_id": "END_ENTRADA_ERRADA", "evento": f"Estorno sem cobrança · vaga {vaga} liberada", "timestamp": agora}
        )
        return "END_ENTRADA_ERRADA", nova_trilha
