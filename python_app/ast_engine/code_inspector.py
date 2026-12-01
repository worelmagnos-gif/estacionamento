"""Introspecção AST em tempo real dos módulos Python (DDD, BPMN, SoS, AST)."""

from __future__ import annotations

import ast
from pathlib import Path
from typing import Any


def _camada_por_caminho(rel_path: str) -> str:
    if rel_path.startswith("domain/"):
        return "DDD · Domain"
    if rel_path.startswith("application/"):
        return "DDD · Application"
    if rel_path.startswith("infrastructure/"):
        return "DDD · Infrastructure"
    if rel_path.startswith("interfaces/"):
        return "DDD · Interfaces"
    if rel_path.startswith("bpmn/"):
        return "BPMN 2.0 Engine"
    if rel_path.startswith("sos/"):
        return "SoS · Constituent Systems"
    if rel_path.startswith("ast_engine/"):
        return "AST · Metaprogramação"
    return "Core"


def inspecionar_arquitetura_ast(raiz_pacote: Path | None = None) -> dict[str, Any]:
    """Percorre os arquivos .py do projeto usando `ast.parse()` e extrai sua estrutura real."""

    base = raiz_pacote or Path(__file__).resolve().parent.parent
    modulos: list[dict[str, Any]] = []
    total_classes = 0
    total_funcoes = 0
    total_nos_ast = 0

    for caminho in sorted(base.rglob("*.py")):
        if "__pycache__" in caminho.parts:
            continue
        rel = caminho.relative_to(base).as_posix()
        codigo = caminho.read_text(encoding="utf-8")
        tree = ast.parse(codigo, filename=rel)

        nos_modulo = sum(1 for _ in ast.walk(tree))
        classes: list[dict[str, Any]] = []
        funcoes_modulo: list[str] = []

        for node in tree.body:
            if isinstance(node, ast.ClassDef):
                metodos = [
                    item.name
                    for item in node.body
                    if isinstance(item, (ast.FunctionDef, ast.AsyncFunctionDef))
                ]
                bases = [ast.unparse(b) for b in node.bases] if hasattr(ast, "unparse") else []
                decoradores = [ast.unparse(d) for d in node.decorator_list] if hasattr(ast, "unparse") else []
                classes.append(
                    {
                        "nome": node.name,
                        "linha": node.lineno,
                        "bases": bases,
                        "decoradores": decoradores,
                        "metodos": metodos,
                        "docstring": ast.get_docstring(node) or "",
                    }
                )
                total_classes += 1
                total_funcoes += len(metodos)
            elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                funcoes_modulo.append(node.name)
                total_funcoes += 1

        total_nos_ast += nos_modulo
        modulos.append(
            {
                "arquivo": f"python_app/{rel}",
                "camada": _camada_por_caminho(rel),
                "linhas": len(codigo.splitlines()),
                "nos_ast": nos_modulo,
                "docstring": ast.get_docstring(tree) or "",
                "classes": classes,
                "funcoes": funcoes_modulo,
                "codigo_fonte": codigo,
            }
        )

    return {
        "resumo": {
            "total_modulos": len(modulos),
            "total_classes": total_classes,
            "total_metodos_funcoes": total_funcoes,
            "total_nos_ast": total_nos_ast,
        },
        "modulos": modulos,
    }
