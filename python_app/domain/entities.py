"""Entidades e Aggregate Roots (EstadiaRotativa, ClienteEstacionamento, Vaga) do domínio."""

from __future__ import annotations

import hashlib
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Optional
from uuid import uuid4

from .events import (
    DomainEvent,
    EntradaErradaRegistrada,
    EntradaRegistrada,
    PagamentoConfirmado,
    SaidaLiberada,
)
from .value_objects import (
    Dinheiro,
    MetodoPagamento,
    ModalidadeCliente,
    PlacaMercosul,
    StatusEstadia,
    TicketEstacionamento,
    TipoVeiculo,
)


def gerar_ticket(placa_codigo: str, instante: datetime) -> TicketEstacionamento:
    """Gera código de ticket único legível e código numérico de barras."""
    seed = f"{placa_codigo}-{instante.isoformat()}-{uuid4().hex[:6]}"
    digest = hashlib.sha1(seed.encode("utf-8")).hexdigest().upper()
    codigo = f"TK-{digest[:6]}"
    digitos = "".join(str(int(ch, 16) % 10) for ch in digest[:12])
    return TicketEstacionamento(codigo=codigo, codigo_barras=digitos)


@dataclass
class ClienteEstacionamento:
    """Entidade que representa um cliente cadastrado (Vaga Fixa Mensalista ou Rotativo)."""

    nome: str
    documento: str
    telefone: str
    modalidade: ModalidadeCliente
    placas: list[PlacaMercosul]
    id: str = field(default_factory=lambda: str(uuid4()))
    vaga_fixa_codigo: Optional[str] = None
    mensalidade: Dinheiro = field(default_factory=lambda: Dinheiro(0))
    ativo: bool = True
    criado_em: datetime = field(default_factory=lambda: datetime.now(timezone.utc))

    def possui_placa(self, placa_codigo: str) -> bool:
        limpa = placa_codigo.strip().upper()
        return any(p.codigo == limpa for p in self.placas)


@dataclass
class Vaga:
    """Entidade que representa uma vaga física do pátio (rotativa ou vaga fixa)."""

    codigo: str
    setor: str
    tipo_preferencial: str = "GERAL"
    ocupada: bool = False
    estadia_atual_id: Optional[str] = None
    placa_atual: Optional[str] = None
    vaga_fixa_cliente_id: Optional[str] = None
    vaga_fixa_cliente_nome: Optional[str] = None

    @property
    def eh_vaga_fixa(self) -> bool:
        return bool(self.vaga_fixa_cliente_id)

    def reservar_para_cliente(self, cliente_id: str, cliente_nome: str) -> None:
        if self.vaga_fixa_cliente_id and self.vaga_fixa_cliente_id != cliente_id:
            raise ValueError(
                f"Vaga {self.codigo} já é vaga fixa de {self.vaga_fixa_cliente_nome}."
            )
        self.vaga_fixa_cliente_id = cliente_id
        self.vaga_fixa_cliente_nome = cliente_nome

    def liberar_reserva_fixa(self) -> None:
        self.vaga_fixa_cliente_id = None
        self.vaga_fixa_cliente_nome = None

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
    """Aggregate Root que governa todo o ciclo de vida (entrada, ticket, vaga fixa, erro, saída)."""

    placa: PlacaMercosul
    tipo_veiculo: TipoVeiculo
    vaga_codigo: str
    entrada_em: datetime
    ticket: TicketEstacionamento
    id: str = field(default_factory=lambda: str(uuid4()))
    status: StatusEstadia = StatusEstadia.ESTACIONADO
    cliente_id: Optional[str] = None
    cliente_nome: Optional[str] = None
    eh_vaga_fixa: bool = False
    alerta_vaga_errada: bool = False
    motivo_alerta: Optional[str] = None
    motivo_entrada_errada: Optional[str] = None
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
        ticket: Optional[TicketEstacionamento] = None,
        cliente_id: Optional[str] = None,
        cliente_nome: Optional[str] = None,
        eh_vaga_fixa: bool = False,
        alerta_vaga_errada: bool = False,
        motivo_alerta: Optional[str] = None,
    ) -> "EstadiaRotativa":
        instante = entrada_em or datetime.now(timezone.utc)
        tkt = ticket or gerar_ticket(placa.codigo, instante)
        estadia = cls(
            placa=placa,
            tipo_veiculo=tipo_veiculo,
            vaga_codigo=vaga_codigo,
            entrada_em=instante,
            ticket=tkt,
            cliente_id=cliente_id,
            cliente_nome=cliente_nome,
            eh_vaga_fixa=eh_vaga_fixa,
            alerta_vaga_errada=alerta_vaga_errada,
            motivo_alerta=motivo_alerta,
        )
        estadia._eventos_pendentes.append(
            EntradaRegistrada(
                estadia_id=estadia.id,
                placa=placa.codigo,
                ticket_codigo=tkt.codigo,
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
        if self.status in (StatusEstadia.FINALIZADO, StatusEstadia.ENTRADA_ERRADA):
            raise ValueError("Esta estadia já foi encerrada.")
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
        if self.status in (StatusEstadia.FINALIZADO, StatusEstadia.ENTRADA_ERRADA):
            raise ValueError("Saída já foi liberada anteriormente.")
        if self.status != StatusEstadia.AGUARDANDO_SAIDA and not self.eh_vaga_fixa:
            raise ValueError("Pagamento rotativo ainda não confirmado antes da saída.")
        agora = instante or datetime.now(timezone.utc)
        if self.eh_vaga_fixa and self.status == StatusEstadia.ESTACIONADO:
            self.valor_pago = Dinheiro(0)
            self.metodo_pagamento = MetodoPagamento.ISENTO_VAGA_FIXA
            self.pago_em = agora
            self.minutos_cobrados = self.minutos_decorridos(agora)
            self.fracoes_cobradas = 0
        self.saida_em = agora
        self.status = StatusEstadia.FINALIZADO
        self._eventos_pendentes.append(
            SaidaLiberada(
                estadia_id=self.id,
                placa=self.placa.codigo,
                vaga_codigo=self.vaga_codigo,
            )
        )

    def registrar_entrada_errada(self, motivo: str, instante: Optional[datetime] = None) -> None:
        if self.status in (StatusEstadia.FINALIZADO, StatusEstadia.ENTRADA_ERRADA):
            raise ValueError("Estadia já encerrada.")
        agora = instante or datetime.now(timezone.utc)
        self.motivo_entrada_errada = motivo.strip() or "Veículo entrou na pista ou vaga errada"
        self.valor_pago = Dinheiro(0)
        self.metodo_pagamento = MetodoPagamento.ENTRADA_ERRADA
        self.pago_em = agora
        self.saida_em = agora
        self.minutos_cobrados = self.minutos_decorridos(agora)
        self.fracoes_cobradas = 0
        self.alerta_vaga_errada = False
        self.status = StatusEstadia.ENTRADA_ERRADA
        self._eventos_pendentes.append(
            EntradaErradaRegistrada(
                estadia_id=self.id,
                placa=self.placa.codigo,
                vaga_codigo=self.vaga_codigo,
                motivo=self.motivo_entrada_errada,
            )
        )

    def coletar_eventos(self) -> list[DomainEvent]:
        eventos = list(self._eventos_pendentes)
        self._eventos_pendentes.clear()
        return eventos
