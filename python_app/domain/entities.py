"""Entidades e Aggregate Root (EstadiaRotativa) do domínio de estacionamento."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Optional
from uuid import uuid4

from .events import (
    DomainEvent,
    EntradaRegistrada,
    PagamentoConfirmado,
    SaidaLiberada,
)
from .value_objects import (
    Dinheiro,
    MetodoPagamento,
    PlacaMercosul,
    StatusEstadia,
    TipoVeiculo,
)


@dataclass
class Vaga:
    """Entidade que representa uma vaga física do pátio."""

    codigo: str
    setor: str
    tipo_preferencial: str = "GERAL"
    ocupada: bool = False
    estadia_atual_id: Optional[str] = None
    placa_atual: Optional[str] = None

    def ocupar(self, estadia_id: str, placa: str) -> None:
        if self.ocupada:
            raise ValueError(f"Vaga {self.codigo} já está ocupada pela placa {self.placa_atual}.")
        self.ocupada = True
        self.estadia_atual_id = estadia_id
        self.placa_atual = placa

    def liberar(self) -> None:
        self.ocupada = False
        self.estadia_atual_id = None
        self.placa_atual = None


@dataclass
class EstadiaRotativa:
    """Aggregate Root que governa todo o ciclo de vida rotativo de um veículo no pátio."""

    placa: PlacaMercosul
    tipo_veiculo: TipoVeiculo
    vaga_codigo: str
    entrada_em: datetime
    id: str = field(default_factory=lambda: str(uuid4()))
    status: StatusEstadia = StatusEstadia.ESTACIONADO
    saida_em: Optional[datetime] = None
    pago_em: Optional[datetime] = None
    valor_pago: Optional[Dinheiro] = None
    metodo_pagamento: Optional[MetodoPagamento] = None
    fracoes_cobradas: int = 0
    minutos_cobrados: int = 0
    bpmn_node_atual: str = "TSK_PERMANENCIA_ROTATIVA"
    bpmn_historico: list[dict] = field(default_factory=list)
    _eventos_pendentes: list[DomainEvent] = field(default_factory=list, repr=False)

    @classmethod
    def registrar_entrada(
        cls,
        placa: PlacaMercosul,
        tipo_veiculo: TipoVeiculo,
        vaga_codigo: str,
        entrada_em: Optional[datetime] = None,
    ) -> "EstadiaRotativa":
        instante = entrada_em or datetime.now(timezone.utc)
        estadia = cls(
            placa=placa,
            tipo_veiculo=tipo_veiculo,
            vaga_codigo=vaga_codigo,
            entrada_em=instante,
        )
        estadia._eventos_pendentes.append(
            EntradaRegistrada(
                estadia_id=estadia.id,
                placa=placa.codigo,
                vaga_codigo=vaga_codigo,
                tipo_veiculo=tipo_veiculo.value,
            )
        )
        return estadia

    def minutos_decorridos(self, referencia: Optional[datetime] = None) -> int:
        fim = self.saida_em or referencia or datetime.now(timezone.utc)
        delta = fim - self.entrada_em
        return max(0, int(delta.total_seconds() // 60))

    def segundos_decorridos(self, referencia: Optional[datetime] = None) -> int:
        fim = self.saida_em or referencia or datetime.now(timezone.utc)
        delta = fim - self.entrada_em
        return max(0, int(delta.total_seconds()))

    def confirmar_pagamento(
        self,
        valor: Dinheiro,
        metodo: MetodoPagamento,
        minutos_cobrados: int,
        fracoes_cobradas: int,
        instante: Optional[datetime] = None,
    ) -> None:
        if self.status == StatusEstadia.FINALIZADO:
            raise ValueError("Esta estadia já foi finalizada.")
        if self.status == StatusEstadia.AGUARDANDO_SAIDA:
            raise ValueError("Esta estadia já possui pagamento confirmado e aguarda liberação de saída.")
        agora = instante or datetime.now(timezone.utc)
        self.valor_pago = valor
        self.metodo_pagamento = metodo
        self.minutos_cobrados = minutos_cobrados
        self.fracoes_cobradas = fracoes_cobradas
        self.pago_em = agora
        self.status = StatusEstadia.AGUARDANDO_SAIDA
        self._eventos_pendentes.append(
            PagamentoConfirmado(
                estadia_id=self.id,
                placa=self.placa.codigo,
                metodo=metodo.value,
                valor_centavos=valor.centavos,
            )
        )

    def liberar_saida(self, instante: Optional[datetime] = None) -> None:
        if self.status == StatusEstadia.FINALIZADO:
            raise ValueError("Saída já foi liberada anteriormente.")
        if self.status != StatusEstadia.AGUARDANDO_SAIDA:
            raise ValueError("Pagamento rotativo ainda não confirmado antes da saída.")
        self.saida_em = instante or datetime.now(timezone.utc)
        self.status = StatusEstadia.FINALIZADO
        self._eventos_pendentes.append(
            SaidaLiberada(
                estadia_id=self.id,
                placa=self.placa.codigo,
                vaga_codigo=self.vaga_codigo,
            )
        )

    def coletar_eventos(self) -> list[DomainEvent]:
        eventos = list(self._eventos_pendentes)
        self._eventos_pendentes.clear()
        return eventos
