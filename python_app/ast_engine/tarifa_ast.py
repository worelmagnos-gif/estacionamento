"""Motor de Regras de Tarifação por Fração de Horas usando o módulo nativo `ast` do Python."""

from __future__ import annotations

import ast
import math
import operator
from dataclasses import dataclass
from typing import Any

from python_app.domain.value_objects import Dinheiro, PoliticaFracaoHora, TipoVeiculo


DEFAULT_FORMULA_AST = (
    "0 if minutos <= tolerancia else "
    "min(teto_diario, (primeira_hora if minutos <= 60 else "
    "primeira_hora + ceil((minutos - 60) / fracao) * valor_fracao) * multiplicador)"
)

_OPERADORES_BINARIOS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.FloorDiv: operator.floordiv,
    ast.Mod: operator.mod,
}

_OPERADORES_UNARIOS = {
    ast.UAdd: operator.pos,
    ast.USub: operator.neg,
}

_COMPARADORES = {
    ast.Lt: operator.lt,
    ast.LtE: operator.le,
    ast.Gt: operator.gt,
    ast.GtE: operator.ge,
    ast.Eq: operator.eq,
    ast.NotEq: operator.ne,
}

_FUNCOES_SEGURAS = {
    "min": min,
    "max": max,
    "ceil": math.ceil,
    "floor": math.floor,
    "round": round,
    "abs": abs,
}

_VARIAVEIS_PERMITIDAS = {
    "minutos",
    "tolerancia",
    "fracao",
    "primeira_hora",
    "valor_fracao",
    "teto_diario",
    "multiplicador",
}


class AstFormulaError(ValueError):
    """Erro disparado quando a expressão AST contém nós proibidos ou sintaxe inválida."""


@dataclass(frozen=True)
class ResultadoCalculoAst:
    valor_final: Dinheiro
    minutos_permanencia: int
    em_tolerancia: bool
    fracoes_adicionais: int
    blocos_cobrados_label: str
    teto_aplicado: bool
    formula_utilizada: str
    ast_dump: str
    ast_nos_total: int
    arvore_ast: dict[str, Any]


class _ValidadorSegurancaAst(ast.NodeVisitor):
    """Visita a árvore sintática abstrata garantindo sandbox sem execução arbitrária."""

    def __init__(self) -> None:
        self.nos_visitados = 0

    def generic_visit(self, node: ast.AST) -> None:
        self.nos_visitados += 1
        super().generic_visit(node)

    def visit_Name(self, node: ast.Name) -> None:
        self.nos_visitados += 1
        if node.id not in _VARIAVEIS_PERMITIDAS and node.id not in _FUNCOES_SEGURAS:
            raise AstFormulaError(f"Identificador não permitido na fórmula AST: '{node.id}'.")

    def visit_Call(self, node: ast.Call) -> None:
        self.nos_visitados += 1
        if not isinstance(node.func, ast.Name) or node.func.id not in _FUNCOES_SEGURAS:
            raise AstFormulaError("Apenas funções matemáticas seguras (min, max, ceil, floor, round, abs) são permitidas.")
        if node.keywords:
            raise AstFormulaError("Argumentos nomeados não são suportados na fórmula AST.")
        for arg in node.args:
            self.visit(arg)

    def visit_Attribute(self, node: ast.Attribute) -> None:
        raise AstFormulaError("Acesso a atributos é bloqueado pela política de segurança AST.")

    def visit_Subscript(self, node: ast.Subscript) -> None:
        raise AstFormulaError("Indexação é bloqueada pela política de segurança AST.")

    def visit_Lambda(self, node: ast.Lambda) -> None:
        raise AstFormulaError("Expressões lambda não são permitidas.")


def _serializar_no_ast(node: ast.AST) -> dict[str, Any]:
    tipo = type(node).__name__
    if isinstance(node, ast.Constant):
        return {"tipo": "Constant", "valor": node.value}
    if isinstance(node, ast.Name):
        return {"tipo": "Name", "id": node.id}
    if isinstance(node, ast.BinOp):
        return {
            "tipo": "BinOp",
            "op": type(node.op).__name__,
            "left": _serializar_no_ast(node.left),
            "right": _serializar_no_ast(node.right),
        }
    if isinstance(node, ast.UnaryOp):
        return {
            "tipo": "UnaryOp",
            "op": type(node.op).__name__,
            "operand": _serializar_no_ast(node.operand),
        }
    if isinstance(node, ast.Compare):
        return {
            "tipo": "Compare",
            "ops": [type(op).__name__ for op in node.ops],
            "left": _serializar_no_ast(node.left),
            "comparators": [_serializar_no_ast(c) for c in node.comparators],
        }
    if isinstance(node, ast.IfExp):
        return {
            "tipo": "IfExp",
            "test": _serializar_no_ast(node.test),
            "body": _serializar_no_ast(node.body),
            "orelse": _serializar_no_ast(node.orelse),
        }
    if isinstance(node, ast.Call):
        return {
            "tipo": "Call",
            "func": getattr(node.func, "id", "?"),
            "args": [_serializar_no_ast(a) for a in node.args],
        }
    if isinstance(node, ast.Expression):
        return {"tipo": "Expression", "body": _serializar_no_ast(node.body)}
    return {"tipo": tipo}


class TarifaAstEngine:
    """Interpretador AST para cálculo de tarifas rotativas por fração de horas."""

    @staticmethod
    def validar_formula(formula: str) -> tuple[ast.Expression, int, dict[str, Any]]:
        try:
            tree = ast.parse(formula.strip(), mode="eval")
        except SyntaxError as exc:
            raise AstFormulaError(f"Erro de sintaxe Python AST: {exc.msg}") from exc

        validador = _ValidadorSegurancaAst()
        validador.visit(tree)
        return tree, validador.nos_visitados, _serializar_no_ast(tree)

    @classmethod
    def _avaliar_no(cls, node: ast.AST, contexto: dict[str, float]) -> Any:
        if isinstance(node, ast.Expression):
            return cls._avaliar_no(node.body, contexto)
        if isinstance(node, ast.Constant):
            if isinstance(node.value, (int, float)):
                return node.value
            raise AstFormulaError("Apenas constantes numéricas são permitidas.")
        if isinstance(node, ast.Name):
            return contexto[node.id]
        if isinstance(node, ast.UnaryOp):
            op_fn = _OPERADORES_UNARIOS.get(type(node.op))
            if not op_fn:
                raise AstFormulaError(f"Operador unário não suportado: {type(node.op).__name__}")
            return op_fn(cls._avaliar_no(node.operand, contexto))
        if isinstance(node, ast.BinOp):
            op_fn = _OPERADORES_BINARIOS.get(type(node.op))
            if not op_fn:
                raise AstFormulaError(f"Operador binário não suportado: {type(node.op).__name__}")
            esq = cls._avaliar_no(node.left, contexto)
            dir_val = cls._avaliar_no(node.right, contexto)
            return op_fn(esq, dir_val)
        if isinstance(node, ast.Compare):
            esq = cls._avaliar_no(node.left, contexto)
            for op_node, comp_node in zip(node.ops, node.comparators):
                comp_fn = _COMPARADORES.get(type(op_node))
                if not comp_fn:
                    raise AstFormulaError(f"Comparador não suportado: {type(op_node).__name__}")
                dir_val = cls._avaliar_no(comp_node, contexto)
                if not comp_fn(esq, dir_val):
                    return False
                esq = dir_val
            return True
        if isinstance(node, ast.BoolOp):
            if isinstance(node.op, ast.And):
                return all(bool(cls._avaliar_no(v, contexto)) for v in node.values)
            if isinstance(node.op, ast.Or):
                return any(bool(cls._avaliar_no(v, contexto)) for v in node.values)
            raise AstFormulaError("Operador booleano inválido.")
        if isinstance(node, ast.IfExp):
            cond = cls._avaliar_no(node.test, contexto)
            return cls._avaliar_no(node.body if cond else node.orelse, contexto)
        if isinstance(node, ast.Call):
            fn = _FUNCOES_SEGURAS[node.func.id]  # type: ignore[attr-defined]
            args = [cls._avaliar_no(a, contexto) for a in node.args]
            return fn(*args)
        raise AstFormulaError(f"Nó AST não suportado na avaliação: {type(node).__name__}")

    @classmethod
    def calcular(
        cls,
        minutos_permanencia: int,
        tipo_veiculo: TipoVeiculo,
        politica: PoliticaFracaoHora,
        formula_customizada: str | None = None,
    ) -> ResultadoCalculoAst:
        formula = (formula_customizada or politica.formula_ast or DEFAULT_FORMULA_AST).strip()
        tree, nos_total, arvore_ast = cls.validar_formula(formula)

        contexto = {
            "minutos": float(max(0, minutos_permanencia)),
            "tolerancia": float(politica.tolerancia_minutos),
            "fracao": float(politica.fracao_minutos),
            "primeira_hora": politica.valor_primeira_hora.reais,
            "valor_fracao": politica.valor_fracao.reais,
            "teto_diario": politica.teto_diario.reais,
            "multiplicador": tipo_veiculo.multiplicador_tarifa,
        }

        valor_bruto = float(cls._avaliar_no(tree, contexto))
        valor_final = Dinheiro.de_reais(max(0.0, valor_bruto))

        em_tolerancia = minutos_permanencia <= politica.tolerancia_minutos
        fracoes_adicionais = (
            0
            if em_tolerancia or minutos_permanencia <= 60
            else math.ceil((minutos_permanencia - 60) / politica.fracao_minutos)
        )

        if em_tolerancia:
            blocos_label = f"Tolerância gratuita (≤ {politica.tolerancia_minutos} min)"
        elif minutos_permanencia <= 60:
            blocos_label = "1ª hora integral"
        else:
            sufixo = "fração" if fracoes_adicionais == 1 else "frações"
            blocos_label = f"1ª hora + {fracoes_adicionais} {sufixo} de {politica.fracao_minutos} min"

        teto_aplicado = (
            not em_tolerancia
            and valor_final.centavos >= politica.teto_diario.centavos
        )

        return ResultadoCalculoAst(
            valor_final=valor_final,
            minutos_permanencia=minutos_permanencia,
            em_tolerancia=em_tolerancia,
            fracoes_adicionais=fracoes_adicionais,
            blocos_cobrados_label=blocos_label,
            teto_aplicado=teto_aplicado,
            formula_utilizada=formula,
            ast_dump=ast.dump(tree, indent=2),
            ast_nos_total=nos_total,
            arvore_ast=arvore_ast,
        )
