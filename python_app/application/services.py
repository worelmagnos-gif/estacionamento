"""Serviços de Aplicação (DDD) do Sistema de Estacionamento Rotativo."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from python_app.ast_engine.tarifa_ast import TarifaAstEngine
from python_app.bpmn.workflow import BPMN_DEFINICAO, BpmnWorkflowEngine
from python_app.domain.entities import EstadiaRotativa
from python_app.domain.repositories import EstadiaRepository, TarifaRepository, VagaRepository
from python_app.domain.value_objects import (
    Dinheiro,
    MetodoPagamento,
    PoliticaFracaoHora,
    StatusEstadia,
    TipoVeiculo,
)
from python_app.sos.constituent_systems import SoSEventRecord, SoSOrchestrator


class EstacionamentoApplicationService:
    """Orquestra casos de uso DDD integrando BPMN, SoS e motor AST."""

    def __init__(
        self,
        estadia_repo: EstadiaRepository,
        vaga_repo: VagaRepository,
        tarifa_repo: TarifaRepository,
        sos_event_logger: Any,
    ) -> None:
        self.estadia_repo = estadia_repo
        self.vaga_repo = vaga_repo
        self.tarifa_repo = tarifa_repo
        self.sos_event_logger = sos_event_logger
        self.sos = SoSOrchestrator()

    def _emitir_sos(self, origem: str, destino: str, tipo: str, payload: str) -> None:
        evento: SoSEventRecord = self.sos.criar_evento(origem, destino, tipo, payload)
        self.sos_event_logger.registrar_evento_sos(evento)

    def registrar_entrada(
        self,
        placa_raw: str,
        tipo_veiculo_raw: str = "AUTOMOVEL",
        vaga_codigo: str | None = None,
        minutos_retroativos: int = 0,
    ) -> dict[str, Any]:
        # 1. SoS SLPR valida e normaliza a placa (Value Object DDD)
        placa = self.sos.slpr.validar_e_normalizar(placa_raw)
        existente = self.estadia_repo.buscar_ativa_por_placa(placa.codigo)
        if existente:
            raise ValueError(
                f"Placa {placa.formatada} já possui estadia ativa na vaga {existente.vaga_codigo}."
            )

        tipo = TipoVeiculo(tipo_veiculo_raw)

        # 2. SoS SCV seleciona e reserva vaga disponível
        vagas = self.vaga_repo.listar_todas()
        vaga = self.sos.scv.selecionar_vaga_disponivel(vagas, vaga_codigo, tipo)

        entrada_em = datetime.now(timezone.utc) - timedelta(minutes=max(0, minutos_retroativos))
        estadia = EstadiaRotativa.registrar_entrada(
            placa=placa,
            tipo_veiculo=tipo,
            vaga_codigo=vaga.codigo,
            entrada_em=entrada_em,
        )

        # 3. Avança instância BPMN 2.0
        node_atual, trilha = BpmnWorkflowEngine.criar_trilha_entrada(placa.formatada, vaga.codigo)
        estadia.bpmn_node_atual = node_atual
        estadia.bpmn_historico = trilha

        vaga.ocupar(estadia.id, placa.codigo)
        self.vaga_repo.salvar(vaga)
        self.estadia_repo.salvar(estadia)

        self._emitir_sos(
            "SLPR",
            "SCV",
            "PlacaValidadaParaEntrada",
            f"Placa {placa.formatada} ({tipo.rotulo_pt}) validada; vaga {vaga.codigo} alocada.",
        )
        self._emitir_sos(
            "SCV",
            "SFH",
            "ContagemFracaoIniciada",
            f"Cancela aberta para {placa.formatada} na vaga {vaga.codigo}.",
        )

        return self._serializar_estadia(estadia, self.tarifa_repo.obter_politica_atual())

    def simular_tempo(self, estadia_id: str, adicionar_minutos: int) -> dict[str, Any]:
        estadia = self.estadia_repo.buscar_por_id(estadia_id)
        if not estadia:
            raise ValueError("Estadia não encontrada.")
        if estadia.status != StatusEstadia.ESTACIONADO:
            raise ValueError("Só é possível avançar o tempo de veículos em permanência no pátio.")

        estadia.entrada_em = estadia.entrada_em - timedelta(minutes=adicionar_minutos)
        self.estadia_repo.salvar(estadia)

        politica = self.tarifa_repo.obter_politica_atual()
        calculo = self.sos.sfh.calcular_estadia(
            estadia.minutos_decorridos(), estadia.tipo_veiculo, politica
        )
        self._emitir_sos(
            "SFH",
            "SPR",
            "FracaoAtualizadaAST",
            f"Placa {estadia.placa.formatada}: {calculo.minutos_permanencia} min · {calculo.valor_final.formatado_brl}.",
        )
        return self._serializar_estadia(estadia, politica)

    def cotar_estadia(self, estadia_id: str) -> dict[str, Any]:
        estadia = self.estadia_repo.buscar_por_id(estadia_id)
        if not estadia:
            raise ValueError("Estadia não encontrada.")
        politica = self.tarifa_repo.obter_politica_atual()
        return self._serializar_estadia(estadia, politica)

    def efetuar_pagamento(self, estadia_id: str, metodo_raw: str) -> dict[str, Any]:
        estadia = self.estadia_repo.buscar_por_id(estadia_id)
        if not estadia:
            raise ValueError("Estadia não encontrada.")

        metodo = MetodoPagamento(metodo_raw)
        politica = self.tarifa_repo.obter_politica_atual()
        minutos = estadia.minutos_decorridos()
        calculo = self.sos.sfh.calcular_estadia(minutos, estadia.tipo_veiculo, politica)

        # SoS SPR liquida o pagamento rotativo
        recibo = self.sos.spr.liquidar(estadia.placa.formatada, calculo.valor_final, metodo)

        estadia.confirmar_pagamento(
            valor=calculo.valor_final,
            metodo=metodo,
            minutos_cobrados=minutos,
            fracoes_cobradas=calculo.fracoes_adicionais,
        )

        node_atual, nova_trilha = BpmnWorkflowEngine.registrar_transicao_pagamento(
            estadia.bpmn_historico,
            calculo.em_tolerancia,
            calculo.valor_final.formatado_brl,
            metodo.value,
        )
        estadia.bpmn_node_atual = node_atual
        estadia.bpmn_historico = nova_trilha
        self.estadia_repo.salvar(estadia)

        self._emitir_sos(
            "SFH",
            "SPR",
            "CobrancaFracionadaCalculada",
            f"{estadia.placa.formatada}: {calculo.blocos_cobrados_label} = {calculo.valor_final.formatado_brl}.",
        )
        self._emitir_sos(
            "SPR",
            "SCV",
            "PagamentoAutorizado",
            f"Recibo {recibo['transacao_id']} ({metodo.value}) liberando cancela da vaga {estadia.vaga_codigo}.",
        )

        return {
            "estadia": self._serializar_estadia(estadia, politica),
            "recibo": recibo,
        }

    def liberar_saida(self, estadia_id: str) -> dict[str, Any]:
        estadia = self.estadia_repo.buscar_por_id(estadia_id)
        if not estadia:
            raise ValueError("Estadia não encontrada.")

        estadia.liberar_saida()
        node_atual, nova_trilha = BpmnWorkflowEngine.registrar_transicao_saida(
            estadia.bpmn_historico,
            estadia.vaga_codigo,
        )
        estadia.bpmn_node_atual = node_atual
        estadia.bpmn_historico = nova_trilha

        vaga = self.vaga_repo.buscar_por_codigo(estadia.vaga_codigo)
        if vaga:
            vaga.liberar()
            self.vaga_repo.salvar(vaga)

        self.estadia_repo.salvar(estadia)

        self._emitir_sos(
            "SCV",
            "SLPR",
            "SaidaLiberada",
            f"Veículo {estadia.placa.formatada} deixou a vaga {estadia.vaga_codigo}.",
        )
        return self._serializar_estadia(estadia, self.tarifa_repo.obter_politica_atual())

    def atualizar_politica_tarifa(
        self,
        tolerancia_minutos: int,
        fracao_minutos: int,
        valor_primeira_hora_reais: float,
        valor_fracao_reais: float,
        teto_diario_reais: float,
        formula_ast: str,
    ) -> dict[str, Any]:
        # Valida expressão AST antes de persistir
        TarifaAstEngine.validar_formula(formula_ast)

        nova = PoliticaFracaoHora(
            tolerancia_minutos=int(tolerancia_minutos),
            fracao_minutos=int(fracao_minutos),
            valor_primeira_hora=Dinheiro.de_reais(float(valor_primeira_hora_reais)),
            valor_fracao=Dinheiro.de_reais(float(valor_fracao_reais)),
            teto_diario=Dinheiro.de_reais(float(teto_diario_reais)),
            formula_ast=formula_ast.strip(),
        )
        self.tarifa_repo.salvar_politica(nova)
        self._emitir_sos(
            "SFH",
            "SPR",
            "PoliticaASTAtualizada",
            f"Fração {nova.fracao_minutos}m · 1ªh {nova.valor_primeira_hora.formatado_brl} · Fração {nova.valor_fracao.formatado_brl}.",
        )
        return self._serializar_politica(nova)

    def avaliar_ast_simulacao(
        self,
        minutos: int,
        tipo_veiculo_raw: str,
        formula_customizada: str | None = None,
    ) -> dict[str, Any]:
        politica = self.tarifa_repo.obter_politica_atual()
        tipo = TipoVeiculo(tipo_veiculo_raw)
        res = TarifaAstEngine.calcular(minutos, tipo, politica, formula_customizada)
        return {
            "valor_reais": res.valor_final.reais,
            "valor_brl": res.valor_final.formatado_brl,
            "minutos_permanencia": res.minutos_permanencia,
            "em_tolerancia": res.em_tolerancia,
            "fracoes_adicionais": res.fracoes_adicionais,
            "blocos_cobrados_label": res.blocos_cobrados_label,
            "teto_aplicado": res.teto_aplicado,
            "formula_utilizada": res.formula_utilizada,
            "ast_nos_total": res.ast_nos_total,
            "ast_dump": res.ast_dump,
            "arvore_ast": res.arvore_ast,
        }

    def obter_dashboard(self) -> dict[str, Any]:
        politica = self.tarifa_repo.obter_politica_atual()
        vagas = self.vaga_repo.listar_todas()
        ativas = self.estadia_repo.listar_ativas()
        finalizadas = self.estadia_repo.listar_finalizadas(limite=30)
        eventos_sos = self.sos_event_logger.listar_eventos_sos(limite=30)

        ativas_serializadas = [self._serializar_estadia(e, politica) for e in ativas]
        finalizadas_serializadas = [self._serializar_estadia(e, politica) for e in finalizadas]

        vagas_livres = sum(1 for v in vagas if not v.ocupada)
        receita_realizada_centavos = sum(
            e.valor_pago.centavos for e in finalizadas if e.valor_pago is not None
        ) + sum(
            e.valor_pago.centavos
            for e in ativas
            if e.status == StatusEstadia.AGUARDANDO_SAIDA and e.valor_pago is not None
        )
        receita_estimada_patio_centavos = sum(
            item["calculo_ast"]["valor_centavos"]
            for item in ativas_serializadas
            if item["status"] == StatusEstadia.ESTACIONADO.value
        )

        contagem_bpmn: dict[str, int] = {}
        for item in ativas_serializadas:
            node = item["bpmn_node_atual"]
            contagem_bpmn[node] = contagem_bpmn.get(node, 0) + 1
        if finalizadas_serializadas:
            contagem_bpmn["END_SAIDA_CONCLUIDA"] = len(finalizadas_serializadas)

        return {
            "metricas": {
                "vagas_totais": len(vagas),
                "vagas_livres": vagas_livres,
                "vagas_ocupadas": len(vagas) - vagas_livres,
                "veiculos_ativos": len(ativas_serializadas),
                "receita_realizada_brl": Dinheiro(receita_realizada_centavos).formatado_brl,
                "receita_estimada_patio_brl": Dinheiro(receita_estimada_patio_centavos).formatado_brl,
                "total_finalizadas": len(finalizadas_serializadas),
            },
            "tarifa": self._serializar_politica(politica),
            "vagas": [
                {
                    "codigo": v.codigo,
                    "setor": v.setor,
                    "tipo_preferencial": v.tipo_preferencial,
                    "ocupada": v.ocupada,
                    "estadia_atual_id": v.estadia_atual_id,
                    "placa_atual": v.placa_atual,
                }
                for v in vagas
            ],
            "estadias_ativas": ativas_serializadas,
            "historico_finalizadas": finalizadas_serializadas,
            "bpmn": {
                "definicao": BPMN_DEFINICAO,
                "tokens_por_no": contagem_bpmn,
            },
            "sos": {
                "sistemas": self.sos.descrever_sistemas(
                    vagas_livres, len(vagas), len(ativas_serializadas), politica
                ),
                "eventos": eventos_sos,
            },
        }

    def _serializar_politica(self, p: PoliticaFracaoHora) -> dict[str, Any]:
        return {
            "tolerancia_minutos": p.tolerancia_minutos,
            "fracao_minutos": p.fracao_minutos,
            "valor_primeira_hora_reais": p.valor_primeira_hora.reais,
            "valor_primeira_hora_brl": p.valor_primeira_hora.formatado_brl,
            "valor_fracao_reais": p.valor_fracao.reais,
            "valor_fracao_brl": p.valor_fracao.formatado_brl,
            "teto_diario_reais": p.teto_diario.reais,
            "teto_diario_brl": p.teto_diario.formatado_brl,
            "formula_ast": p.formula_ast,
        }

    def _serializar_estadia(self, e: EstadiaRotativa, politica: PoliticaFracaoHora) -> dict[str, Any]:
        minutos = e.minutos_decorridos()
        segundos = e.segundos_decorridos()
        calculo = self.sos.sfh.calcular_estadia(minutos, e.tipo_veiculo, politica)
        valor_efetivo = e.valor_pago if e.valor_pago is not None else calculo.valor_final

        return {
            "id": e.id,
            "placa": e.placa.formatada,
            "placa_raw": e.placa.codigo,
            "padrao_placa": e.placa.padrao,
            "tipo_veiculo": e.tipo_veiculo.value,
            "tipo_veiculo_rotulo": e.tipo_veiculo.rotulo_pt,
            "multiplicador": e.tipo_veiculo.multiplicador_tarifa,
            "vaga_codigo": e.vaga_codigo,
            "status": e.status.value,
            "entrada_em": e.entrada_em.isoformat(),
            "pago_em": e.pago_em.isoformat() if e.pago_em else None,
            "saida_em": e.saida_em.isoformat() if e.saida_em else None,
            "minutos_decorridos": minutos,
            "segundos_decorridos": segundos,
            "metodo_pagamento": e.metodo_pagamento.value if e.metodo_pagamento else None,
            "bpmn_node_atual": e.bpmn_node_atual,
            "bpmn_historico": e.bpmn_historico,
            "calculo_ast": {
                "valor_centavos": valor_efetivo.centavos,
                "valor_reais": valor_efetivo.reais,
                "valor_brl": valor_efetivo.formatado_brl,
                "em_tolerancia": calculo.em_tolerancia,
                "fracoes_adicionais": e.fracoes_cobradas if e.valor_pago is not None else calculo.fracoes_adicionais,
                "blocos_cobrados_label": calculo.blocos_cobrados_label,
                "teto_aplicado": calculo.teto_aplicado,
                "ast_nos_total": calculo.ast_nos_total,
            },
        }
