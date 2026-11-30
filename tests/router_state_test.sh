#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/router/config
source scripts/router/state

scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
DATABASE=$scratch/router.db
ACTOR=admin
configure_runtime() { printf '%s|%s|%s\n' "$@" > "$scratch/runtime"; }
sysctl() { printf '0\n'; }
live_links() { printf '[]\n'; }
ip() { printf '[]\n'; }
leases_json() { printf '[]\n'; }
candidate='{"wan":{"port":"eth0"},"lan":[]}'

init_state
read_state
[[ $REVISION == 0 && $ACTIVE == null && -z $PENDING ]]
save_candidate "$candidate"
read_state
[[ $REVISION == 1 && $PENDING == "$candidate" && $FORWARD_BEFORE == 0 && -n $DEADLINE ]]
rollback expired
read_state
[[ $REVISION == 2 && $ACTIVE == null && -z $PENDING && -z $FORWARD_BEFORE ]]
[[ $(<"$scratch/runtime") == 'null|0|rollback' ]]

save_candidate "$candidate"
update_state 'active=pending, pending=NULL, deadline=NULL' confirmed
read_state
[[ $REVISION == 4 && $ACTIVE == "$candidate" && -z $PENDING ]]
save_candidate '{"wan":{"port":"eth1"},"lan":[]}'
read_state
rollback reverted
read_state
[[ $REVISION == 6 && $ACTIVE == "$candidate" && -z $PENDING ]]
[[ $(<"$scratch/runtime") == "$candidate|0|rollback" ]]
status=$(status_json)
[[ $(json_query "$status" "json_extract(j,'$.events[0].action')") == reverted ]]
[[ $(json_query "$status" "json_extract(j,'$.active.wan.port')") == eth0 ]]
printf 'PASS: SQLite pending, expiry, confirmation, and rollback\n'
