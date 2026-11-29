"""Run the API tests with real SQLAlchemy sessions in a disposable database."""
import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ["INTERNAL_API_SECRET"] = "test-secret"
os.environ["DATABASE_URL"] = "sqlite://"
os.environ.pop("GEMINI_API_KEY", None)


@pytest.fixture
def db_session(monkeypatch):
    from db.database import Base
    from tasks import process_content

    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine)
    sessions = sessionmaker(bind=engine)
    monkeypatch.setattr(process_content, "SessionLocal", sessions)
    yield sessions
    engine.dispose()


@pytest.fixture
def client(db_session):
    from db.database import get_db
    from main import app

    def override_db():
        with db_session() as db:
            yield db

    app.dependency_overrides[get_db] = override_db
    with TestClient(app, headers={"Authorization": "Bearer test-secret"}) as test_client:
        yield test_client
    app.dependency_overrides.clear()
