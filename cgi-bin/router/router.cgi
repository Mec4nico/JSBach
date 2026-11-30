#!/bin/bash
set -euo pipefail
export LC_ALL=C PATH=/usr/sbin:/usr/bin:/sbin:/bin

reply() {
    printf 'Status: %s\r\nContent-Type: application/json; charset=utf-8\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n\r\n%s\n' "$1" "$2"
    exit 0
}

actor=${REMOTE_USER:-}
[[ $actor =~ ^[A-Za-z0-9_.-]{1,64}$ ]] ||
    reply '403 Forbidden' '{"ok":false,"error":"Cal iniciar sessió."}'

case ${REQUEST_METHOD:-} in
    GET) body='{"action":"status"}' ;;
    POST)
        [[ ${HTTP_X_JSBACH_REQUEST:-} == 1 && ${CONTENT_TYPE:-} == application/json ]] ||
            reply '415 Unsupported Media Type' '{"ok":false,"error":"Format de sol·licitud incorrecte."}'
        length=${CONTENT_LENGTH:-}
        [[ $length =~ ^[1-9][0-9]{0,4}$ ]] && (( length <= 32768 )) ||
            reply '413 Content Too Large' '{"ok":false,"error":"Sol·licitud massa gran."}'
        IFS= read -r -N "$length" body ||
            reply '400 Bad Request' '{"ok":false,"error":"Sol·licitud incompleta."}'
        ;;
    *) reply '405 Method Not Allowed' '{"ok":false,"error":"Mètode HTTP incorrecte."}' ;;
esac

if result=$(printf '%s\n%s' "$actor" "$body" | sudo -n /usr/local/sbin/jsbach-router) && [[ -n $result ]]; then
    reply '200 OK' "$result"
fi
reply '503 Service Unavailable' '{"ok":false,"error":"El servei del router no està disponible. Torna a provar-ho."}'
