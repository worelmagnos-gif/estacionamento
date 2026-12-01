"""Sistemas Constituintes (SoS) e Orquestrador de Capacidades Emergentes."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from python_app.ast_engine.tarifa_ast import ResultadoCalculoAst, TarifaAstEngine
from python_app.domain.entities import Vaga
from python_app.domain.value_objects import (
    Dinheiro,
    MetodoPagamento,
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


class SLPRCadastroPlacas:
    """Sistema Constituinte 1: Leitura, normalização e cadastro de placas Mercosul/antigas."""

    codigo = "SLPR"
    nome = "Sistema de Leitura e Cadastro de Placas"
    responsabilidade = "Validação sintática Mercosul (ABC1D23) e detecção de duplicidade no pátio."

    def validar_e_normalizar(self, placa_bruta: str) -> PlacaMercosul:
        return PlacaMercosul(placa_bruta)


class SCVControleVagas:
    """Sistema Constituinte 2: Controle de vagas físicas e acionamento de cancelas."""

    codigo = "SCV"
    nome = "Sistema de Controle de Vagas e Cancelas"
    responsabilidade = "Alocação de baias por setor, liberação de cancelas e disponibilidade em tempo real."

    def selecionar_vaga_disponivel(
        self,
        vagas: list[Vaga],
        vaga_preferida: str | None,
        tipo_veiculo: TipoVeiculo,
    ) -> Vaga:
        if vaga_preferida:
            alvo = next((v for v in vagas if v.codigo == vaga_preferida), None)
            if not alvo:
                raise ValueError(f"Vaga '{vaga_preferida}' não existe no pátio.")
            if alvo.ocupada:
                raise ValueError(f"Vaga '{vaga_preferida}' está ocupada pela placa {alvo.placa_atual}.")
            return alvo

        livres = [v for v in vagas if not v.ocupada]
        if not livres:
            raise ValueError("Pátio lotado: nenhuma vaga rotativa disponível no momento.")

        preferenciais = [v for v in livres if v.tipo_preferencial == tipo_veiculo.value]
        return preferenciais[0] if preferenciais else livres[0]


class SFHTarifacaoFracao:
    """Sistema Constituinte 3: Motor de tarifação rotativa por fração de horas via AST."""

    codigo = "SFH"
    nome = "Sistema de Tarifação por Fração de Horas (AST)"
    responsabilidade = "Avaliação determinística e segura de regras tarifárias em árvore sintática Python."

    def calcular_estadia(
        self,
        minutos_permanencia: int,
        tipo_veiculo: TipoVeiculo,
        politica: PoliticaFracaoHora,
    ) -> ResultadoCalculoAst:
        return TarifaAstEngine.calcular(minutos_permanencia, tipo_veiculo, politica)


class SPRPagamentoRotativo:
    """Sistema Constituinte 4: Liquidação de pagamentos rotativos e emissão de comprovantes."""

    codigo = "SPR"
    nome = "Sistema de Pagamento Rotativo"
    responsabilidade = "Autorização de liquidação (Pix, Cartão, Dinheiro) e emissão de recibo fiscal."

    def liquidar(self, placa: str, valor: Dinheiro, metodo: MetodoPagamento) -> dict[str, Any]:
        return {
            "transacao_id": f"TX-{str(uuid4())[:8].upper()}",
            "placa": placa,
            "valor_centavos": valor.centavos,
            "valor_brl": valor.formatado_brl,
            "metodo": metodo.value,
            "autorizado_em": datetime.now(timezone.utc).isoformat(),
        }


@dataclass
class SoSOrchestrator:
    """Orquestrador SoS que coordena os 4 sistemas constituintes e mantém o barramento de eventos."""

    slpr: SLPRCadastroPlacas = field(default_factory=SLPRCadastroPlacas)
    scv: SCVControleVagas = field(default_factory=SCVControleVagas)
    sfh: SFHTarifacaoFracao = field(default_factory=SFHTarifacaoFracao)
    spr: SPRPagamentoRotativo = field(default_factory=SPRPagamentoRotativo)

    def descrever_sistemas(
        self,
        vagas_livres: int,
        vagas_totais: int,
        estadias_ativas: int,
        politica: PoliticaFracaoHora,
    ) -> list[dict[str, Any]]:
        return [
            {
                "codigo": self.slpr.codigo,
                "nome": self.slpr.nome,
                "responsabilidade": self.slpr.responsabilidade,
                "autonomia": "Independente",
                "metrica_chave": f"{estadias_ativas} placas ativas",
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
