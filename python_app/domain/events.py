"""Eventos de Domínio (DDD) emitidos pelos agregados do estacionamento."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from uuid import uuid4


def _agora_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


@dataclass(frozen=True)
class DomainEvent:
    event_id: str = field(default_factory=lambda: str(uuid4()))
    occurred_at: str = field(default_factory=_agora_iso)
    event_name: str = "DomainEvent"


@dataclass(frozen=True)
class EntradaRegistrada(DomainEvent):
    estadia_id: str = ""
    placa: str = ""
    ticket_codigo: str = ""
    vaga_codigo: str = ""
    tipo_veiculo: str = ""
    event_name: str = "EntradaRegistrada"


@dataclass(frozen=True)
class FracaoCalculada(DomainEvent):
    estadia_id: str = ""
    placa: str = ""
    minutos_permanencia: int = 0
    fracoes_cobradas: int = 0
    valor_centavos: int = 0
    event_name: str = "FracaoCalculada"


@dataclass(frozen=True)
class PagamentoConfirmado(DomainEvent):
    estadia_id: str = ""
    placa: str = ""
    metodo: str = ""
    valor_centavos: int = 0
    event_name: str = "PagamentoConfirmado"


@dataclass(frozen=True)
class SaidaLiberada(DomainEvent):
    estadia_id: str = ""
    placa: str = ""
    vaga_codigo: str = ""
    event_name: str = "SaidaLiberada"


@dataclass(frozen=True)
class EntradaErradaRegistrada(DomainEvent):
    estadia_id: str = ""
    placa: str = ""
    vaga_codigo: str = ""
    motivo: str = ""
    event_name: str = "EntradaErradaRegistrada"


@dataclass(frozen=True)
class ClienteCadastrado(DomainEvent):
    cliente_id: str = ""
    nome: str = ""
    modalidade: str = ""
    vaga_fixa_codigo: str = ""
    event_name: str = "ClienteCadastrado"
