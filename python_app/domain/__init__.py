"""Camada Domain (DDD): Value Objects, Entidades, Agregados, Eventos e Repositórios."""

from .value_objects import (
    Dinheiro,
    MetodoPagamento,
    PlacaMercosul,
    PoliticaFracaoHora,
    StatusEstadia,
    TipoVeiculo,
)
from .events import (
    DomainEvent,
    EntradaRegistrada,
    FracaoCalculada,
    PagamentoConfirmado,
    SaidaLiberada,
)
from .entities import EstadiaRotativa, Vaga
from .repositories import EstadiaRepository, TarifaRepository, VagaRepository

__all__ = [
    "Dinheiro",
    "MetodoPagamento",
    "PlacaMercosul",
    "PoliticaFracaoHora",
    "StatusEstadia",
    "TipoVeiculo",
    "DomainEvent",
    "EntradaRegistrada",
    "FracaoCalculada",
    "PagamentoConfirmado",
    "SaidaLiberada",
    "EstadiaRotativa",
    "Vaga",
    "EstadiaRepository",
    "TarifaRepository",
    "VagaRepository",
]
