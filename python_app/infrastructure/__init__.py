"""Camada Infrastructure (DDD): Persistência SQLite e adaptadores de sistema."""

from .sqlite_repo import SqlitePersistenceContext

__all__ = ["SqlitePersistenceContext"]
