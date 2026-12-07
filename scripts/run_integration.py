"""Launch a separate local server with a temporary SQLite DB, then run HTTP tests."""
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
from urllib.request import urlopen
from smoke_test import run

ROOT = Path(__file__).resolve().parents[1]


def main():
    with socket.socket() as listener:
        listener.bind(('127.0.0.1', 0))
        port = listener.getsockname()[1]
    url = f'http://127.0.0.1:{port}'
    with tempfile.TemporaryDirectory(prefix='glofnet-integration-') as tmp:
        env = {**os.environ, 'GLOFNET_EVENTS_DB': str(Path(tmp) / 'events.sqlite3')}
        log_path = Path(tmp) / 'server.log'
        with log_path.open('w', encoding='utf-8') as log:
            server = subprocess.Popen([sys.executable, '-m', 'uvicorn', 'dashboard.backend.main:app',
                                       '--host', '127.0.0.1', '--port', str(port)],
                                      cwd=ROOT, env=env, stdout=log, stderr=subprocess.STDOUT)
            try:
                deadline = time.monotonic() + 90
                while time.monotonic() < deadline:
                    if server.poll() is not None:
                        raise RuntimeError('Test server exited during startup')
                    try:
                        with urlopen(url + '/docs', timeout=2):
                            break
                    except OSError:
                        time.sleep(.5)
                else:
                    raise RuntimeError('Test server did not become ready')
                run(url, exercise_events=True)
            except Exception:
                log.flush()
                print(log_path.read_text(encoding='utf-8', errors='replace'), file=sys.stderr)
                raise
            finally:
                server.terminate()
                try:
                    server.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    server.kill()
                    server.wait()


if __name__ == '__main__':
    main()
