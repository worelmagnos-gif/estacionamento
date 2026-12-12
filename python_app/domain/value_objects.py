"""Value Objects imutáveis do domínio de estacionamento rotativo (DDD)."""

from __future__ import annotations

import re
from dataclasses import dataclass
from enum import Enum


_PLACA_MERCOSUL_RE = re.compile(r"^[A-Z]{3}[0-9][A-Z][0-9]{2}$")
_PLACA_ANTIGA_RE = re.compile(r"^[A-Z]{3}[0-9]{4}$")


class TipoVeiculo(str, Enum):
    AUTOMOVEL = "AUTOMOVEL"
    UTILITARIO = "UTILITARIO"
    MOTOCICLETA = "MOTOCICLETA"
    ELETRICO = "ELETRICO"

    @property
    def multiplicador_tarifa(self) -> float:
        return {
            TipoVeiculo.AUTOMOVEL: 1.0,
            TipoVeiculo.UTILITARIO: 1.25,
            TipoVeiculo.MOTOCICLETA: 0.6,
            TipoVeiculo.ELETRICO: 0.9,
        }[self]

    @property
    def rotulo_pt(self) -> str:
        return {
            TipoVeiculo.AUTOMOVEL: "Automóvel",
            TipoVeiculo.UTILITARIO: "Utilitário / SUV",
            TipoVeiculo.MOTOCICLETA: "Motocicleta",
            TipoVeiculo.ELETRICO: "Veículo Elétrico",
        }[self]


class MetodoPagamento(str, Enum):
    PIX = "PIX"
    CARTAO_CREDITO = "CARTAO_CREDITO"
    CARTAO_DEBITO = "CARTAO_DEBITO"
    DINHEIRO = "DINHEIRO"
    ISENTO_VAGA_FIXA = "ISENTO_VAGA_FIXA"
    ENTRADA_ERRADA = "ENTRADA_ERRADA"


class StatusEstadia(str, Enum):
    ESTACIONADO = "ESTACIONADO"
    AGUARDANDO_SAIDA = "AGUARDANDO_SAIDA"
    FINALIZADO = "FINALIZADO"
    ENTRADA_ERRADA = "ENTRADA_ERRADA"


class ModalidadeCliente(str, Enum):
    MENSALISTA_FIXO = "MENSALISTA_FIXO"
    ROTATIVO_CADASTRO = "ROTATIVO_CADASTRO"

    @property
    def rotulo_pt(self) -> str:
        return {
            ModalidadeCliente.MENSALISTA_FIXO: "Mensalista · Vaga Fixa",
            ModalidadeCliente.ROTATIVO_CADASTRO: "Cliente Rotativo",
        }[self]


@dataclass(frozen=True)
class PlacaMercosul:
    """Value Object que normaliza e valida placas padrão Mercosul (ABC1D23) e cinza (ABC-1234)."""

    codigo: str

    def __post_init__(self) -> None:
        limpo = re.sub(r"[^A-Za-z0-9]", "", self.codigo).upper()
        if not (_PLACA_MERCOSUL_RE.match(limpo) or _PLACA_ANTIGA_RE.match(limpo)):
            raise ValueError(
                f"Placa inválida '{self.codigo}'. Use o padrão Mercosul (ex: ABC1D23) ou antigo (ex: ABC1234)."
            )
        object.__setattr__(self, "codigo", limpo)

    @property
    def padrao(self) -> str:
        return "Mercosul" if _PLACA_MERCOSUL_RE.match(self.codigo) else "Antiga"

    @property
    def formatada(self) -> str:
        if self.padrao == "Mercosul":
            return self.codigo
        return f"{self.codigo[:3]}-{self.codigo[3:]}"


@dataclass(frozen=True)
class TicketEstacionamento:
    """Value Object que identifica o ticket (tictic) emitido na entrada e validado na saída."""

    codigo: str
    codigo_barras: str

    def __post_init__(self) -> None:
        if not self.codigo.strip():
            raise ValueError("Código do ticket não pode ser vazio.")


@dataclass(frozen=True)
class Dinheiro:
    """Value Object monetário em centavos (BRL) para evitar erros de ponto flutuante."""

    centavos: int

    def __post_init__(self) -> None:
        if self.centavos < 0:
            raise ValueError("Valor monetário não pode ser negativo.")

    @classmethod
    def de_reais(cls, reais: float) -> "Dinheiro":
        return cls(centavos=int(round(reais * 100)))

    @property
    def reais(self) -> float:
        return round(self.centavos / 100.0, 2)

    @property
    def formatado_brl(self) -> str:
        inteiro, dec = divmod(self.centavos, 100)
        return f"R$ {inteiro:,}.{dec:02d}".replace(",", "X").replace(".", ",").replace("X", ".")

    def __add__(self, other: "Dinheiro") -> "Dinheiro":
        return Dinheiro(self.centavos + other.centavos)


@dataclass(frozen=True)
class PoliticaFracaoHora:
    """Value Object com parâmetros do tarifário rotativo e expressão AST."""

    tolerancia_minutos: int
    fracao_minutos: int
    valor_primeira_hora: Dinheiro
    valor_fracao: Dinheiro
    teto_diario: Dinheiro
    formula_ast: str

    def __post_init__(self) -> None:
        if self.tolerancia_minutos < 0:
            raise ValueError("Tolerância não pode ser negativa.")
        if self.fracao_minutos not in (15, 20, 30, 60):
            raise ValueError("Fração de hora deve ser 15, 20, 30 ou 60 minutos.")
