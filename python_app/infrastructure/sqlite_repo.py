"""Repositórios SQLite concretos (DDD Infrastructure) com migração segura e semente."""

from __future__ import annotations

import json
import sqlite3
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional

from python_app.ast_engine.tarifa_ast import DEFAULT_FORMULA_AST, TarifaAstEngine
from python_app.bpmn.workflow import BpmnWorkflowEngine
from python_app.domain.entities import ClienteEstacionamento, EstadiaRotativa, Vaga, gerar_ticket
from python_app.domain.repositories import (
    ClienteRepository,
    EstadiaRepository,
    TarifaRepository,
    VagaRepository,
)
from python_app.domain.value_objects import (
    Dinheiro,
    MetodoPagamento,
    ModalidadeCliente,
    PlacaMercosul,
    PoliticaFracaoHora,
    StatusEstadia,
    TicketEstacionamento,
    TipoVeiculo,
)
from python_app.sos.constituent_systems import (
    AvisoChatbotRecord,
    SBOTAvisosOperacionais,
    SoSEventRecord,
)


class SqlitePersistenceContext(EstadiaRepository, VagaRepository, ClienteRepository, TarifaRepository):
    """Implementa os repositórios DDD, log SoS e central de avisos do Chatbot sobre SQLite."""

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

    @staticmethod
    def _garantir_coluna(conn: sqlite3.Connection, tabela: str, coluna: str, definicao: str) -> None:
        cols = {row[1] for row in conn.execute(f"PRAGMA table_info({tabela})").fetchall()}
        if coluna not in cols:
            conn.execute(f"ALTER TABLE {tabela} ADD COLUMN {coluna} {definicao}")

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
                    placa_atual TEXT,
                    vaga_fixa_cliente_id TEXT,
                    vaga_fixa_cliente_nome TEXT
                );

                CREATE TABLE IF NOT EXISTS clientes (
                    id TEXT PRIMARY KEY,
                    nome TEXT NOT NULL,
                    documento TEXT NOT NULL,
                    telefone TEXT NOT NULL,
                    modalidade TEXT NOT NULL,
                    placas_json TEXT NOT NULL,
                    vaga_fixa_codigo TEXT,
                    mensalidade_centavos INTEGER NOT NULL DEFAULT 0,
                    ativo INTEGER NOT NULL DEFAULT 1,
                    criado_em TEXT NOT NULL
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
                    bpmn_historico_json TEXT NOT NULL,
                    ticket_codigo TEXT,
                    ticket_barras TEXT,
                    cliente_id TEXT,
                    cliente_nome TEXT,
                    eh_vaga_fixa INTEGER NOT NULL DEFAULT 0,
                    alerta_vaga_errada INTEGER NOT NULL DEFAULT 0,
                    motivo_alerta TEXT,
                    motivo_entrada_errada TEXT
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

                CREATE TABLE IF NOT EXISTS avisos_chatbot (
                    id TEXT PRIMARY KEY,
                    nivel TEXT NOT NULL,
                    titulo TEXT NOT NULL,
                    mensagem TEXT NOT NULL,
                    placa TEXT,
                    vaga_codigo TEXT,
                    ticket_codigo TEXT,
                    lido INTEGER NOT NULL DEFAULT 0,
                    timestamp TEXT NOT NULL
                );
                """
            )

            # Migrações seguras caso o banco já exista da versão anterior
            self._garantir_coluna(conn, "vagas", "vaga_fixa_cliente_id", "TEXT")
            self._garantir_coluna(conn, "vagas", "vaga_fixa_cliente_nome", "TEXT")

            self._garantir_coluna(conn, "estadias", "ticket_codigo", "TEXT")
            self._garantir_coluna(conn, "estadias", "ticket_barras", "TEXT")
            self._garantir_coluna(conn, "estadias", "cliente_id", "TEXT")
            self._garantir_coluna(conn, "estadias", "cliente_nome", "TEXT")
            self._garantir_coluna(conn, "estadias", "eh_vaga_fixa", "INTEGER NOT NULL DEFAULT 0")
            self._garantir_coluna(conn, "estadias", "alerta_vaga_errada", "INTEGER NOT NULL DEFAULT 0")
            self._garantir_coluna(conn, "estadias", "motivo_alerta", "TEXT")
            self._garantir_coluna(conn, "estadias", "motivo_entrada_errada", "TEXT")

            # Garante ticket preenchido em registros antigos
            sem_ticket = conn.execute(
                "SELECT id, placa, entrada_em FROM estadias WHERE ticket_codigo IS NULL OR ticket_codigo = ''"
            ).fetchall()
            for r in sem_ticket:
                tkt = gerar_ticket(r["placa"], datetime.fromisoformat(r["entrada_em"]))
                conn.execute(
                    "UPDATE estadias SET ticket_codigo = ?, ticket_barras = ? WHERE id = ?",
                    (tkt.codigo, tkt.codigo_barras, r["id"]),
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

                qtd_clientes = conn.execute("SELECT COUNT(*) FROM clientes").fetchone()[0]
                qtd_estadias = conn.execute("SELECT COUNT(*) FROM estadias").fetchone()[0]
                qtd_avisos = conn.execute("SELECT COUNT(*) FROM avisos_chatbot").fetchone()[0]

            if qtd_clientes == 0:
                clientes_seed = [
                    ClienteEstacionamento(
                        id="cli-fixo-1",
                        nome="Mariana Costa",
                        documento="384.910.220-11",
                        telefone="(11) 99284-1102",
                        modalidade=ModalidadeCliente.MENSALISTA_FIXO,
                        placas=[PlacaMercosul("GHI7E33")],
                        vaga_fixa_codigo="A4",
                        mensalidade=Dinheiro.de_reais(380.0),
                    ),
                    ClienteEstacionamento(
                        id="cli-fixo-2",
                        nome="Carlos Mendes",
                        documento="129.443.870-05",
                        telefone="(11) 98412-7740",
                        modalidade=ModalidadeCliente.MENSALISTA_FIXO,
                        placas=[PlacaMercosul("JKL2M44"), PlacaMercosul("JKL9N01")],
                        vaga_fixa_codigo="B4",
                        mensalidade=Dinheiro.de_reais(420.0),
                    ),
                    ClienteEstacionamento(
                        id="cli-rot-1",
                        nome="Fernanda Lima",
                        documento="512.008.390-44",
                        telefone="(11) 97120-5591",
                        modalidade=ModalidadeCliente.ROTATIVO_CADASTRO,
                        placas=[PlacaMercosul("BRA2E19")],
                        vaga_fixa_codigo=None,
                        mensalidade=Dinheiro(0),
                    ),
                ]
                for cli in clientes_seed:
                    self.salvar(cli)
                    if cli.vaga_fixa_codigo:
                        v = self.buscar_por_codigo(cli.vaga_fixa_codigo)
                        if v and not v.vaga_fixa_cliente_id:
                            v.reservar_para_cliente(cli.id, cli.nome)
                            self.salvar(v)

            if qtd_estadias == 0:
                agora = datetime.now(timezone.utc)
                politica = self.obter_politica_atual()

                exemplos_ativos = [
                    ("BRA2E19", TipoVeiculo.AUTOMOVEL, "A1", 11, False, "cli-rot-1", "Fernanda Lima"),
                    ("FGT8A42", TipoVeiculo.UTILITARIO, "A5", 46, False, None, None),
                    ("MKS4J88", TipoVeiculo.ELETRICO, "A3", 78, False, None, None),
                    ("GHI7E33", TipoVeiculo.AUTOMOVEL, "A4", 125, True, "cli-fixo-1", "Mariana Costa"),
                ]
                for placa_str, tipo, vaga_cod, mins, eh_fixa, cli_id, cli_nome in exemplos_ativos:
                    placa = PlacaMercosul(placa_str)
                    entrada_em = agora - timedelta(minutes=mins)
                    estadia = EstadiaRotativa.registrar_entrada(
                        placa=placa,
                        tipo_veiculo=tipo,
                        vaga_codigo=vaga_cod,
                        entrada_em=entrada_em,
                        cliente_id=cli_id,
                        cliente_nome=cli_nome,
                        eh_vaga_fixa=eh_fixa,
                    )
                    node, trilha = BpmnWorkflowEngine.criar_trilha_entrada(
                        placa.formatada, vaga_cod, estadia.ticket.codigo, eh_vaga_fixa=eh_fixa
                    )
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
                            payload=f"Ticket {estadia.ticket.codigo} · Placa {placa.formatada} na vaga {vaga_cod}.",
                            timestamp=entrada_em.isoformat(),
                        )
                    )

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
                    node, trilha = BpmnWorkflowEngine.criar_trilha_entrada(
                        placa.formatada, vaga_cod, estadia.ticket.codigo
                    )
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
                        estadia.bpmn_historico, vaga_cod, estadia.ticket.codigo
                    )
                    estadia.bpmn_node_atual = node_s
                    estadia.bpmn_historico = trilha_s
                    self.salvar(estadia)

            if qtd_avisos == 0:
                self.registrar_aviso(
                    SBOTAvisosOperacionais.criar_aviso(
                        nivel="INFO",
                        titulo="Monitoramento de Pátio & Tickets Ativo",
                        mensagem="Chatbot de avisos conectado ao barramento SoS. Vagas fixas A4 (Mariana Costa) e B4 (Carlos Mendes) monitoradas.",
                    )
                )
                self.registrar_aviso(
                    SBOTAvisosOperacionais.criar_aviso(
                        nivel="ALERTA",
                        titulo="Tolerância próxima do vencimento",
                        mensagem="Veículo BRA2E19 na vaga A1 está com 11 min (tolerância de 15 min antes de iniciar 1ª hora).",
                        placa="BRA2E19",
                        vaga_codigo="A1",
                    )
                )

    @staticmethod
    def _row_para_estadia(row: sqlite3.Row) -> EstadiaRotativa:
        tkt_cod = row["ticket_codigo"] or f"TK-{row['id'][:6].upper()}"
        tkt_bar = row["ticket_barras"] or "000000000000"
        return EstadiaRotativa(
            id=row["id"],
            placa=PlacaMercosul(row["placa"]),
            tipo_veiculo=TipoVeiculo(row["tipo_veiculo"]),
            vaga_codigo=row["vaga_codigo"],
            status=StatusEstadia(row["status"]),
            entrada_em=datetime.fromisoformat(row["entrada_em"]),
            ticket=TicketEstacionamento(codigo=tkt_cod, codigo_barras=tkt_bar),
            cliente_id=row["cliente_id"],
            cliente_nome=row["cliente_nome"],
            eh_vaga_fixa=bool(row["eh_vaga_fixa"]),
            alerta_vaga_errada=bool(row["alerta_vaga_errada"]),
            motivo_alerta=row["motivo_alerta"],
            motivo_entrada_errada=row["motivo_entrada_errada"],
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

    @staticmethod
    def _row_para_cliente(row: sqlite3.Row) -> ClienteEstacionamento:
        placas_raw = json.loads(row["placas_json"])
        return ClienteEstacionamento(
            id=row["id"],
            nome=row["nome"],
            documento=row["documento"],
            telefone=row["telefone"],
            modalidade=ModalidadeCliente(row["modalidade"]),
            placas=[PlacaMercosul(p) for p in placas_raw],
            vaga_fixa_codigo=row["vaga_fixa_codigo"],
            mensalidade=Dinheiro(row["mensalidade_centavos"]),
            ativo=bool(row["ativo"]),
            criado_em=datetime.fromisoformat(row["criado_em"]),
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
                        bpmn_node_atual, bpmn_historico_json,
                        ticket_codigo, ticket_barras,
                        cliente_id, cliente_nome, eh_vaga_fixa,
                        alerta_vaga_errada, motivo_alerta, motivo_entrada_errada
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        vaga_codigo = excluded.vaga_codigo,
                        status = excluded.status,
                        entrada_em = excluded.entrada_em,
                        pago_em = excluded.pago_em,
                        saida_em = excluded.saida_em,
                        valor_pago_centavos = excluded.valor_pago_centavos,
                        metodo_pagamento = excluded.metodo_pagamento,
                        fracoes_cobradas = excluded.fracoes_cobradas,
                        minutos_cobrados = excluded.minutos_cobrados,
                        bpmn_node_atual = excluded.bpmn_node_atual,
                        bpmn_historico_json = excluded.bpmn_historico_json,
                        alerta_vaga_errada = excluded.alerta_vaga_errada,
                        motivo_alerta = excluded.motivo_alerta,
                        motivo_entrada_errada = excluded.motivo_entrada_errada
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
                        entidade.ticket.codigo,
                        entidade.ticket.codigo_barras,
                        entidade.cliente_id,
                        entidade.cliente_nome,
                        1 if entidade.eh_vaga_fixa else 0,
                        1 if entidade.alerta_vaga_errada else 0,
                        entidade.motivo_alerta,
                        entidade.motivo_entrada_errada,
                    ),
                )
        elif isinstance(entidade, Vaga):
            with self._lock, self._conn() as conn:
                conn.execute(
                    """
                    UPDATE vagas
                    SET ocupada = ?, estadia_atual_id = ?, placa_atual = ?,
                        vaga_fixa_cliente_id = ?, vaga_fixa_cliente_nome = ?
                    WHERE codigo = ?
                    """,
                    (
                        1 if entidade.ocupada else 0,
                        entidade.estadia_atual_id,
                        entidade.placa_atual,
                        entidade.vaga_fixa_cliente_id,
                        entidade.vaga_fixa_cliente_nome,
                        entidade.codigo,
                    ),
                )
        elif isinstance(entidade, ClienteEstacionamento):
            with self._lock, self._conn() as conn:
                conn.execute(
                    """
                    INSERT INTO clientes (
                        id, nome, documento, telefone, modalidade,
                        placas_json, vaga_fixa_codigo, mensalidade_centavos, ativo, criado_em
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        nome = excluded.nome,
                        documento = excluded.documento,
                        telefone = excluded.telefone,
                        modalidade = excluded.modalidade,
                        placas_json = excluded.placas_json,
                        vaga_fixa_codigo = excluded.vaga_fixa_codigo,
                        mensalidade_centavos = excluded.mensalidade_centavos,
                        ativo = excluded.ativo
                    """,
                    (
                        entidade.id,
                        entidade.nome,
                        entidade.documento,
                        entidade.telefone,
                        entidade.modalidade.value,
                        json.dumps([p.codigo for p in entidade.placas]),
                        entidade.vaga_fixa_codigo,
                        entidade.mensalidade.centavos,
                        1 if entidade.ativo else 0,
                        entidade.criado_em.isoformat(),
                    ),
                )

    def buscar_por_id(self, estadia_id: str) -> Optional[EstadiaRotativa]:
        with self._lock, self._conn() as conn:
            row = conn.execute("SELECT * FROM estadias WHERE id = ?", (estadia_id,)).fetchone()
            return self._row_para_estadia(row) if row else None

    def buscar_ativa_por_placa(self, placa: str) -> Optional[EstadiaRotativa]:
        with self._lock, self._conn() as conn:
            row = conn.execute(
                "SELECT * FROM estadias WHERE placa = ? AND status NOT IN (?, ?)",
                (placa, StatusEstadia.FINALIZADO.value, StatusEstadia.ENTRADA_ERRADA.value),
            ).fetchone()
            return self._row_para_estadia(row) if row else None

    def buscar_ativa_por_ticket(self, ticket_codigo: str) -> Optional[EstadiaRotativa]:
        limpo = ticket_codigo.strip().upper()
        with self._lock, self._conn() as conn:
            row = conn.execute(
                "SELECT * FROM estadias WHERE (UPPER(ticket_codigo) = ? OR ticket_barras = ?) AND status NOT IN (?, ?)",
                (limpo, limpo, StatusEstadia.FINALIZADO.value, StatusEstadia.ENTRADA_ERRADA.value),
            ).fetchone()
            return self._row_para_estadia(row) if row else None

    def listar_ativas(self) -> list[EstadiaRotativa]:
        with self._lock, self._conn() as conn:
            rows = conn.execute(
                "SELECT * FROM estadias WHERE status NOT IN (?, ?) ORDER BY entrada_em DESC",
                (StatusEstadia.FINALIZADO.value, StatusEstadia.ENTRADA_ERRADA.value),
            ).fetchall()
            return [self._row_para_estadia(r) for r in rows]

    def listar_finalizadas(self, limite: int = 30) -> list[EstadiaRotativa]:
        with self._lock, self._conn() as conn:
            rows = conn.execute(
                "SELECT * FROM estadias WHERE status IN (?, ?) ORDER BY saida_em DESC LIMIT ?",
                (StatusEstadia.FINALIZADO.value, StatusEstadia.ENTRADA_ERRADA.value, limite),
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
                    vaga_fixa_cliente_id=r["vaga_fixa_cliente_id"],
                    vaga_fixa_cliente_nome=r["vaga_fixa_cliente_nome"],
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
                vaga_fixa_cliente_id=r["vaga_fixa_cliente_id"],
                vaga_fixa_cliente_nome=r["vaga_fixa_cliente_nome"],
            )

    def listar_todos(self) -> list[ClienteEstacionamento]:
        with self._lock, self._conn() as conn:
            rows = conn.execute("SELECT * FROM clientes ORDER BY criado_em DESC").fetchall()
            return [self._row_para_cliente(r) for r in rows]

    def buscar_cliente_por_id(self, cliente_id: str) -> Optional[ClienteEstacionamento]:
        with self._lock, self._conn() as conn:
            row = conn.execute("SELECT * FROM clientes WHERE id = ?", (cliente_id,)).fetchone()
            return self._row_para_cliente(row) if row else None

    def buscar_por_placa(self, placa: str) -> Optional[ClienteEstacionamento]:
        limpa = placa.strip().upper()
        for cliente in self.listar_todos():
            if cliente.ativo and cliente.possui_placa(limpa):
                return cliente
        return None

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

    def registrar_aviso(self, aviso: AvisoChatbotRecord) -> None:
        with self._lock, self._conn() as conn:
            conn.execute(
                """
                INSERT INTO avisos_chatbot (
                    id, nivel, titulo, mensagem, placa, vaga_codigo, ticket_codigo, lido, timestamp
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    aviso.id,
                    aviso.nivel,
                    aviso.titulo,
                    aviso.mensagem,
                    aviso.placa,
                    aviso.vaga_codigo,
                    aviso.ticket_codigo,
                    1 if aviso.lido else 0,
                    aviso.timestamp,
                ),
            )

    def listar_avisos(self, limite: int = 40) -> list[dict[str, Any]]:
        with self._lock, self._conn() as conn:
            rows = conn.execute(
                "SELECT * FROM avisos_chatbot ORDER BY timestamp DESC LIMIT ?",
                (limite,),
            ).fetchall()
            return [
                {
                    "id": r["id"],
                    "nivel": r["nivel"],
                    "titulo": r["titulo"],
                    "mensagem": r["mensagem"],
                    "placa": r["placa"],
                    "vaga_codigo": r["vaga_codigo"],
                    "ticket_codigo": r["ticket_codigo"],
                    "lido": bool(r["lido"]),
                    "timestamp": r["timestamp"],
                }
                for r in rows
            ]

    def marcar_avisos_lidos(self) -> None:
        with self._lock, self._conn() as conn:
            conn.execute("UPDATE avisos_chatbot SET lido = 1 WHERE lido = 0")
