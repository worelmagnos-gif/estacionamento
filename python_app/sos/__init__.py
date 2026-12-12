"""Camada SoS (System of Systems): Sistemas Constituintes autônomos e Orquestrador."""

from .constituent_systems import (
    AvisoChatbotRecord,
    SBOTAvisosOperacionais,
    SCVControleVagas,
    SFHTarifacaoFracao,
    SLPRCadastroPlacas,
    SPRPagamentoRotativo,
    SoSEventRecord,
    SoSOrchestrator,
)

__all__ = [
    "AvisoChatbotRecord",
    "SBOTAvisosOperacionais",
    "SCVControleVagas",
    "SFHTarifacaoFracao",
    "SLPRCadastroPlacas",
    "SPRPagamentoRotativo",
    "SoSEventRecord",
    "SoSOrchestrator",
]
