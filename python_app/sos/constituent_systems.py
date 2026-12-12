"""Sistemas Constituintes (SoS) e Orquestrador de Capacidades Emergentes."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Optional
from uuid import uuid4

from python_app.ast_engine.tarifa_ast import ResultadoCalculoAst, TarifaAstEngine
from python_app.domain.entities import ClienteEstacionamento, Vaga
from python_app.domain.value_objects import (
    Dinheiro,
    MetodoPagamento,
    ModalidadeCliente,
    PlacaMercosul,
    PoliticaFracaoHora,
    TipoVeiculo,
)


@dataclass(frozen=True)
class SoSEventRecord:
    id: str
    sistema_origem: str
    sistema_destino: str
    tipo_evento: str
    payload: str
    timestamp: str


@dataclass(frozen=True)
class AvisoChatbotRecord:
    id: str
    nivel: str  # INFO | ALERTA | CRITICO | SUCESSO
    titulo: str
    mensagem: str
    placa: Optional[str]
    vaga_codigo: Optional[str]
    ticket_codigo: Optional[str]
    lido: bool
    timestamp: str


class SLPRCadastroPlacas:
    """Sistema Constituinte 1: Leitura, normalização e vínculo de placas e clientes."""

    codigo = "SLPR"
    nome = "Leitura de Placas & Clientes"
    responsabilidade = "Validação Mercosul (ABC1D23), emissão de ticket (tictic) e vínculo com clientes."

    def validar_e_normalizar(self, placa_bruta: str) -> PlacaMercosul:
        return PlacaMercosul(placa_bruta)


class SCVControleVagas:
    """Sistema Constituinte 2: Controle de vagas físicas, vagas fixas e cancelas."""

    codigo = "SCV"
    nome = "Controle de Vagas & Cancelas"
    responsabilidade = "Alocação rotativa, reserva de vagas fixas e detecção de carro em vaga errada."

    def selecionar_vaga_entrada(
        self,
        vagas: list[Vaga],
        vaga_preferida: str | None,
        tipo_veiculo: TipoVeiculo,
        cliente: ClienteEstacionamento | None,
    ) -> tuple[Vaga, bool, str | None]:
        """Retorna (vaga_escolhida, alerta_vaga_errada, motivo_alerta)."""

        # Se o cliente tem vaga fixa e não forçou outra vaga, direciona para sua vaga fixa
        if (
            cliente
            and cliente.modalidade == ModalidadeCliente.MENSALISTA_FIXO
            and cliente.vaga_fixa_codigo
            and not vaga_preferida
        ):
            vaga_fixa = next((v for v in vagas if v.codigo == cliente.vaga_fixa_codigo), None)
            if vaga_fixa and not vaga_fixa.ocupada:
                return vaga_fixa, False, None
            if vaga_fixa and vaga_fixa.ocupada:
                # Vaga fixa do cliente está invadida! Aloca alternativa e dispara alerta crítico
                livres_rotativas = [v for v in vagas if not v.ocupada and not v.eh_vaga_fixa]
                if livres_rotativas:
                    return (
                        livres_rotativas[0],
                        True,
                        f"Vaga fixa {vaga_fixa.codigo} de {cliente.nome} está ocupada por {vaga_fixa.placa_atual}; alocado temporariamente em {livres_rotativas[0].codigo}.",
                    )

        if vaga_preferida:
            alvo = next((v for v in vagas if v.codigo == vaga_preferida), None)
            if not alvo:
                raise ValueError(f"Vaga '{vaga_preferida}' não existe no pátio.")
            if alvo.ocupada:
                raise ValueError(f"Vaga '{vaga_preferida}' está ocupada pela placa {alvo.placa_atual}.")
            if alvo.eh_vaga_fixa and (not cliente or alvo.vaga_fixa_cliente_id != cliente.id):
                return (
                    alvo,
                    True,
                    f"Carro estacionado na vaga fixa {alvo.codigo}, reservada para {alvo.vaga_fixa_cliente_nome}.",
                )
            return alvo, False, None

        # Para veículos rotativos sem vaga escolhida, priorizar vagas livres não-fixas
        livres_rotativas = [v for v in vagas if not v.ocupada and not v.eh_vaga_fixa]
        if livres_rotativas:
            preferenciais = [v for v in livres_rotativas if v.tipo_preferencial == tipo_veiculo.value]
            return (preferenciais[0] if preferenciais else livres_rotativas[0]), False, None

        livres_qualquer = [v for v in vagas if not v.ocupada]
        if not livres_qualquer:
            raise ValueError("Pátio lotado: nenhuma vaga disponível no momento.")
        alvo = livres_qualquer[0]
        if alvo.eh_vaga_fixa:
            return (
                alvo,
                True,
                f"Pátio rotativo cheio: veículo direcionado para vaga fixa {alvo.codigo} de {alvo.vaga_fixa_cliente_nome}.",
            )
        return alvo, False, None


class SFHTarifacaoFracao:
    """Sistema Constituinte 3: Motor de tarifação rotativa por fração de horas via AST."""

    codigo = "SFH"
    nome = "Tarifação por Fração de Horas (AST)"
    responsabilidade = "Avaliação segura em AST para rotativo e isenção para clientes com vaga fixa."

    def calcular_estadia(
        self,
        minutos_permanencia: int,
        tipo_veiculo: TipoVeiculo,
        politica: PoliticaFracaoHora,
    ) -> ResultadoCalculoAst:
        return TarifaAstEngine.calcular(minutos_permanencia, tipo_veiculo, politica)


class SPRPagamentoRotativo:
    """Sistema Constituinte 4: Liquidação de tickets rotativos e isenções."""

    codigo = "SPR"
    nome = "Pagamento Rotativo & Ticket"
    responsabilidade = "Baixa de tickets na saída, liquidação Pix/Cartão/Dinheiro e estorno de entrada errada."

    def liquidar(self, placa: str, ticket_codigo: str, valor: Dinheiro, metodo: MetodoPagamento) -> dict[str, Any]:
        return {
            "transacao_id": f"TX-{str(uuid4())[:8].upper()}",
            "ticket_codigo": ticket_codigo,
            "placa": placa,
            "valor_centavos": valor.centavos,
            "valor_brl": valor.formatado_brl,
            "metodo": metodo.value,
            "autorizado_em": datetime.now(timezone.utc).isoformat(),
        }


class SBOTAvisosOperacionais:
    """Sistema Constituinte 5: Central de avisos automáticos para o Chatbot Operacional."""

    codigo = "SBOT"
    nome = "Chatbot de Avisos & Alertas"
    responsabilidade = "Emissão de alertas em tempo real sobre tickets, vagas fixas invadidas e carros errados."

    @staticmethod
    def criar_aviso(
        nivel: str,
        titulo: str,
        mensagem: str,
        placa: Optional[str] = None,
        vaga_codigo: Optional[str] = None,
        ticket_codigo: Optional[str] = None,
    ) -> AvisoChatbotRecord:
        return AvisoChatbotRecord(
            id=str(uuid4()),
            nivel=nivel,
            titulo=titulo,
            mensagem=mensagem,
            placa=placa,
            vaga_codigo=vaga_codigo,
            ticket_codigo=ticket_codigo,
            lido=False,
            timestamp=datetime.now(timezone.utc).isoformat(),
        )


@dataclass
class SoSOrchestrator:
    """Orquestrador SoS coordenando os 5 sistemas constituintes."""

    slpr: SLPRCadastroPlacas = field(default_factory=SLPRCadastroPlacas)
    scv: SCVControleVagas = field(default_factory=SCVControleVagas)
    sfh: SFHTarifacaoFracao = field(default_factory=SFHTarifacaoFracao)
    spr: SPRPagamentoRotativo = field(default_factory=SPRPagamentoRotativo)
    sbot: SBOTAvisosOperacionais = field(default_factory=SBOTAvisosOperacionais)

    def descrever_sistemas(
        self,
        vagas_livres: int,
        vagas_totais: int,
        estadias_ativas: int,
        clientes_fixos: int,
        avisos_nao_lidos: int,
        politica: PoliticaFracaoHora,
    ) -> list[dict[str, Any]]:
        return [
            {
                "codigo": self.slpr.codigo,
                "nome": self.slpr.nome,
                "responsabilidade": self.slpr.responsabilidade,
                "autonomia": "Independente",
                "metrica_chave": f"{estadias_ativas} ativas · {clientes_fixos} vagas fixas",
                "estado": "Operacional",
            },
            {
                "codigo": self.scv.codigo,
                "nome": self.scv.nome,
                "responsabilidade": self.scv.responsabilidade,
                "autonomia": "Independente",
                "metrica_chave": f"{vagas_livres}/{vagas_totais} vagas livres",
                "estado": "Operacional" if vagas_livres > 0 else "Pátio Lotado",
            },
            {
                "codigo": self.sfh.codigo,
                "nome": self.sfh.nome,
                "responsabilidade": self.sfh.responsabilidade,
                "autonomia": "Independente",
                "metrica_chave": f"Fração {politica.fracao_minutos}m · Tol. {politica.tolerancia_minutos}m",
                "estado": "Operacional",
            },
            {
                "codigo": self.spr.codigo,
                "nome": self.spr.nome,
                "responsabilidade": self.spr.responsabilidade,
                "autonomia": "Independente",
                "metrica_chave": f"Teto {politica.teto_diario.formatado_brl}",
                "estado": "Operacional",
            },
            {
                "codigo": self.sbot.codigo,
                "nome": self.sbot.nome,
                "responsabilidade": self.sbot.responsabilidade,
                "autonomia": "Independente",
                "metrica_chave": f"{avisos_nao_lidos} aviso(s) pendente(s)",
                "estado": "Monitorando",
            },
        ]

    @staticmethod
    def criar_evento(origem: str, destino: str, tipo: str, payload: str) -> SoSEventRecord:
        return SoSEventRecord(
            id=str(uuid4()),
            sistema_origem=origem,
            sistema_destino=destino,
            tipo_evento=tipo,
            payload=payload,
            timestamp=datetime.now(timezone.utc).isoformat(),
        )
