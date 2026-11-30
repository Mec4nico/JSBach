#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/router/config
source scripts/router/render

sample='{"wan":{"port":"eth0","mode":"dhcp","nat":true},"lan":[{"id":"home","name":"Local","ports":["eth1","eth2"],"address":"192.168.10.1/24","dhcp":{"start":"192.168.10.50","end":"192.168.10.199"}},{"id":"guest","name":"Convidats","ports":["eth3"],"vlan":20,"address":"192.168.20.1/24"}],"dns":["192.0.2.53"],"rules":[{"source":"home","target":"guest","protocol":"tcp","port":443}],"forwards":[{"protocol":"tcp","external":8443,"target":"192.168.10.5","port":443}],"routes":[{"network":"10.30.0.0/16","via":"192.168.10.2","zone":"home"}]}'
sample=$(json_query "$sample" "json_set(j, '$.lan[0].reservations', json('[{\"mac\":\"02:00:00:00:00:10\",\"address\":\"192.168.10.10\",\"name\":\"impressora\"}]'))")

validate_config "$sample" 'eth0 eth1 eth2 eth3'
netplan=$(netplan_config)
firewall=$(firewall_config)
dns=$(dns_config)
grep -Fq 'interfaces: ["eth1", "eth2"]' <<< "$netplan"
grep -Fq 'via: "192.168.10.2"' <<< "$netplan"
grep -Fq 'id: 20' <<< "$netplan"
grep -Fq 'ip daddr @wan_ipv4 tcp dport 8443 dnat ip to 192.168.10.5:443' <<< "$firewall"
grep -Fq 'ip saddr { 192.168.10.0/24, 10.30.0.0/16 } masquerade' <<< "$firewall"
grep -Fq 'iifname { "jsb-home", "jbv-guest" } drop' <<< "$firewall"
grep -Fq 'dhcp-range=set:home,192.168.10.50,192.168.10.199,255.255.255.0,12h' <<< "$dns"
grep -Fq 'dhcp-host=02:00:00:00:00:10,192.168.10.10,impressora' <<< "$dns"

reject() {
    if (validate_config "$1" "$2") 2>/dev/null; then
        printf 'Unexpected valid configuration\n' >&2
        exit 1
    fi
}

reject "$sample" 'eth0 eth1 eth2'
reject "$(json_query "$sample" "json_set(j, '$.lan[0].ports[0]', 'eth0')")" 'eth0 eth1 eth2 eth3'
reject "$(json_query "$sample" "json_set(j, '$.lan[1].address', '192.168.10.99/24')")" 'eth0 eth1 eth2 eth3'
reject "$(json_query "$sample" "json_set(j, '$.lan[0].dhcp.start', '192.168.10.1')")" 'eth0 eth1 eth2 eth3'
reject "$(json_query "$sample" "json_set(j, '$.forwards[#]', json_extract(j, '$.forwards[0]'))")" 'eth0 eth1 eth2 eth3'
reject "$(json_query "$sample" "json_set(j, '$.lan[1].address', '192.168.20.1/24|other')")" 'eth0 eth1 eth2 eth3'
reject "$(json_query "$sample" "json_set(j, '$.lan[1].ports', json('[1]'))")" 'eth0 eth1 eth2 eth3'
reject "$(json_query "$sample" "json_set(j, '$.lan[0].reservations[0].address', '192.168.10.60')")" 'eth0 eth1 eth2 eth3'
mixed=$(json_query "$sample" "json_set(j,'$.lan[1].ports',json('[\"eth3\",\"eth4\"]'),'$.lan[1].untagged',json('[\"eth5\"]'))")
validate_config "$mixed" 'eth0 eth1 eth2 eth3 eth4 eth5'
netplan_mixed=$(netplan_config)
tagged3=$(vlan_link guest 20 eth3)
tagged4=$(vlan_link guest 20 eth4)
grep -Fq "interfaces: [\"$tagged3\", \"$tagged4\", \"eth5\"]" <<< "$netplan_mixed"
grep -Fq 'link: "eth4"' <<< "$netplan_mixed"
edited=$(json_query "$mixed" "json_set(j,'$.lan[1].ports',json('[\"eth4\"]'))")
validate_config "$edited" 'eth0 eth1 eth2 eth3 eth4 eth5'
netplan_edited=$(netplan_config)
grep -Fq "interfaces: [\"$tagged4\", \"eth5\"]" <<< "$netplan_edited"
edited=$(json_query "$edited" "json_set(j,'$.lan[1].vlan',21)")
validate_config "$edited" 'eth0 eth1 eth2 eth3 eth4 eth5'
netplan_edited=$(netplan_config)
if grep -Fq "$tagged4" <<< "$netplan_edited"; then exit 1; fi
grep -Fq "interfaces: [\"$(vlan_link guest 21 eth4)\", \"eth5\"]" <<< "$netplan_edited"
reject "$(json_query "$mixed" "json_set(j,'$.lan[1].untagged',json('[\"eth3\"]'))")" 'eth0 eth1 eth2 eth3 eth4 eth5'
reject "$(json_query "$mixed" "json_set(j,'$.lan[1].untagged',json('[\"eth1\"]'))")" 'eth0 eth1 eth2 eth3 eth4 eth5'
paused=$(json_query "$mixed" "json_set(j,'$.lan_enabled',json('false'))")
validate_config "$paused" 'eth0 eth1 eth2 eth3 eth4 eth5'
netplan_paused=$(netplan_config)
firewall_paused=$(firewall_config)
if grep -Fq 'jbv-guest' <<< "$netplan_paused"; then exit 1; fi
if grep -Eq 'dnat ip to|masquerade' <<< "$firewall_paused"; then exit 1; fi
grep -Fq 'iifname "eth5" drop' <<< "$firewall_paused"
if [[ ${1:-} == --validate-tools ]]; then
    scratch=$(mktemp -d)
    trap 'rm -rf -- "$scratch"' EXIT
    mkdir -p "$scratch/etc/netplan"
    printf '%s\n' "$netplan_mixed" > "$scratch/etc/netplan/jsbach.yaml"
    chmod 600 "$scratch/etc/netplan/jsbach.yaml"
    printf '%s\n' "$firewall" > "$scratch/firewall.nft"
    printf '%s\n' "$dns" > "$scratch/dnsmasq.conf"
    netplan generate --root-dir "$scratch"
    nft -c -f "$scratch/firewall.nft"
    printf '%s\n' "$firewall_paused" > "$scratch/firewall.nft"
    nft -c -f "$scratch/firewall.nft"
    dnsmasq --test --conf-file="$scratch/dnsmasq.conf"
fi
printf 'PASS: router configuration and generated service files\n'
