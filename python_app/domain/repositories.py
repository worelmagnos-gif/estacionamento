"""Contratos de Repositório (DDD) independentes de infraestrutura."""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Optional

from .entities import ClienteEstacionamento, EstadiaRotativa, Vaga
from .value_objects import PoliticaFracaoHora


class EstadiaRepository(ABC):
    @abstractmethod
    def salvar(self, estadia: EstadiaRotativa) -> None:
        ...

    @abstractmethod
    def buscar_por_id(self, estadia_id: str) -> Optional[EstadiaRotativa]:
        ...

    @abstractmethod
    def buscar_ativa_por_placa(self, placa: str) -> Optional[EstadiaRotativa]:
        ...

    @abstractmethod
    def buscar_ativa_por_ticket(self, ticket_codigo: str) -> Optional[EstadiaRotativa]:
        ...

    @abstractmethod
    def listar_ativas(self) -> list[EstadiaRotativa]:
        ...

    @abstractmethod
    def listar_finalizadas(self, limite: int = 30) -> list[EstadiaRotativa]:
        ...


class VagaRepository(ABC):
    @abstractmethod
    def listar_todas(self) -> list[Vaga]:
        ...

    @abstractmethod
    def buscar_por_codigo(self, codigo: str) -> Optional[Vaga]:
        ...

    @abstractmethod
    def salvar(self, vaga: Vaga) -> None:
        ...


class ClienteRepository(ABC):
    @abstractmethod
    def listar_todos(self) -> list[ClienteEstacionamento]:
        ...

    @abstractmethod
    def buscar_cliente_por_id(self, cliente_id: str) -> Optional[ClienteEstacionamento]:
        ...

    @abstractmethod
    def buscar_por_placa(self, placa: str) -> Optional[ClienteEstacionamento]:
        ...

    @abstractmethod
    def salvar(self, cliente: ClienteEstacionamento) -> None:
        ...


class TarifaRepository(ABC):
    @abstractmethod
    def obter_politica_atual(self) -> PoliticaFracaoHora:
        ...

    @abstractmethod
    def salvar_politica(self, politica: PoliticaFracaoHora) -> None:
        ...
