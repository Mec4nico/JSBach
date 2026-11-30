"""In-memory data for the router panel on the local development server."""

from copy import deepcopy
from threading import Lock
from time import time


ACTIVE = {
    "wan": {"port": "enp1s0", "mode": "dhcp", "nat": True},
    "lan": [
        {
            "id": "local",
            "name": "Xarxa local",
            "ports": ["enp2s0"],
            "address": "192.168.10.1/24",
            "dhcp": {"start": "192.168.10.50", "end": "192.168.10.199"},
        },
        {
            "id": "guest",
            "name": "Convidats",
            "ports": ["enp3s0"],
            "vlan": 20,
            "address": "192.168.20.1/24",
        },
    ],
    "dns": [],
    "routes": [],
    "rules": [],
    "forwards": [],
}
LINKS = [
    {
        "ifname": name,
        "flags": ["LOWER_UP"] if address or name == "enp3s0" else [],
        "operstate": "DOWN",
        "addr_info": [{"family": "inet", "local": address, "prefixlen": 24}] if address else [],
    }
    for name, address in (
        ("enp1s0", "192.0.2.46"),
        ("enp2s0", "192.168.10.1"),
        ("enp3s0", ""),
        ("enp4s0", ""),
    )
]


class RouterPreview:
    def __init__(self):
        self.lock = Lock()
        self.active = deepcopy(ACTIVE)
        self.revision = 0
        self.pending = None
        self.deadline = None
        self.events = []

    def _record(self, action):
        self.revision += 1
        self.events.insert(0, {"stamp": int(time()), "actor": "demo", "action": action})
        del self.events[30:]

    def respond(self, request):
        with self.lock:
            if self.deadline and time() >= self.deadline:
                self.pending, self.deadline = None, None
                self._record("expired")
            action = request.get("action")
            if action == "status":
                return self._status()
            if request.get("revision") != self.revision:
                return self._error("Actualitza el panell abans d’aplicar el canvi.")
            if action in {"review", "apply"} and not self.pending:
                candidate = request.get("config")
                if (
                    not isinstance(candidate, dict)
                    or not isinstance(candidate.get("wan"), dict)
                    or not candidate["wan"].get("port")
                    or not candidate.get("lan")
                ):
                    return self._error("Tria una WAN i afegeix almenys una LAN.")
                if action == "review":
                    return {"ok": True, "reviewed": True}
                self.pending, self.deadline = candidate, int(time()) + 120
                self._record("applied")
            elif action in {"confirm", "revert"} and self.pending:
                if action == "confirm":
                    self.active = self.pending
                self.pending, self.deadline = None, None
                self._record("confirmed" if action == "confirm" else "reverted")
            else:
                return self._error("L’acció no és possible en l’estat actual.")
            return self._status()

    @staticmethod
    def _error(message):
        return {"ok": False, "error": message}

    def _status(self):
        return {
            "ok": True,
            "demo": True,
            "revision": self.revision,
            "active": self.active,
            "pending": self.pending,
            "deadline": self.deadline,
            "interfaces": LINKS,
            "routes": [
                {"dst": "default", "gateway": "192.0.2.1", "dev": "enp1s0"},
                {"dst": "192.168.10.0/24", "dev": "enp2s0"},
            ],
            "leases": [
                {"name": "portatil", "address": "192.168.10.51", "mac": "02:00:00:00:00:51", "until": int(time()) + 7200},
                {"name": "estacio", "address": "192.168.10.52", "mac": "02:00:00:00:00:52", "until": int(time()) + 10800},
            ],
            "events": self.events[:],
        }
