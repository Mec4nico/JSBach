"use strict";

const get = (id) => document.getElementById(id);
const selectAll = (selector, root = document) => [...root.querySelectorAll(selector)];
const split = (value) => value.split(",").map((part) => part.trim()).filter(Boolean);
const fieldValue = (root, field) => root.querySelector('[data-field="' + field + '"]').value.trim();
const controls = {
  rules: [["source", "LAN origen", "zone"], ["target", "LAN destinació", "zone"], ["protocol", "Protocol", "any"], ["port", "Port", "number"]],
  forwards: [["protocol", "Protocol", "protocol"], ["external", "Port extern", "number"], ["target", "IP de destinació", "text"], ["port", "Port intern", "number"]],
  routes: [["network", "Xarxa de destinació", "text"], ["via", "Passarel·la", "text"], ["zone", "LAN de sortida", "zone"]],
};
const eventNames = { applied: "Aplicació provisional", confirmed: "Canvi confirmat", reverted: "Canvi revertit", expired: "Reversió automàtica", apply_failed: "Aplicació fallida", reset: "Configuració desactivada" };
let status;
let planned;
let busy = false;
let editRevision;
let dirty = false;

function notice(message, error = false) {
  get("notice").textContent = message;
  get("notice").toggleAttribute("data-error", error);
  get("notice").hidden = !message;
}

function setView(view, updateHash = true) {
  if (!selectAll("[data-page]").some((page) => page.dataset.page === view)) view = "overview";
  selectAll("[data-page]").forEach((page) => { page.hidden = page.dataset.page !== view; });
  selectAll(".nav-item").forEach((item) => {
    if (item.dataset.view === view) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  });
  if (updateHash && location.hash !== "#" + view) history.pushState({}, "", "#" + view);
  if (view === "policy") updateZoneOptions();
  window.scrollTo(0, 0);
}

async function request(action = "status", config, revision = status?.revision) {
  const options = action === "status" ? {} : {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-JSBach-Request": "1" },
    body: JSON.stringify({ action, revision, config }),
  };
  const response = await fetch("api", { cache: "no-store", ...options });
  if (response.status === 401) throw new Error("Cal iniciar sessió al panell.");
  const data = await response.json();
  if (!response.ok || !data.ok) throw new Error(data.error || "El router no ha respost.");
  return data;
}

function table(id, rows, columns, empty) {
  const body = get(id);
  body.replaceChildren();
  if (!rows.length) {
    const cell = body.insertRow().insertCell();
    cell.colSpan = columns;
    cell.className = "empty";
    cell.textContent = empty;
    return;
  }
  for (const values of rows) {
    const row = body.insertRow();
    for (const value of values) row.insertCell().textContent = value ?? "—";
  }
}

function portChoices() {
  return (status?.interfaces ?? []).filter((item) => item.ifname !== "lo" && !item.ifname.startsWith("jsb-"));
}

function option(value, label = value) {
  return new Option(label, value);
}

function setSelected(select, value) {
  if (value && ![...select.options].some((item) => item.value === value)) {
    select.add(option(value, value + " · no disponible"));
  }
  select.value = value;
}

function renderStatus() {
  const current = status.pending ?? status.active;
  const ports = portChoices();
  get("service-state").textContent = status.demo ? "Simulació" : "Connectat";
  delete get("service-state").dataset.state;
  get("side-mode").textContent = status.demo ? "Vista prèvia local" : "Servei del router connectat";
  get("hero-summary").textContent = current
    ? "WAN " + current.wan.port + " · " + current.lan.length + " xarxes locals"
    : "Connecta les interfícies WAN i LAN per començar.";
  get("count-networks").textContent = current?.lan.length ?? 0;
  get("count-interfaces").textContent = ports.length;
  get("count-leases").textContent = status.leases.length;
  const wan = get("wan-port");
  const selected = wan.value;
  wan.replaceChildren(option("", "Tria la WAN"), ...ports.map((item) => option(item.ifname)));
  setSelected(wan, selected);
  get("interface-names").replaceChildren(...ports.map((item) => option(item.ifname)));
  table("interfaces", ports.map((item) => [
    item.ifname,
    current?.wan.port === item.ifname ? "WAN" : current?.lan.filter((lan) => lan.ports.includes(item.ifname)).map((lan) => lan.name).join(", ") || "Disponible",
    (item.addr_info ?? []).filter((address) => address.family === "inet").map((address) => address.local + "/" + address.prefixlen).join(", ") || "—",
    item.flags?.includes("LOWER_UP") ? "Actiu" : item.operstate === "DOWN" ? "Sense enllaç" : item.operstate || "—",
  ]), 4, "No s’han trobat interfícies.");
  table("leases", status.leases.map((lease) => [
    lease.name === "*" ? "—" : lease.name, lease.address, lease.mac,
    lease.until ? new Date(lease.until * 1000).toLocaleString() : "Sense caducitat",
  ]), 4, "Encara no hi ha concessions DHCP.");
  table("live-routes", status.routes.map((route) => [route.dst, route.gateway, route.dev]), 3, "Sense rutes IPv4.");
  table("events", status.events.map((event) => [
    new Date(event.stamp * 1000).toLocaleString(), event.actor, eventNames[event.action] || event.action,
  ]), 3, "Encara no hi ha canvis registrats.");
  updateDeadline();
}

function syncLanFields(row) {
  const enabled = row.querySelector('[data-field="dhcp"]').checked;
  row.querySelector('[data-field="start"]').disabled = !enabled;
  row.querySelector('[data-field="end"]').disabled = !enabled;
  row.querySelector('[data-field="reservations"]').disabled = !enabled;
}

function addLan(values = {}) {
  const row = get("lan-template").content.firstElementChild.cloneNode(true);
  const fields = {
    ...values, ports: (values.ports ?? []).join(", "), start: values.dhcp?.start, end: values.dhcp?.end,
    reservations: (values.reservations ?? []).map(({ mac, address, name }) => [mac, address, name].filter(Boolean).join(", ")).join("\n"),
  };
  selectAll("[data-field]", row).forEach((input) => {
    if (input.type === "checkbox") input.checked = Boolean(values.dhcp);
    else input.value = fields[input.dataset.field] ?? "";
  });
  row.querySelector(".remove").addEventListener("click", () => { row.remove(); dirty = true; });
  row.querySelector('[data-field="dhcp"]').addEventListener("change", () => syncLanFields(row));
  row.querySelector(".dhcp").open = Boolean(values.dhcp);
  syncLanFields(row);
  get("lan-list").append(row);
}

function addPolicy(group, values = {}) {
  const row = document.createElement("section");
  row.className = "item policy-edit";
  const fields = document.createElement("div");
  fields.className = "fields";
  for (const [field, label, kind] of controls[group]) {
    const wrapper = document.createElement("label");
    wrapper.textContent = label;
    const input = document.createElement(["zone", "protocol", "any"].includes(kind) ? "select" : "input");
    input.dataset.field = field;
    if (kind === "zone") {
      input.dataset.zone = "";
      input.add(option("", "Tria una LAN"));
      setSelected(input, values[field] ?? "");
    } else if (kind === "protocol" || kind === "any") {
      input.append(option("tcp", "TCP"), option("udp", "UDP"));
      if (kind === "any") input.add(option("any", "Qualsevol"));
      input.value = values[field] ?? "tcp";
    } else {
      input.type = kind;
      if (kind === "number") { input.min = 1; input.max = 65535; }
      input.value = values[field] ?? "";
    }
    wrapper.append(input);
    fields.append(wrapper);
  }
  const protocol = fields.querySelector("[data-field=protocol]");
  const port = fields.querySelector("[data-field=port]");
  if (protocol && group === "rules") {
    const sync = () => { port.disabled = protocol.value === "any"; };
    protocol.addEventListener("change", sync);
    sync();
  }
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "button quiet";
  remove.textContent = "Elimina";
  remove.addEventListener("click", () => { row.remove(); dirty = true; });
  row.append(fields, remove);
  get(group).append(row);
}

function updateZoneOptions() {
  const zones = selectAll(".lan-edit").map((row) => [fieldValue(row, "id"), fieldValue(row, "name")]);
  for (const select of selectAll("[data-zone]")) {
    const selected = select.value;
    select.replaceChildren(option("", "Tria una LAN"), ...zones.filter(([id]) => id).map(([id, name]) => option(id, name || id)));
    setSelected(select, selected);
  }
}

function populate(config) {
  const wan = config?.wan ?? {};
  setSelected(get("wan-port"), wan.port ?? "");
  get("wan-mode").value = wan.mode ?? "dhcp";
  get("wan-address").value = wan.address ?? "";
  get("wan-gateway").value = wan.gateway ?? "";
  get("wan-nat").checked = wan.nat !== false;
  get("wan-static").hidden = get("wan-mode").value !== "static";
  get("dns").value = (config?.dns ?? []).join(", ");
  get("lan-list").replaceChildren();
  (config?.lan ?? [{ id: "local", name: "Local", address: "192.168.10.1/24" }]).forEach(addLan);
  for (const group of Object.keys(controls)) {
    get(group).replaceChildren();
    (config?.[group] ?? []).forEach((values) => addPolicy(group, values));
  }
  updateZoneOptions();
}

function collect() {
  const wan = { port: get("wan-port").value, mode: get("wan-mode").value, nat: get("wan-nat").checked };
  if (wan.mode === "static") {
    wan.address = get("wan-address").value.trim();
    wan.gateway = get("wan-gateway").value.trim();
  }
  const lan = selectAll(".lan-edit").map((row) => {
    const result = {};
    for (const field of ["id", "name", "address"]) result[field] = fieldValue(row, field);
    result.ports = split(fieldValue(row, "ports"));
    result.vlan = Number(fieldValue(row, "vlan"));
    if (row.querySelector('[data-field="dhcp"]').checked) {
      result.dhcp = { start: fieldValue(row, "start"), end: fieldValue(row, "end") };
      result.reservations = fieldValue(row, "reservations").split("\n").filter((line) => line.trim()).map((line) => {
        const [mac, address, name] = line.split(",").map((part) => part.trim());
        return { mac, address, name };
      });
    }
    return result;
  });
  const result = { wan, lan, dns: split(get("dns").value) };
  for (const [group, definition] of Object.entries(controls)) {
    result[group] = selectAll(".policy-edit", get(group)).map((row) => {
      const entry = {};
      for (const [field, , kind] of definition) {
        const input = row.querySelector('[data-field="' + field + '"]');
        if (!input.disabled) entry[field] = kind === "number" ? Number(input.value) : input.value.trim();
      }
      return entry;
    });
  }
  return result;
}

function updateDeadline() {
  const until = Number(status?.deadline);
  get("pending").hidden = !until;
  const seconds = Math.max(0, until - Math.floor(Date.now() / 1000));
  get("pending-time").textContent = seconds
    ? "Temps restant: " + seconds + " s."
    : "El router està comprovant la reversió.";
  get("confirm").disabled = busy || seconds === 0;
}

function setBusy(value) {
  busy = value;
  selectAll(".review, #refresh, #revert, #apply").forEach((button) => { button.disabled = value; });
  updateDeadline();
}

function loadState(data, reset = false) {
  status = data;
  renderStatus();
  if (!dirty || reset) {
    populate(data.pending ?? data.active);
    editRevision = data.revision;
    dirty = false;
  }
}

async function refresh(quiet = false) {
  if (busy) return;
  setBusy(true);
  try {
    loadState(await request());
    if (!quiet) notice("");
  } catch (error) {
    get("service-state").textContent = "Sense connexió";
    get("service-state").dataset.state = "error";
    if (!quiet) notice(error.message, true);
  } finally { setBusy(false); }
}

async function action(name, config) {
  if (busy) return;
  setBusy(true);
  try {
    const revision = ["review", "apply"].includes(name) ? editRevision : status?.revision;
    const data = await request(name, config, revision);
    if (name === "review") {
      planned = config;
      get("review-dialog").showModal();
    } else {
      loadState(data, true);
      notice(name === "apply" ? "Pla aplicat provisionalment." : name === "confirm" ? "Configuració confirmada." : "Configuració anterior restaurada.");
    }
  } catch (error) {
    notice(error.message, true);
    get("notice").scrollIntoView({ block: "nearest" });
  } finally { setBusy(false); }
}

selectAll("[data-view]").forEach((button) => button.addEventListener("click", () => setView(button.dataset.view)));
window.addEventListener("hashchange", () => setView(location.hash.slice(1), false));
get("refresh").addEventListener("click", () => refresh());
selectAll("[data-page=network], [data-page=policy]").forEach((page) => page.addEventListener("input", () => { dirty = true; }));
get("wan-mode").addEventListener("change", () => { get("wan-static").hidden = get("wan-mode").value !== "static"; });
get("add-lan").addEventListener("click", () => { addLan(); dirty = true; });
selectAll("[data-add]").forEach((button) => button.addEventListener("click", () => {
  addPolicy(button.dataset.add);
  updateZoneOptions();
  dirty = true;
}));
selectAll(".review").forEach((button) => button.addEventListener("click", () => action("review", collect())));
get("apply").addEventListener("click", () => { get("review-dialog").close(); action("apply", planned); });
get("cancel").addEventListener("click", () => get("review-dialog").close());
get("confirm").addEventListener("click", () => action("confirm"));
get("revert").addEventListener("click", () => action("revert"));
get("export").addEventListener("click", () => {
  const json = JSON.stringify(collect(), null, 2);
  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "jsbach-config.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
get("import").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  const before = collect();
  try {
    if (file.size > 32768) throw new Error();
    const config = JSON.parse(await file.text());
    if (!config?.wan || !Array.isArray(config.lan)) throw new Error();
    populate(config);
    dirty = true;
    notice("Còpia carregada. Revisa els camps abans d’aplicar-la.");
  } catch {
    populate(before);
    notice("El fitxer no és una còpia de configuració vàlida.", true);
  } finally { event.target.value = ""; }
});
setView(location.hash.slice(1), false);
refresh();
setInterval(updateDeadline, 1000);
setInterval(() => { if (status?.pending || !dirty) refresh(true); }, 10000);
