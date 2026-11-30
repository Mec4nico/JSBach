"""Serve the project's Bash CGI pages on loopback with a simulated router."""

import argparse
import json
import os
import re
import shutil
import socket
import subprocess
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlencode

from router_preview import RouterPreview


ROOT = Path(__file__).resolve().parents[1] / "cgi-bin"
PANEL = ROOT / "router/web"
PORT = 8080
API = "/jsbach/api"
ASSETS = {
    "/jsbach/": ("index.html", "text/html"),
    "/jsbach/style.css": ("style.css", "text/css"),
    "/jsbach/app.js": ("app.js", "text/javascript"),
}
WAN_PAGE = "/jsbach/wan/wan.cgi"
PAGES = {
    "/jsbach/" + path.relative_to(ROOT).as_posix(): path
    for folder in ("main", "wan")
    for path in (ROOT / folder).glob("*.cgi")
}
WAN_FIELDS = {"comand", "opcio", "mode", "int", "ip", "pe", "dns"}
WAN_VALUE = re.compile(r"[a-zA-Z0-9_.:/-]{0,80}")

# Every CGI call to nc stays in this shell. The preview needs no TCP router service.
MOCK_ROUTER = """\
nc() {
    local ordre
    IFS= read -r ordre
    case "$ordre" in
        prompt) echo 'JSBACH_demo' ;;
        'wan estat') echo 'ACTIVAT (simulat)' ;;
        'wan configurar mostrar parametres') echo 'dhcp demo-wan' ;;
        'wan configurar mostrar interfaces') echo 'demo-wan demo-lan' ;;
        'wan iniciar'|'wan aturar'|'wan configurar guardar '*)
            echo 'Acció simulada. No s’ha modificat la configuració.'
            ;;
        *) return 1 ;;
    esac
}
"""


def bash_executable():
    if os.name != "nt":
        return shutil.which("bash")
    # System32/bash.exe launches WSL. Use Git Bash to run local Windows paths.
    git = shutil.which("git")
    candidates = [
        Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Git/bin/bash.exe",
    ]
    if git:
        candidates.append(Path(git).parent.parent / "bin/bash.exe")
    return next((str(path) for path in candidates if path.is_file()), None)


def wan_query(query):
    if len(query) > 1024:
        raise ValueError("Query too long")
    fields = parse_qs(query, keep_blank_values=True, max_num_fields=len(WAN_FIELDS))
    for name, values in fields.items():
        if name not in WAN_FIELDS or len(values) != 1 or not WAN_VALUE.fullmatch(values[0]):
            raise ValueError("Invalid WAN field")
    return urlencode({name: values[0] for name, values in fields.items()})


class PreviewHandler(BaseHTTPRequestHandler):
    def accepted_host(self):
        if self.headers.get("Host") not in {f"localhost:{PORT}", f"127.0.0.1:{PORT}", f"[::1]:{PORT}"}:
            self.send_error(400, "Use localhost")
            return False
        return True

    def send_data(self, body, content_type):
        self.send_response(200)
        self.send_header("Content-Type", content_type + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def reply_api(self, request):
        self.send_data(json.dumps(self.server.router.respond(request), ensure_ascii=False).encode("utf-8"), "application/json")

    def do_POST(self):
        if not self.accepted_host():
            return
        if self.path != API:
            self.send_error(404)
            return
        if self.headers.get("Content-Type") != "application/json" or self.headers.get("X-JSBach-Request") != "1":
            self.send_error(415)
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 32768:
                raise ValueError
            request = json.loads(self.rfile.read(size))
            if not isinstance(request, dict):
                raise ValueError
        except (ValueError, UnicodeError):
            self.send_error(400)
            return
        self.reply_api(request)

    def do_GET(self):
        if not self.accepted_host():
            return

        path, _, query = self.path.partition("?")
        if path in {"/", "/jsbach"}:
            self.send_response(302)
            self.send_header("Location", "/jsbach/")
            self.end_headers()
            return
        if path == API:
            self.reply_api({"action": "status"})
            return
        if path in ASSETS:
            filename, content_type = ASSETS[path]
            self.send_data((PANEL / filename).read_bytes(), content_type)
            return

        script = PAGES.get(path)
        if script is None:
            self.send_error(404)
            return

        try:
            query = wan_query(query) if path == WAN_PAGE else ""
        except ValueError:
            self.send_error(400, "Invalid WAN query")
            return

        env = dict(os.environ, QUERY_STRING=query, DIR_PROJECTE="JSBach", JSBACH_PREVIEW="1")
        env.pop("BASH_ENV", None)
        try:
            result = subprocess.run(
                [self.server.bash, "--noprofile", "--norc", "-s"],
                input=(MOCK_ROUTER + script.read_text(encoding="utf-8-sig")).encode("utf-8"),
                capture_output=True,
                cwd=script.parent,
                env=env,
                timeout=5,
                check=True,
            )
        except (OSError, subprocess.SubprocessError) as error:
            self.log_error("%s: %s", script.name, error)
            self.send_error(502, "CGI failed")
            return

        headers, separator, body = result.stdout.partition(b"\n\n")
        name, _, value = headers.lower().partition(b":")
        if not separator or name != b"content-type" or value.strip().split(b";", 1)[0] != b"text/html":
            self.send_error(502, "Invalid CGI response")
            return
        self.send_data(body, "text/html")


class IPv6PreviewServer(ThreadingHTTPServer):
    address_family = socket.AF_INET6


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ipv6", action="store_true", help="Listen on IPv6 loopback (::1).")
    args = parser.parse_args()
    bash = bash_executable()
    if not bash:
        raise SystemExit("Install Git for Windows (Git Bash) or Bash on Linux.")
    server_type, address = (IPv6PreviewServer, "::1") if args.ipv6 else (ThreadingHTTPServer, "127.0.0.1")
    with server_type((address, PORT), PreviewHandler) as server:
        server.bash = bash
        server.router = RouterPreview()
        print(f"JSBach, vista prèvia local: http://localhost:{PORT}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
