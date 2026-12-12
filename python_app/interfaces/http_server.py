"""Servidor HTTP REST em Python (ThreadingHTTPServer) para o Sistema de Estacionamento."""

from __future__ import annotations

import json
import os
import re
import threading
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any
from urllib.parse import parse_qs, urlparse

from python_app.application.services import EstacionamentoApplicationService
from python_app.ast_engine.code_inspector import inspecionar_arquitetura_ast
from python_app.infrastructure.sqlite_repo import SqlitePersistenceContext


_CONTEXTO = SqlitePersistenceContext()
_SERVICO = EstacionamentoApplicationService(
    estadia_repo=_CONTEXTO,
    vaga_repo=_CONTEXTO,
    cliente_repo=_CONTEXTO,
    tarifa_repo=_CONTEXTO,
    sos_event_logger=_CONTEXTO,
)


class EstacionamentoHttpHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: Any) -> None:
        return

    def _enviar_json(self, status: int, payload: Any) -> None:
        corpo = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(corpo)))
        self.end_headers()
        self.wfile.write(corpo)

    def _ler_json(self) -> dict[str, Any]:
        tamanho = int(self.headers.get("Content-Length", "0"))
        if tamanho <= 0:
            return {}
        bruto = self.rfile.read(tamanho).decode("utf-8")
        return json.loads(bruto) if bruto else {}

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        try:
            if path == "/health":
                self._enviar_json(HTTPStatus.OK, {"status": "ok", "runtime": "python-3.11"})
                return
            if path == "/dashboard":
                self._enviar_json(HTTPStatus.OK, _SERVICO.obter_dashboard())
                return
            if path == "/tarifa":
                dash = _SERVICO.obter_dashboard()
                self._enviar_json(HTTPStatus.OK, dash["tarifa"])
                return
            if path == "/arquitetura/ast":
                self._enviar_json(HTTPStatus.OK, inspecionar_arquitetura_ast())
                return
            if path == "/estadias/buscar":
                qs = parse_qs(parsed.query)
                codigo = (qs.get("codigo") or [""])[0]
                self._enviar_json(HTTPStatus.OK, _SERVICO.buscar_por_ticket_ou_placa(codigo))
                return

            m_cotacao = re.match(r"^/estadias/([^/]+)/cotacao$", path)
            if m_cotacao:
                self._enviar_json(HTTPStatus.OK, _SERVICO.cotar_estadia(m_cotacao.group(1)))
                return

            self._enviar_json(HTTPStatus.NOT_FOUND, {"erro": "Rota Python não encontrada."})
        except ValueError as exc:
            self._enviar_json(HTTPStatus.BAD_REQUEST, {"erro": str(exc)})
        except Exception as exc:
            self._enviar_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"erro": f"Erro interno: {exc}"})

    def do_POST(self) -> None:
        path = urlparse(self.path).path
        try:
            body = self._ler_json()

            if path == "/estadias/entrada":
                res = _SERVICO.registrar_entrada(
                    placa_raw=str(body.get("placa", "")),
                    tipo_veiculo_raw=str(body.get("tipo_veiculo", "AUTOMOVEL")),
                    vaga_codigo=body.get("vaga_codigo") or None,
                    minutos_retroativos=int(body.get("minutos_retroativos", 0)),
                )
                self._enviar_json(HTTPStatus.CREATED, res)
                return

            if path == "/clientes":
                res = _SERVICO.cadastrar_cliente(
                    nome=str(body.get("nome", "")),
                    documento=str(body.get("documento", "")),
                    telefone=str(body.get("telefone", "")),
                    modalidade_raw=str(body.get("modalidade", "MENSALISTA_FIXO")),
                    placas_raw=body.get("placas", []),
                    vaga_fixa_codigo=body.get("vaga_fixa_codigo") or None,
                    mensalidade_reais=float(body.get("mensalidade_reais", 0)),
                )
                self._enviar_json(HTTPStatus.CREATED, res)
                return

            if path == "/avisos/lidos":
                _SERVICO.marcar_avisos_lidos()
                self._enviar_json(HTTPStatus.OK, {"ok": True})
                return

            if path == "/avisos":
                res = _SERVICO.emitir_aviso_operador(
                    nivel=str(body.get("nivel", "ALERTA")),
                    titulo=str(body.get("titulo", "")),
                    mensagem=str(body.get("mensagem", "")),
                    placa=body.get("placa"),
                    vaga_codigo=body.get("vaga_codigo"),
                )
                self._enviar_json(HTTPStatus.CREATED, res)
                return

            if path == "/ast/avaliar":
                res = _SERVICO.avaliar_ast_simulacao(
                    minutos=int(body.get("minutos", 0)),
                    tipo_veiculo_raw=str(body.get("tipo_veiculo", "AUTOMOVEL")),
                    formula_customizada=body.get("formula_ast"),
                )
                self._enviar_json(HTTPStatus.OK, res)
                return

            if path == "/sistema/reset":
                res = _SERVICO.resetar_sistema_diario()
                self._enviar_json(HTTPStatus.OK, res)
                return

            m_simular = re.match(r"^/estadias/([^/]+)/simular-tempo$", path)
            if m_simular:
                res = _SERVICO.simular_tempo(
                    estadia_id=m_simular.group(1),
                    adicionar_minutos=int(body.get("adicionar_minutos", 15)),
                )
                self._enviar_json(HTTPStatus.OK, res)
                return

            m_pagar = re.match(r"^/estadias/([^/]+)/pagamento$", path)
            if m_pagar:
                res = _SERVICO.efetuar_pagamento(
                    estadia_id=m_pagar.group(1),
                    metodo_raw=str(body.get("metodo_pagamento", "PIX")),
                )
                self._enviar_json(HTTPStatus.OK, res)
                return

            m_saida = re.match(r"^/estadias/([^/]+)/saida$", path)
            if m_saida:
                res = _SERVICO.liberar_saida(estadia_id=m_saida.group(1))
                self._enviar_json(HTTPStatus.OK, res)
                return

            m_errada = re.match(r"^/estadias/([^/]+)/entrada-errada$", path)
            if m_errada:
                res = _SERVICO.registrar_entrada_errada(
                    estadia_id=m_errada.group(1),
                    motivo=str(body.get("motivo", "Veículo entrou na pista ou vaga errada")),
                )
                self._enviar_json(HTTPStatus.OK, res)
                return

            m_realocar = re.match(r"^/estadias/([^/]+)/realocar-vaga$", path)
            if m_realocar:
                res = _SERVICO.realocar_vaga(
                    estadia_id=m_realocar.group(1),
                    nova_vaga_codigo=str(body.get("nova_vaga_codigo", "")),
                )
                self._enviar_json(HTTPStatus.OK, res)
                return

            self._enviar_json(HTTPStatus.NOT_FOUND, {"erro": "Rota POST não encontrada."})
        except ValueError as exc:
            self._enviar_json(HTTPStatus.BAD_REQUEST, {"erro": str(exc)})
        except Exception as exc:
            self._enviar_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"erro": f"Erro interno: {exc}"})

    def do_PUT(self) -> None:
        path = urlparse(self.path).path
        try:
            body = self._ler_json()
            if path == "/tarifa":
                res = _SERVICO.atualizar_politica_tarifa(
                    tolerancia_minutos=int(body.get("tolerancia_minutos", 15)),
                    fracao_minutos=int(body.get("fracao_minutos", 15)),
                    valor_primeira_hora_reais=float(body.get("valor_primeira_hora_reais", 12.0)),
                    valor_fracao_reais=float(body.get("valor_fracao_reais", 3.5)),
                    teto_diario_reais=float(body.get("teto_diario_reais", 60.0)),
                    formula_ast=str(body.get("formula_ast", "")),
                )
                self._enviar_json(HTTPStatus.OK, res)
                return

            self._enviar_json(HTTPStatus.NOT_FOUND, {"erro": "Rota PUT não encontrada."})
        except ValueError as exc:
            self._enviar_json(HTTPStatus.BAD_REQUEST, {"erro": str(exc)})
        except Exception as exc:
            self._enviar_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"erro": f"Erro interno: {exc}"})


def _iniciar_agendador_reset(stop_event: threading.Event) -> None:
    def _loop() -> None:
        while not stop_event.wait(15.0):
            try:
                _SERVICO.verificar_reset_diario()
            except Exception:
                pass

    t = threading.Thread(target=_loop, name="reset-diario-2359", daemon=True)
    t.start()


def main() -> None:
    host = os.environ.get("PYTHON_API_HOST", "127.0.0.1")
    port = int(os.environ.get("PYTHON_API_PORT", "8001"))
    stop_event = threading.Event()
    _iniciar_agendador_reset(stop_event)
    server = ThreadingHTTPServer((host, port), EstacionamentoHttpHandler)
    print(f"Python DDD/BPMN/SoS/AST Parking Engine listening on http://{host}:{port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        stop_event.set()
        server.server_close()


if __name__ == "__main__":
    main()
