# JSBach

Panell CGI i CLI Bash per gestionar la WAN, les VLAN i l'encaminament d'un router Linux.

## Vista prèvia local

Cal Python 3 i Bash. A Windows, el servidor utilitza el Bash de Git for Windows.

Des de l'arrel del repositori, executa:

```powershell
.\.venv\Scripts\python.exe dev/serve.py
```

Amb Python instal·lat al sistema, també pots executar `python dev/serve.py` a Windows o
`python3 dev/serve.py` a Linux. Obri [localhost:8080](http://localhost:8080/) i atura el
servidor amb `Ctrl+C`.

Si el port 8080 d'IPv4 està ocupat, afegeix `--ipv6` i obri
[el port 8080 d'IPv6](http://[::1]:8080/).

La vista prèvia executa els CGI originals amb un router simulat. El formulari mostra
interfícies de prova i les accions WAN retornen una confirmació simulada. La configuració
de la xarxa i la base de dades del router es mantenen intactes.
