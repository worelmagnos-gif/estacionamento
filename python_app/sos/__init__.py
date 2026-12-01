"""Camada SoS (System of Systems): Sistemas Constituintes autônomos e Orquestrador."""

from .constituent_systems import (
    SCVControleVagas,
    SFHTarifacaoFracao,
    SLPRCadastroPlacas,
    SPRPagamentoRotativo,
    SoSEventRecord,
    SoSOrchestrator,
)

__all__ = [
    "SCVControleVagas",
    "SFHTarifacaoFracao",
    "SLPRCadastroPlacas",
    "SPRPagamentoRotativo",
    "SoSEventRecord",
    "SoSOrchestrator",
]
