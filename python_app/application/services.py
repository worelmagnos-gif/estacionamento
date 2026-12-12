"""Serviços de Aplicação (DDD) do Sistema de Estacionamento Rotativo."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from python_app.ast_engine.tarifa_ast import TarifaAstEngine
from python_app.bpmn.workflow import BPMN_DEFINICAO, BpmnWorkflowEngine
from python_app.domain.entities import ClienteEstacionamento, EstadiaRotativa
from python_app.domain.repositories import (
    ClienteRepository,
    EstadiaRepository,
    TarifaRepository,
    VagaRepository,
)
from python_app.domain.value_objects import (
    Dinheiro,
    MetodoPagamento,
    ModalidadeCliente,
    PlacaMercosul,
    PoliticaFracaoHora,
    StatusEstadia,
    TipoVeiculo,
)
from python_app.sos.constituent_systems import SoSEventRecord, SoSOrchestrator


class EstacionamentoApplicationService:
    """Orquestra casos de uso DDD integrando BPMN, SoS, Clientes Vaga Fixa, Tickets e AST."""

    def __init__(
        self,
        estadia_repo: EstadiaRepository,
        vaga_repo: VagaRepository,
        cliente_repo: ClienteRepository,
        tarifa_repo: TarifaRepository,
        sos_event_logger: Any,
    ) -> None:
        self.estadia_repo = estadia_repo
        self.vaga_repo = vaga_repo
        self.cliente_repo = cliente_repo
        self.tarifa_repo = tarifa_repo
        self.sos_event_logger = sos_event_logger
        self.sos = SoSOrchestrator()

    def _emitir_sos(self, origem: str, destino: str, tipo: str, payload: str) -> None:
        evento: SoSEventRecord = self.sos.criar_evento(origem, destino, tipo, payload)
        self.sos_event_logger.registrar_evento_sos(evento)

    def _emitir_aviso(
        self,
        nivel: str,
        titulo: str,
        mensagem: str,
        placa: str | None = None,
        vaga_codigo: str | None = None,
        ticket_codigo: str | None = None,
    ) -> None:
        aviso = self.sos.sbot.criar_aviso(
            nivel=nivel,
            titulo=titulo,
            mensagem=mensagem,
            placa=placa,
            vaga_codigo=vaga_codigo,
            ticket_codigo=ticket_codigo,
        )
        self.sos_event_logger.registrar_aviso(aviso)

    def verificar_reset_diario(self) -> bool:
        fn = getattr(self.sos_event_logger, "verificar_e_aplicar_reset_diario", None)
        return bool(fn()) if callable(fn) else False

    def resetar_sistema_diario(self) -> dict[str, Any]:
        fn = getattr(self.sos_event_logger, "executar_reset_diario", None)
        if callable(fn):
            return fn()
        return {
            "horario_reset": "23:59",
            "fuso_horario": "America/Sao_Paulo",
            "ultimo_reset_em": datetime.now(timezone.utc).isoformat(),
            "proximo_reset_em": datetime.now(timezone.utc).isoformat(),
        }

    def obter_status_reset_diario(self) -> dict[str, Any]:
        fn = getattr(self.sos_event_logger, "obter_status_reset_diario", None)
        if callable(fn):
            return fn()
        return {
            "horario_reset": "23:59",
            "fuso_horario": "America/Sao_Paulo",
            "ultimo_reset_em": datetime.now(timezone.utc).isoformat(),
            "proximo_reset_em": datetime.now(timezone.utc).isoformat(),
        }

    def registrar_entrada(
        self,
        placa_raw: str,
        tipo_veiculo_raw: str = "AUTOMOVEL",
        vaga_codigo: str | None = None,
        minutos_retroativos: int = 0,
    ) -> dict[str, Any]:
        self.verificar_reset_diario()
        placa = self.sos.slpr.validar_e_normalizar(placa_raw)
        existente = self.estadia_repo.buscar_ativa_por_placa(placa.codigo)
        if existente:
            raise ValueError(
                f"Placa {placa.formatada} já possui estadia ativa na vaga {existente.vaga_codigo} (Ticket {existente.ticket.codigo})."
            )

        tipo = TipoVeiculo(tipo_veiculo_raw)
        cliente = self.cliente_repo.buscar_por_placa(placa.codigo)
        vagas = self.vaga_repo.listar_todas()

        vaga, alerta_vaga_errada, motivo_alerta = self.sos.scv.selecionar_vaga_entrada(
            vagas, vaga_codigo, tipo, cliente
        )

        eh_vaga_fixa = bool(
            cliente
            and cliente.modalidade == ModalidadeCliente.MENSALISTA_FIXO
        )

        entrada_em = datetime.now(timezone.utc) - timedelta(minutes=max(0, minutos_retroativos))
        estadia = EstadiaRotativa.registrar_entrada(
            placa=placa,
            tipo_veiculo=tipo,
            vaga_codigo=vaga.codigo,
            entrada_em=entrada_em,
            cliente_id=cliente.id if cliente else None,
            cliente_nome=cliente.nome if cliente else None,
            eh_vaga_fixa=eh_vaga_fixa,
            alerta_vaga_errada=alerta_vaga_errada,
            motivo_alerta=motivo_alerta,
        )

        node_atual, trilha = BpmnWorkflowEngine.criar_trilha_entrada(
            placa.formatada,
            vaga.codigo,
            estadia.ticket.codigo,
            eh_vaga_fixa=eh_vaga_fixa,
        )
        estadia.bpmn_node_atual = node_atual
        estadia.bpmn_historico = trilha

        vaga.ocupar(estadia.id, placa.codigo)
        self.vaga_repo.salvar(vaga)
        self.estadia_repo.salvar(estadia)

        self._emitir_sos(
            "SLPR",
            "SCV",
            "TicketEmitidoEntrada",
            f"Ticket {estadia.ticket.codigo} · Placa {placa.formatada} ({'Vaga Fixa' if eh_vaga_fixa else tipo.rotulo_pt}) na vaga {vaga.codigo}.",
        )

        if alerta_vaga_errada and motivo_alerta:
            self._emitir_sos("SCV", "SBOT", "AlertaCarroVagaErrada", motivo_alerta)
            self._emitir_aviso(
                nivel="CRITICO",
                titulo=f"Carro em vaga errada ({vaga.codigo})",
                mensagem=motivo_alerta,
                placa=placa.formatada,
                vaga_codigo=vaga.codigo,
                ticket_codigo=estadia.ticket.codigo,
            )
        elif eh_vaga_fixa and cliente:
            self._emitir_aviso(
                nivel="SUCESSO",
                titulo="Cliente com Vaga Fixa entrou",
                mensagem=f"{cliente.nome} ({placa.formatada}) ocupou a vaga fixa {vaga.codigo}. Ticket {estadia.ticket.codigo}.",
                placa=placa.formatada,
                vaga_codigo=vaga.codigo,
                ticket_codigo=estadia.ticket.codigo,
            )
        else:
            self._emitir_aviso(
                nivel="INFO",
                titulo=f"Ticket {estadia.ticket.codigo} emitido",
                mensagem=f"Veículo {placa.formatada} entrou na vaga {vaga.codigo} ({tipo.rotulo_pt}).",
                placa=placa.formatada,
                vaga_codigo=vaga.codigo,
                ticket_codigo=estadia.ticket.codigo,
            )

        return self._serializar_estadia(estadia, self.tarifa_repo.obter_politica_atual())

    def buscar_por_ticket_ou_placa(self, codigo: str) -> dict[str, Any]:
        termo = codigo.strip().upper()
        if not termo:
            raise ValueError("Informe o número do ticket ou a placa do veículo.")

        estadia = self.estadia_repo.buscar_ativa_por_ticket(termo)
        if not estadia:
            limpa = "".join(ch for ch in termo if ch.isalnum())
            estadia = self.estadia_repo.buscar_ativa_por_placa(limpa)

        if not estadia:
            raise ValueError(f"Nenhuma estadia ativa encontrada para o ticket ou placa '{codigo}'.")

        return self._serializar_estadia(estadia, self.tarifa_repo.obter_politica_atual())

    def cadastrar_cliente(
        self,
        nome: str,
        documento: str,
        telefone: str,
        modalidade_raw: str,
        placas_raw: list[str] | str,
        vaga_fixa_codigo: str | None = None,
        mensalidade_reais: float = 0.0,
    ) -> dict[str, Any]:
        self.verificar_reset_diario()
        nome_limpo = nome.strip()
        if len(nome_limpo) < 2:
            raise ValueError("Informe o nome completo do cliente.")

        modalidade = ModalidadeCliente(modalidade_raw)
        if isinstance(placas_raw, str):
            lista_placas_str = [p.strip() for p in placas_raw.replace(";", ",").split(",") if p.strip()]
        else:
            lista_placas_str = [str(p).strip() for p in placas_raw if str(p).strip()]

        if not lista_placas_str:
            raise ValueError("Cadastre ao menos uma placa para o cliente.")

        placas = [self.sos.slpr.validar_e_normalizar(p) for p in lista_placas_str]

        for p in placas:
            ja_vinculado = self.cliente_repo.buscar_por_placa(p.codigo)
            if ja_vinculado:
                raise ValueError(
                    f"Placa {p.formatada} já está cadastrada para o cliente {ja_vinculado.nome}."
                )

        vaga_cod: str | None = None
        if modalidade == ModalidadeCliente.MENSALISTA_FIXO:
            if not vaga_fixa_codigo:
                raise ValueError("Selecione uma vaga fixa para o cliente mensalista.")
            vaga = self.vaga_repo.buscar_por_codigo(vaga_fixa_codigo)
            if not vaga:
                raise ValueError(f"Vaga {vaga_fixa_codigo} não encontrada.")
            if vaga.vaga_fixa_cliente_id:
                raise ValueError(
                    f"Vaga {vaga.codigo} já está reservada para {vaga.vaga_fixa_cliente_nome}."
                )
            vaga_cod = vaga.codigo

        cliente = ClienteEstacionamento(
            nome=nome_limpo,
            documento=documento.strip() or "Não informado",
            telefone=telefone.strip() or "Não informado",
            modalidade=modalidade,
            placas=placas,
            vaga_fixa_codigo=vaga_cod,
            mensalidade=Dinheiro.de_reais(max(0.0, float(mensalidade_reais))),
        )
        self.cliente_repo.salvar(cliente)

        if vaga_cod:
            vaga = self.vaga_repo.buscar_por_codigo(vaga_cod)
            if vaga:
                vaga.reservar_para_cliente(cliente.id, cliente.nome)
                self.vaga_repo.salvar(vaga)

        placas_fmt = ", ".join(p.formatada for p in placas)
        self._emitir_sos(
            "SLPR",
            "SCV",
            "NovoClienteCadastrado",
            f"{cliente.nome} ({modalidade.rotulo_pt}) · Placas: {placas_fmt}"
            + (f" · Vaga Fixa {vaga_cod}" if vaga_cod else ""),
        )
        self._emitir_aviso(
            nivel="SUCESSO",
            titulo=f"Novo cliente cadastrado: {cliente.nome}",
            mensagem=(
                f"{modalidade.rotulo_pt} com placa(s) {placas_fmt}"
                + (f" e vaga fixa {vaga_cod} reservada." if vaga_cod else ".")
            ),
            placa=placas[0].formatada,
            vaga_codigo=vaga_cod,
        )
        return self._serializar_cliente(cliente)

    def registrar_entrada_errada(self, estadia_id: str, motivo: str) -> dict[str, Any]:
        estadia = self.estadia_repo.buscar_por_id(estadia_id)
        if not estadia:
            raise ValueError("Estadia não encontrada.")

        estadia.registrar_entrada_errada(motivo)
        node_atual, nova_trilha = BpmnWorkflowEngine.registrar_transicao_entrada_errada(
            estadia.bpmn_historico,
            estadia.vaga_codigo,
            estadia.motivo_entrada_errada or motivo,
        )
        estadia.bpmn_node_atual = node_atual
        estadia.bpmn_historico = nova_trilha

        vaga = self.vaga_repo.buscar_por_codigo(estadia.vaga_codigo)
        if vaga and vaga.estadia_atual_id == estadia.id:
            vaga.liberar()
            self.vaga_repo.salvar(vaga)

        self.estadia_repo.salvar(estadia)

        self._emitir_sos(
            "SCV",
            "SPR",
            "EntradaErradaEstornada",
            f"Placa {estadia.placa.formatada} (Ticket {estadia.ticket.codigo}) liberada sem cobrança: {estadia.motivo_entrada_errada}.",
        )
        self._emitir_aviso(
            nivel="ALERTA",
            titulo=f"Entrada errada cancelada ({estadia.placa.formatada})",
            mensagem=f"Ticket {estadia.ticket.codigo} encerrado com R$ 0,00. Motivo: {estadia.motivo_entrada_errada}. Vaga {estadia.vaga_codigo} liberada.",
            placa=estadia.placa.formatada,
            vaga_codigo=estadia.vaga_codigo,
            ticket_codigo=estadia.ticket.codigo,
        )
        return self._serializar_estadia(estadia, self.tarifa_repo.obter_politica_atual())

    def realocar_vaga(self, estadia_id: str, nova_vaga_codigo: str) -> dict[str, Any]:
        estadia = self.estadia_repo.buscar_por_id(estadia_id)
        if not estadia:
            raise ValueError("Estadia não encontrada.")
        if estadia.status != StatusEstadia.ESTACIONADO:
            raise ValueError("Só é possível trocar a vaga de veículos estacionados no pátio.")

        nova_vaga = self.vaga_repo.buscar_por_codigo(nova_vaga_codigo)
        if not nova_vaga:
            raise ValueError(f"Vaga '{nova_vaga_codigo}' não existe.")
        if nova_vaga.ocupada:
            raise ValueError(f"Vaga '{nova_vaga_codigo}' já está ocupada por {nova_vaga.placa_atual}.")

        vaga_antiga = self.vaga_repo.buscar_por_codigo(estadia.vaga_codigo)
        if vaga_antiga and vaga_antiga.estadia_atual_id == estadia.id:
            vaga_antiga.liberar()
            self.vaga_repo.salvar(vaga_antiga)

        nova_vaga.ocupar(estadia.id, estadia.placa.codigo)
        self.vaga_repo.salvar(nova_vaga)

        vaga_antiga_cod = estadia.vaga_codigo
        estadia.vaga_codigo = nova_vaga.codigo
        if nova_vaga.eh_vaga_fixa and nova_vaga.vaga_fixa_cliente_id != estadia.cliente_id:
            estadia.alerta_vaga_errada = True
            estadia.motivo_alerta = f"Realocado para vaga fixa {nova_vaga.codigo} de {nova_vaga.vaga_fixa_cliente_nome}."
        else:
            estadia.alerta_vaga_errada = False
            estadia.motivo_alerta = None

        estadia.bpmn_historico.append(
            {
                "node_id": estadia.bpmn_node_atual,
                "evento": f"Realocado da vaga {vaga_antiga_cod} para {nova_vaga.codigo}",
                "timestamp": datetime.now(timezone.utc).isoformat(),
            }
        )
        self.estadia_repo.salvar(estadia)

        self._emitir_sos(
            "SCV",
            "SBOT",
            "VagaRealocada",
            f"Veículo {estadia.placa.formatada} movido da vaga {vaga_antiga_cod} para {nova_vaga.codigo}.",
        )
        self._emitir_aviso(
            nivel="INFO",
            titulo=f"Vaga corrigida: {vaga_antiga_cod} → {nova_vaga.codigo}",
            mensagem=f"Veículo {estadia.placa.formatada} (Ticket {estadia.ticket.codigo}) reposicionado para a vaga {nova_vaga.codigo}.",
            placa=estadia.placa.formatada,
            vaga_codigo=nova_vaga.codigo,
            ticket_codigo=estadia.ticket.codigo,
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
        minutos = estadia.minutos_decorridos()
        calculo = self.sos.sfh.calcular_estadia(minutos, estadia.tipo_veiculo, politica)
        valor_exibir = "R$ 0,00 (Vaga Fixa)" if estadia.eh_vaga_fixa else calculo.valor_final.formatado_brl

        self._emitir_sos(
            "SFH",
            "SPR",
            "FracaoAtualizadaAST",
            f"Placa {estadia.placa.formatada}: {minutos} min · {valor_exibir}.",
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

        politica = self.tarifa_repo.obter_politica_atual()
        minutos = estadia.minutos_decorridos()

        if estadia.eh_vaga_fixa:
            metodo = MetodoPagamento.ISENTO_VAGA_FIXA
            valor_final = Dinheiro(0)
            fracoes_adicionais = 0
            em_tolerancia = True
            blocos_label = "Isento · Cliente Vaga Fixa"
        else:
            metodo = MetodoPagamento(metodo_raw)
            calculo = self.sos.sfh.calcular_estadia(minutos, estadia.tipo_veiculo, politica)
            valor_final = calculo.valor_final
            fracoes_adicionais = calculo.fracoes_adicionais
            em_tolerancia = calculo.em_tolerancia
            blocos_label = calculo.blocos_cobrados_label

        recibo = self.sos.spr.liquidar(
            estadia.placa.formatada,
            estadia.ticket.codigo,
            valor_final,
            metodo,
        )

        estadia.confirmar_pagamento(
            valor=valor_final,
            metodo=metodo,
            minutos_cobrados=minutos,
            fracoes_cobradas=fracoes_adicionais,
        )

        node_atual, nova_trilha = BpmnWorkflowEngine.registrar_transicao_pagamento(
            estadia.bpmn_historico,
            em_tolerancia,
            valor_final.formatado_brl,
            metodo.value,
        )
        estadia.bpmn_node_atual = node_atual
        estadia.bpmn_historico = nova_trilha
        self.estadia_repo.salvar(estadia)

        self._emitir_sos(
            "SFH",
            "SPR",
            "CobrancaFracionadaCalculada",
            f"Ticket {estadia.ticket.codigo} ({estadia.placa.formatada}): {blocos_label} = {valor_final.formatado_brl}.",
        )
        self._emitir_sos(
            "SPR",
            "SCV",
            "PagamentoAutorizado",
            f"Recibo {recibo['transacao_id']} ({metodo.value}) liberando cancela da vaga {estadia.vaga_codigo}.",
        )
        self._emitir_aviso(
            nivel="SUCESSO",
            titulo=f"Ticket {estadia.ticket.codigo} liquidado",
            mensagem=f"Placa {estadia.placa.formatada} · {valor_final.formatado_brl} via {metodo.value}. Cancela pronta para saída.",
            placa=estadia.placa.formatada,
            vaga_codigo=estadia.vaga_codigo,
            ticket_codigo=estadia.ticket.codigo,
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
            estadia.ticket.codigo,
            eh_vaga_fixa=estadia.eh_vaga_fixa,
        )
        estadia.bpmn_node_atual = node_atual
        estadia.bpmn_historico = nova_trilha

        vaga = self.vaga_repo.buscar_por_codigo(estadia.vaga_codigo)
        if vaga and vaga.estadia_atual_id == estadia.id:
            vaga.liberar()
            self.vaga_repo.salvar(vaga)

        self.estadia_repo.salvar(estadia)

        self._emitir_sos(
            "SCV",
            "SLPR",
            "SaidaLiberada",
            f"Ticket {estadia.ticket.codigo} · Veículo {estadia.placa.formatada} deixou a vaga {estadia.vaga_codigo}.",
        )
        self._emitir_aviso(
            nivel="INFO",
            titulo=f"Saída concluída ({estadia.placa.formatada})",
            mensagem=f"Ticket {estadia.ticket.codigo} baixado na cancela. Vaga {estadia.vaga_codigo} disponível.",
            placa=estadia.placa.formatada,
            vaga_codigo=estadia.vaga_codigo,
            ticket_codigo=estadia.ticket.codigo,
        )
        return self._serializar_estadia(estadia, self.tarifa_repo.obter_politica_atual())

    def marcar_avisos_lidos(self) -> None:
        self.sos_event_logger.marcar_avisos_lidos()

    def emitir_aviso_operador(
        self,
        nivel: str,
        titulo: str,
        mensagem: str,
        placa: str | None = None,
        vaga_codigo: str | None = None,
    ) -> dict[str, Any]:
        if not titulo.strip() or not mensagem.strip():
            raise ValueError("Informe título e mensagem do aviso.")
        aviso = self.sos.sbot.criar_aviso(
            nivel=nivel.upper() if nivel else "ALERTA",
            titulo=titulo.strip(),
            mensagem=mensagem.strip(),
            placa=placa.strip().upper() if placa else None,
            vaga_codigo=vaga_codigo.strip().upper() if vaga_codigo else None,
        )
        self.sos_event_logger.registrar_aviso(aviso)
        self._emitir_sos("SBOT", "SCV", "AvisoOperacionalEmitido", f"{aviso.titulo}: {aviso.mensagem}")
        return {
            "id": aviso.id,
            "nivel": aviso.nivel,
            "titulo": aviso.titulo,
            "mensagem": aviso.mensagem,
            "placa": aviso.placa,
            "vaga_codigo": aviso.vaga_codigo,
            "ticket_codigo": aviso.ticket_codigo,
            "lido": aviso.lido,
            "timestamp": aviso.timestamp,
        }

    def atualizar_politica_tarifa(
        self,
        tolerancia_minutos: int,
        fracao_minutos: int,
        valor_primeira_hora_reais: float,
        valor_fracao_reais: float,
        teto_diario_reais: float,
        formula_ast: str,
    ) -> dict[str, Any]:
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
        self.verificar_reset_diario()
        politica = self.tarifa_repo.obter_politica_atual()
        vagas = self.vaga_repo.listar_todas()
        clientes = self.cliente_repo.listar_todos()
        ativas = self.estadia_repo.listar_ativas()
        finalizadas = self.estadia_repo.listar_finalizadas(limite=30)
        eventos_sos = self.sos_event_logger.listar_eventos_sos(limite=30)
        avisos = self.sos_event_logger.listar_avisos(limite=40)

        ativas_serializadas = [self._serializar_estadia(e, politica) for e in ativas]
        finalizadas_serializadas = [self._serializar_estadia(e, politica) for e in finalizadas]
        clientes_serializados = [self._serializar_cliente(c) for c in clientes]

        vagas_livres = sum(1 for v in vagas if not v.ocupada)
        vagas_fixas_total = sum(1 for v in vagas if v.eh_vaga_fixa)
        clientes_fixos_total = sum(
            1 for c in clientes if c.ativo and c.modalidade == ModalidadeCliente.MENSALISTA_FIXO
        )
        avisos_nao_lidos = sum(1 for a in avisos if not a["lido"])
        alertas_vaga_errada = sum(1 for e in ativas if e.alerta_vaga_errada)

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
        for item in finalizadas_serializadas:
            if item["status"] == StatusEstadia.ENTRADA_ERRADA.value:
                contagem_bpmn["END_ENTRADA_ERRADA"] = contagem_bpmn.get("END_ENTRADA_ERRADA", 0) + 1
            else:
                contagem_bpmn["END_SAIDA_CONCLUIDA"] = contagem_bpmn.get("END_SAIDA_CONCLUIDA", 0) + 1

        return {
            "metricas": {
                "vagas_totais": len(vagas),
                "vagas_livres": vagas_livres,
                "vagas_ocupadas": len(vagas) - vagas_livres,
                "vagas_fixas_total": vagas_fixas_total,
                "clientes_total": len(clientes),
                "clientes_fixos_total": clientes_fixos_total,
                "veiculos_ativos": len(ativas_serializadas),
                "alertas_vaga_errada": alertas_vaga_errada,
                "avisos_nao_lidos": avisos_nao_lidos,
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
                    "eh_vaga_fixa": v.eh_vaga_fixa,
                    "vaga_fixa_cliente_id": v.vaga_fixa_cliente_id,
                    "vaga_fixa_cliente_nome": v.vaga_fixa_cliente_nome,
                }
                for v in vagas
            ],
            "clientes": clientes_serializados,
            "estadias_ativas": ativas_serializadas,
            "historico_finalizadas": finalizadas_serializadas,
            "avisos_chatbot": avisos,
            "bpmn": {
                "definicao": BPMN_DEFINICAO,
                "tokens_por_no": contagem_bpmn,
            },
            "sos": {
                "sistemas": self.sos.descrever_sistemas(
                    vagas_livres,
                    len(vagas),
                    len(ativas_serializadas),
                    clientes_fixos_total,
                    avisos_nao_lidos,
                    politica,
                ),
                "eventos": eventos_sos,
            },
            "reset_diario": self.obter_status_reset_diario(),
        }

    def _serializar_cliente(self, c: ClienteEstacionamento) -> dict[str, Any]:
        return {
            "id": c.id,
            "nome": c.nome,
            "documento": c.documento,
            "telefone": c.telefone,
            "modalidade": c.modalidade.value,
            "modalidade_rotulo": c.modalidade.rotulo_pt,
            "placas": [p.formatada for p in c.placas],
            "vaga_fixa_codigo": c.vaga_fixa_codigo,
            "mensalidade_reais": c.mensalidade.reais,
            "mensalidade_brl": c.mensalidade.formatado_brl,
            "ativo": c.ativo,
            "criado_em": c.criado_em.isoformat(),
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

        if e.status == StatusEstadia.ENTRADA_ERRADA:
            calculo_dict = {
                "valor_centavos": 0,
                "valor_reais": 0.0,
                "valor_brl": "R$ 0,00",
                "em_tolerancia": True,
                "fracoes_adicionais": 0,
                "blocos_cobrados_label": "Estorno · Entrada Errada",
                "teto_aplicado": False,
                "ast_nos_total": 0,
            }
        elif e.eh_vaga_fixa:
            calculo_dict = {
                "valor_centavos": 0,
                "valor_reais": 0.0,
                "valor_brl": "R$ 0,00",
                "em_tolerancia": True,
                "fracoes_adicionais": 0,
                "blocos_cobrados_label": "Vaga Fixa · Mensalista",
                "teto_aplicado": False,
                "ast_nos_total": 0,
            }
        else:
            calculo = self.sos.sfh.calcular_estadia(minutos, e.tipo_veiculo, politica)
            valor_efetivo = e.valor_pago if e.valor_pago is not None else calculo.valor_final
            calculo_dict = {
                "valor_centavos": valor_efetivo.centavos,
                "valor_reais": valor_efetivo.reais,
                "valor_brl": valor_efetivo.formatado_brl,
                "em_tolerancia": calculo.em_tolerancia,
                "fracoes_adicionais": e.fracoes_cobradas if e.valor_pago is not None else calculo.fracoes_adicionais,
                "blocos_cobrados_label": calculo.blocos_cobrados_label,
                "teto_aplicado": calculo.teto_aplicado,
                "ast_nos_total": calculo.ast_nos_total,
            }

        return {
            "id": e.id,
            "ticket_codigo": e.ticket.codigo,
            "ticket_barras": e.ticket.codigo_barras,
            "placa": e.placa.formatada,
            "placa_raw": e.placa.codigo,
            "padrao_placa": e.placa.padrao,
            "tipo_veiculo": e.tipo_veiculo.value,
            "tipo_veiculo_rotulo": e.tipo_veiculo.rotulo_pt,
            "multiplicador": e.tipo_veiculo.multiplicador_tarifa,
            "vaga_codigo": e.vaga_codigo,
            "status": e.status.value,
            "cliente_id": e.cliente_id,
            "cliente_nome": e.cliente_nome,
            "eh_vaga_fixa": e.eh_vaga_fixa,
            "alerta_vaga_errada": e.alerta_vaga_errada,
            "motivo_alerta": e.motivo_alerta,
            "motivo_entrada_errada": e.motivo_entrada_errada,
            "entrada_em": e.entrada_em.isoformat(),
            "pago_em": e.pago_em.isoformat() if e.pago_em else None,
            "saida_em": e.saida_em.isoformat() if e.saida_em else None,
            "minutos_decorridos": minutos,
            "segundos_decorridos": segundos,
            "metodo_pagamento": e.metodo_pagamento.value if e.metodo_pagamento else None,
            "bpmn_node_atual": e.bpmn_node_atual,
            "bpmn_historico": e.bpmn_historico,
            "calculo_ast": calculo_dict,
        }
