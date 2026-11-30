#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ $(readlink /proc/self/ns/net) == "$(readlink /proc/1/ns/net)" ]]; then
    printf 'Run this test with unshare --net.\n' >&2
    exit 1
fi
source scripts/router/config
source scripts/router/render
namespaces=()
servers=()
trap 'for pid in "${servers[@]}" "${namespaces[@]}"; do kill "$pid" 2>/dev/null || true; done' EXIT

make_client() {
    local link=$1 router_address=$2 client_address=$3 gateway=${4:-}
    local parent pid attempt
    parent=$(readlink /proc/self/ns/net)
    unshare --net sleep 30 &
    pid=$!
    namespaces+=("$pid")
    for attempt in {1..20}; do
        if [[ $(readlink "/proc/$pid/ns/net") != "$parent" ]]; then break; fi
        sleep 0.03
    done
    ip link add "$link" type veth peer name "p$link"
    ip link set "p$link" netns "$pid"
    ip addr add "$router_address" dev "$link"
    ip link set "$link" up
    nsenter -t "$pid" -n ip link set lo up
    nsenter -t "$pid" -n ip addr add "$client_address" dev "p$link"
    nsenter -t "$pid" -n ip link set "p$link" up
    if [[ -n $gateway ]]; then nsenter -t "$pid" -n ip route add default via "$gateway"; fi
}

make_client wan0 192.0.2.1/24 192.0.2.2/24
make_client lan1 10.20.0.1/24 10.20.0.10/24 10.20.0.1
make_client lan2 10.21.0.1/24 10.21.0.10/24 10.21.0.1
wan=${namespaces[0]}; home=${namespaces[1]}; guest=${namespaces[2]}
nsenter -t "$guest" -n ip address add 10.30.0.10/24 dev lo
ip route add 10.30.0.0/24 via 10.21.0.10
for pid in "$wan" "$home" "$guest"; do
    nsenter -t "$pid" -n python3 -m http.server 8000 >/dev/null 2>&1 &
    servers+=("$!")
done

validate_config '{"wan":{"port":"wan0","mode":"static","address":"192.0.2.1/24","gateway":"192.0.2.2","nat":true},"lan":[{"id":"home","name":"Home","ports":["lan1"],"address":"10.20.0.1/24"},{"id":"guest","name":"Guest","ports":["lan2"],"address":"10.21.0.1/24"}],"rules":[{"source":"home","target":"guest","protocol":"tcp","port":8000}],"forwards":[{"protocol":"tcp","external":8443,"target":"10.21.0.10","port":8000}],"routes":[{"network":"10.30.0.0/24","via":"10.21.0.10","zone":"guest"}]}' 'wan0 lan1 lan2'
sysctl -q -w net.ipv4.ip_forward=1
firewall_config | nft -f -
sleep 0.4

http() { nsenter -t "$1" -n curl -fsS --max-time 2 "$2" -o /dev/null; }
http "$home" http://10.21.0.10:8000/
http "$home" http://10.30.0.10:8000/
if http "$guest" http://10.20.0.10:8000/ 2>/dev/null; then exit 1; fi
http "$home" http://192.0.2.2:8000/
http "$wan" http://192.0.2.1:8443/
printf 'PASS: LAN policy, downstream route, WAN NAT and port forwarding\n'
LAN_ENABLED=0
{ printf 'delete table inet jsbach\n'; firewall_config; } | nft -f -
if http "$home" http://192.0.2.2:8000/ 2>/dev/null; then exit 1; fi
if http "$wan" http://192.0.2.1:8443/ 2>/dev/null; then exit 1; fi
printf 'PASS: stopping LAN blocks forwarding, NAT and WAN port forwards\n'
