"""Repositórios SQLite concretos (DDD Infrastructure) e semente inicial do pátio."""

from __future__ import annotations

import json
import sqlite3
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional

from python_app.ast_engine.tarifa_ast import DEFAULT_FORMULA_AST, TarifaAstEngine
from python_app.bpmn.workflow import BpmnWorkflowEngine
from python_app.domain.entities import EstadiaRotativa, Vaga
from python_app.domain.repositories import EstadiaRepository, TarifaRepository, VagaRepository
from python_app.domain.value_objects import (
    Dinheiro,
    MetodoPagamento,
    PlacaMercosul,
    PoliticaFracaoHora,
    StatusEstadia,
    TipoVeiculo,
)
from python_app.sos.constituent_systems import SoSEventRecord


class SqlitePersistenceContext(EstadiaRepository, VagaRepository, TarifaRepository):
    """Implementa os repositórios DDD e o log de eventos SoS sobre SQLite."""

    def __init__(self, db_path: str | Path | None = None) -> None:
        base_dir = Path(__file__).resolve().parent.parent.parent / "data"
        base_dir.mkdir(parents=True, exist_ok=True)
        self.db_path = str(db_path or (base_dir / "estacionamento.db"))
        self._lock = threading.RLock()
        self._inicializar_schema()
        self._semear_se_vazio()

    def _conn(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        return conn

    def _inicializar_schema(self) -> None:
        with self._lock, self._conn() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS vagas (
                    codigo TEXT PRIMARY KEY,
                    setor TEXT NOT NULL,
                    tipo_preferencial TEXT NOT NULL,
                    ocupada INTEGER NOT NULL DEFAULT 0,
                    estadia_atual_id TEXT,
                    placa_atual TEXT
                );

                CREATE TABLE IF NOT EXISTS estadias (
                    id TEXT PRIMARY KEY,
                    placa TEXT NOT NULL,
                    tipo_veiculo TEXT NOT NULL,
                    vaga_codigo TEXT NOT NULL,
                    status TEXT NOT NULL,
                    entrada_em TEXT NOT NULL,
                    pago_em TEXT,
                    saida_em TEXT,
                    valor_pago_centavos INTEGER,
                    metodo_pagamento TEXT,
                    fracoes_cobradas INTEGER NOT NULL DEFAULT 0,
                    minutos_cobrados INTEGER NOT NULL DEFAULT 0,
                    bpmn_node_atual TEXT NOT NULL,
                    bpmn_historico_json TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS tarifa_politica (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    tolerancia_minutos INTEGER NOT NULL,
                    fracao_minutos INTEGER NOT NULL,
                    valor_primeira_hora_centavos INTEGER NOT NULL,
                    valor_fracao_centavos INTEGER NOT NULL,
                    teto_diario_centavos INTEGER NOT NULL,
                    formula_ast TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS sos_eventos (
                    id TEXT PRIMARY KEY,
                    sistema_origem TEXT NOT NULL,
                    sistema_destino TEXT NOT NULL,
                    tipo_evento TEXT NOT NULL,
                    payload TEXT NOT NULL,
                    timestamp TEXT NOT NULL
                );
                """
            )

    def _semear_se_vazio(self) -> None:
        with self._lock:
            with self._conn() as conn:
                qtd_tarifa = conn.execute("SELECT COUNT(*) FROM tarifa_politica").fetchone()[0]
                if qtd_tarifa == 0:
                    conn.execute(
                        """
                        INSERT INTO tarifa_politica (
                            id, tolerancia_minutos, fracao_minutos,
                            valor_primeira_hora_centavos, valor_fracao_centavos,
                            teto_diario_centavos, formula_ast
                        ) VALUES (1, 15, 15, 1200, 350, 6000, ?)
                        """,
                        (DEFAULT_FORMULA_AST,),
                    )

                qtd_vagas = conn.execute("SELECT COUNT(*) FROM vagas").fetchone()[0]
                if qtd_vagas == 0:
                    vagas_iniciais = [
                        ("A1", "Setor A · Coberto", "AUTOMOVEL"),
                        ("A2", "Setor A · Coberto", "AUTOMOVEL"),
                        ("A3", "Setor A · Coberto", "ELETRICO"),
                        ("A4", "Setor A · Coberto", "AUTOMOVEL"),
                        ("A5", "Setor A · Coberto", "UTILITARIO"),
                        ("A6", "Setor A · Coberto", "AUTOMOVEL"),
                        ("B1", "Setor B · Rotativo", "AUTOMOVEL"),
                        ("B2", "Setor B · Rotativo", "AUTOMOVEL"),
                        ("B3", "Setor B · Rotativo", "UTILITARIO"),
                        ("B4", "Setor B · Rotativo", "AUTOMOVEL"),
                        ("B5", "Setor B · Motos", "MOTOCICLETA"),
                        ("B6", "Setor B · Motos", "MOTOCICLETA"),
                    ]
                    conn.executemany(
                        "INSERT INTO vagas (codigo, setor, tipo_preferencial, ocupada) VALUES (?, ?, ?, 0)",
                        vagas_iniciais,
                    )

                qtd_estadias = conn.execute("SELECT COUNT(*) FROM estadias").fetchone()[0]

            if qtd_estadias == 0:
                agora = datetime.now(timezone.utc)
                politica = self.obter_politica_atual()

                # Veículos ativos em diferentes faixas de fração de horas
                exemplos_ativos = [
                    ("BRA2E19", TipoVeiculo.AUTOMOVEL, "A1", 11),
                    ("FGT8A42", TipoVeiculo.UTILITARIO, "A5", 46),
                    ("MKS4J88", TipoVeiculo.ELETRICO, "A3", 78),
                    ("PQR9C15", TipoVeiculo.AUTOMOVEL, "B1", 134),
                ]
                for placa_str, tipo, vaga_cod, mins in exemplos_ativos:
                    placa = PlacaMercosul(placa_str)
                    estadia = EstadiaRotativa.registrar_entrada(
                        placa=placa,
                        tipo_veiculo=tipo,
                        vaga_codigo=vaga_cod,
                        entrada_em=agora - timedelta(minutes=mins),
                    )
                    node, trilha = BpmnWorkflowEngine.criar_trilha_entrada(placa.formatada, vaga_cod)
                    estadia.bpmn_node_atual = node
                    estadia.bpmn_historico = trilha
                    self.salvar(estadia)
                    vaga = self.buscar_por_codigo(vaga_cod)
                    if vaga:
                        vaga.ocupar(estadia.id, placa.codigo)
                        self.salvar(vaga)
                    self.registrar_evento_sos(
                        SoSEventRecord(
                            id=f"seed-{placa.codigo}",
                            sistema_origem="SLPR",
                            sistema_destino="SCV",
                            tipo_evento="PlacaValidadaParaEntrada",
                            payload=f"Placa {placa.formatada} ({tipo.rotulo_pt}) estacionada na vaga {vaga_cod}.",
                            timestamp=(agora - timedelta(minutes=mins)).isoformat(),
                        )
                    )

                # Histórico recente de saídas rotativas concluídas
                exemplos_concluidos = [
                    ("KLM3B70", TipoVeiculo.AUTOMOVEL, "A2", 95, MetodoPagamento.PIX),
                    ("XYZ5D11", TipoVeiculo.MOTOCICLETA, "B5", 52, MetodoPagamento.CARTAO_DEBITO),
                ]
                for idx, (placa_str, tipo, vaga_cod, mins, metodo) in enumerate(exemplos_concluidos):
                    placa = PlacaMercosul(placa_str)
                    entrada = agora - timedelta(minutes=mins + 35 + idx * 20)
                    estadia = EstadiaRotativa.registrar_entrada(
                        placa=placa,
                        tipo_veiculo=tipo,
                        vaga_codigo=vaga_cod,
                        entrada_em=entrada,
                    )
                    node, trilha = BpmnWorkflowEngine.criar_trilha_entrada(placa.formatada, vaga_cod)
                    estadia.bpmn_node_atual = node
                    estadia.bpmn_historico = trilha
                    calc = TarifaAstEngine.calcular(mins, tipo, politica)
                    pago_em = entrada + timedelta(minutes=mins)
                    estadia.confirmar_pagamento(
                        valor=calc.valor_final,
                        metodo=metodo,
                        minutos_cobrados=mins,
                        fracoes_cobradas=calc.fracoes_adicionais,
                        instante=pago_em,
                    )
                    node_p, trilha_p = BpmnWorkflowEngine.registrar_transicao_pagamento(
                        estadia.bpmn_historico,
                        calc.em_tolerancia,
                        calc.valor_final.formatado_brl,
                        metodo.value,
                    )
                    estadia.bpmn_node_atual = node_p
                    estadia.bpmn_historico = trilha_p
                    estadia.liberar_saida(instante=pago_em + timedelta(minutes=3))
                    node_s, trilha_s = BpmnWorkflowEngine.registrar_transicao_saida(
                        estadia.bpmn_historico, vaga_cod
                    )
                    estadia.bpmn_node_atual = node_s
                    estadia.bpmn_historico = trilha_s
                    self.salvar(estadia)
                    self.registrar_evento_sos(
                        SoSEventRecord(
                            id=f"seed-pay-{placa.codigo}",
                            sistema_origem="SPR",
                            sistema_destino="SCV",
                            tipo_evento="PagamentoAutorizado",
                            payload=f"{placa.formatada}: {calc.blocos_cobrados_label} = {calc.valor_final.formatado_brl} ({metodo.value}).",
                            timestamp=pago_em.isoformat(),
                        )
                    )

    @staticmethod
    def _row_para_estadia(row: sqlite3.Row) -> EstadiaRotativa:
        return EstadiaRotativa(
            id=row["id"],
            placa=PlacaMercosul(row["placa"]),
            tipo_veiculo=TipoVeiculo(row["tipo_veiculo"]),
            vaga_codigo=row["vaga_codigo"],
            status=StatusEstadia(row["status"]),
            entrada_em=datetime.fromisoformat(row["entrada_em"]),
            pago_em=datetime.fromisoformat(row["pago_em"]) if row["pago_em"] else None,
            saida_em=datetime.fromisoformat(row["saida_em"]) if row["saida_em"] else None,
            valor_pago=(
                Dinheiro(row["valor_pago_centavos"])
                if row["valor_pago_centavos"] is not None
                else None
            ),
            metodo_pagamento=(
                MetodoPagamento(row["metodo_pagamento"])
                if row["metodo_pagamento"]
                else None
            ),
            fracoes_cobradas=row["fracoes_cobradas"],
            minutos_cobrados=row["minutos_cobrados"],
            bpmn_node_atual=row["bpmn_node_atual"],
            bpmn_historico=json.loads(row["bpmn_historico_json"]),
        )

    def salvar(self, entidade: Any) -> None:
        if isinstance(entidade, EstadiaRotativa):
            with self._lock, self._conn() as conn:
                conn.execute(
                    """
                    INSERT INTO estadias (
                        id, placa, tipo_veiculo, vaga_codigo, status,
                        entrada_em, pago_em, saida_em,
                        valor_pago_centavos, metodo_pagamento,
                        fracoes_cobradas, minutos_cobrados,
                        bpmn_node_atual, bpmn_historico_json
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        status = excluded.status,
                        entrada_em = excluded.entrada_em,
                        pago_em = excluded.pago_em,
                        saida_em = excluded.saida_em,
                        valor_pago_centavos = excluded.valor_pago_centavos,
                        metodo_pagamento = excluded.metodo_pagamento,
                        fracoes_cobradas = excluded.fracoes_cobradas,
                        minutos_cobrados = excluded.minutos_cobrados,
                        bpmn_node_atual = excluded.bpmn_node_atual,
                        bpmn_historico_json = excluded.bpmn_historico_json
                    """,
                    (
                        entidade.id,
                        entidade.placa.codigo,
                        entidade.tipo_veiculo.value,
                        entidade.vaga_codigo,
                        entidade.status.value,
                        entidade.entrada_em.isoformat(),
                        entidade.pago_em.isoformat() if entidade.pago_em else None,
                        entidade.saida_em.isoformat() if entidade.saida_em else None,
                        entidade.valor_pago.centavos if entidade.valor_pago is not None else None,
                        entidade.metodo_pagamento.value if entidade.metodo_pagamento else None,
                        entidade.fracoes_cobradas,
                        entidade.minutos_cobrados,
                        entidade.bpmn_node_atual,
                        json.dumps(entidade.bpmn_historico, ensure_ascii=False),
                    ),
                )
        elif isinstance(entidade, Vaga):
            with self._lock, self._conn() as conn:
                conn.execute(
                    """
                    UPDATE vagas
                    SET ocupada = ?, estadia_atual_id = ?, placa_atual = ?
                    WHERE codigo = ?
                    """,
                    (
                        1 if entidade.ocupada else 0,
                        entidade.estadia_atual_id,
                        entidade.placa_atual,
                        entidade.codigo,
                    ),
                )

    def buscar_por_id(self, estadia_id: str) -> Optional[EstadiaRotativa]:
        with self._lock, self._conn() as conn:
            row = conn.execute("SELECT * FROM estadias WHERE id = ?", (estadia_id,)).fetchone()
            return self._row_para_estadia(row) if row else None

    def buscar_ativa_por_placa(self, placa: str) -> Optional[EstadiaRotativa]:
        with self._lock, self._conn() as conn:
            row = conn.execute(
                "SELECT * FROM estadias WHERE placa = ? AND status != ?",
                (placa, StatusEstadia.FINALIZADO.value),
            ).fetchone()
            return self._row_para_estadia(row) if row else None

    def listar_ativas(self) -> list[EstadiaRotativa]:
        with self._lock, self._conn() as conn:
            rows = conn.execute(
                "SELECT * FROM estadias WHERE status != ? ORDER BY entrada_em DESC",
                (StatusEstadia.FINALIZADO.value,),
            ).fetchall()
            return [self._row_para_estadia(r) for r in rows]

    def listar_finalizadas(self, limite: int = 30) -> list[EstadiaRotativa]:
        with self._lock, self._conn() as conn:
            rows = conn.execute(
                "SELECT * FROM estadias WHERE status = ? ORDER BY saida_em DESC LIMIT ?",
                (StatusEstadia.FINALIZADO.value, limite),
            ).fetchall()
            return [self._row_para_estadia(r) for r in rows]

    def listar_todas(self) -> list[Vaga]:
        with self._lock, self._conn() as conn:
            rows = conn.execute("SELECT * FROM vagas ORDER BY codigo ASC").fetchall()
            return [
                Vaga(
                    codigo=r["codigo"],
                    setor=r["setor"],
                    tipo_preferencial=r["tipo_preferencial"],
                    ocupada=bool(r["ocupada"]),
                    estadia_atual_id=r["estadia_atual_id"],
                    placa_atual=r["placa_atual"],
                )
                for r in rows
            ]

    def buscar_por_codigo(self, codigo: str) -> Optional[Vaga]:
        with self._lock, self._conn() as conn:
            r = conn.execute("SELECT * FROM vagas WHERE codigo = ?", (codigo,)).fetchone()
            if not r:
                return None
            return Vaga(
                codigo=r["codigo"],
                setor=r["setor"],
                tipo_preferencial=r["tipo_preferencial"],
                ocupada=bool(r["ocupada"]),
                estadia_atual_id=r["estadia_atual_id"],
                placa_atual=r["placa_atual"],
            )

    def obter_politica_atual(self) -> PoliticaFracaoHora:
        with self._lock, self._conn() as conn:
            r = conn.execute("SELECT * FROM tarifa_politica WHERE id = 1").fetchone()
            return PoliticaFracaoHora(
                tolerancia_minutos=r["tolerancia_minutos"],
                fracao_minutos=r["fracao_minutos"],
                valor_primeira_hora=Dinheiro(r["valor_primeira_hora_centavos"]),
                valor_fracao=Dinheiro(r["valor_fracao_centavos"]),
                teto_diario=Dinheiro(r["teto_diario_centavos"]),
                formula_ast=r["formula_ast"],
            )

    def salvar_politica(self, politica: PoliticaFracaoHora) -> None:
        with self._lock, self._conn() as conn:
            conn.execute(
                """
                UPDATE tarifa_politica SET
                    tolerancia_minutos = ?,
                    fracao_minutos = ?,
                    valor_primeira_hora_centavos = ?,
                    valor_fracao_centavos = ?,
                    teto_diario_centavos = ?,
                    formula_ast = ?
                WHERE id = 1
                """,
                (
                    politica.tolerancia_minutos,
                    politica.fracao_minutos,
                    politica.valor_primeira_hora.centavos,
                    politica.valor_fracao.centavos,
                    politica.teto_diario.centavos,
                    politica.formula_ast,
                ),
            )

    def registrar_evento_sos(self, evento: SoSEventRecord) -> None:
        with self._lock, self._conn() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO sos_eventos (
                    id, sistema_origem, sistema_destino, tipo_evento, payload, timestamp
                ) VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    evento.id,
                    evento.sistema_origem,
                    evento.sistema_destino,
                    evento.tipo_evento,
                    evento.payload,
                    evento.timestamp,
                ),
            )

    def listar_eventos_sos(self, limite: int = 30) -> list[dict[str, Any]]:
        with self._lock, self._conn() as conn:
            rows = conn.execute(
                "SELECT * FROM sos_eventos ORDER BY timestamp DESC LIMIT ?",
                (limite,),
            ).fetchall()
            return [dict(r) for r in rows]
