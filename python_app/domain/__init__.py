"""Camada Domain (DDD): Value Objects, Entidades, Agregados, Eventos e Repositórios."""

from .value_objects import (
    Dinheiro,
    MetodoPagamento,
    ModalidadeCliente,
    PlacaMercosul,
    PoliticaFracaoHora,
    StatusEstadia,
    TicketEstacionamento,
    TipoVeiculo,
)
from .events import (
    ClienteCadastrado,
    DomainEvent,
    EntradaErradaRegistrada,
    EntradaRegistrada,
    FracaoCalculada,
    PagamentoConfirmado,
    SaidaLiberada,
)
from .entities import ClienteEstacionamento, EstadiaRotativa, Vaga, gerar_ticket
from .repositories import (
    ClienteRepository,
    EstadiaRepository,
    TarifaRepository,
    VagaRepository,
)

__all__ = [
    "Dinheiro",
    "MetodoPagamento",
    "ModalidadeCliente",
    "PlacaMercosul",
    "PoliticaFracaoHora",
    "StatusEstadia",
    "TicketEstacionamento",
    "TipoVeiculo",
    "ClienteCadastrado",
    "DomainEvent",
    "EntradaErradaRegistrada",
    "EntradaRegistrada",
    "FracaoCalculada",
    "PagamentoConfirmado",
    "SaidaLiberada",
    "ClienteEstacionamento",
    "EstadiaRotativa",
    "Vaga",
    "gerar_ticket",
    "ClienteRepository",
    "EstadiaRepository",
    "TarifaRepository",
    "VagaRepository",
]
