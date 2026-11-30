# JSBach

JSBach convierte un equipo Ubuntu con interfaces Ethernet en un router IPv4. El panel administra WAN, LAN, VLAN, DHCP, DNS, cortafuegos y rutas. La interfaz está en catalán y usa HTML, la hoja de estilos clásica de JSBach y JavaScript nativo. Bash ejecuta el backend y SQLite guarda la configuración y el historial.

## Instalación en Ubuntu

Necesitas Ubuntu con systemd, acceso de administrador y conexión para descargar los paquetes APT. Para conectar equipos físicos, conecta una interfaz al proveedor o a un router aguas arriba y otra al conmutador o equipo LAN. En un enlace troncal, configura los mismos VID en el switch y en JSBach. Empieza desde la consola local para conservar acceso durante la primera configuración.

```bash
git clone https://github.com/Mec4nico/JSBach.git
cd JSBach
bash install/install_jsb --check
sudo bash install/install_jsb --admin admin --port 8080
```

En la primera instalación se pide la contraseña del panel. Abre [127.0.0.1:8080/jsbach/](http://127.0.0.1:8080/jsbach/) en el equipo Ubuntu. El menú principal abre cada apartado por separado. La instalación deja las interfaces disponibles para que les asignes su función desde **WAN**, **LAN** y **VLAN**. Si repites la instalación, se conserva la base de datos y el fichero de contraseñas.

Apache escucha en la interfaz de bucle local. Para administrar desde otro equipo, puedes usar un túnel si Ubuntu ya tiene SSH habilitado y el equipo de administración está en la LAN.

```bash
ssh -L 8080:127.0.0.1:8080 usuario@IP_LAN_DEL_ROUTER
```

En el cliente, abre [localhost:8080/jsbach/](http://localhost:8080/jsbach/). Si el puerto está ocupado en el router, elige otro con `--port`. Si está ocupado en el equipo cliente, cambia solo el primer puerto del túnel y usa ese nuevo puerto en el navegador.

### Primera configuración

1. En **WAN**, asigna el puerto conectado al equipo aguas arriba. Selecciona DHCP o introduce IPv4, prefijo y puerta de enlace.
2. En **LAN**, añade el puerto conectado al switch y una subred distinta de la WAN, por ejemplo `192.168.10.1/24`. Usa **Connexions directes** para un solo puerto y **Bridges** para unir varios. En **VLAN**, asigna un VID entre 1 y 4094 y selecciona los puertos en la cuadrícula.
3. En **DHCP**, activa la asignación de direcciones para cada red que la necesite. Para el ejemplo anterior puedes usar `192.168.10.50` a `192.168.10.199`. Las reservas usan un par MAC e IPv4 de la misma subred y fuera de ese rango, con un nombre opcional. En **DNS**, elige los servidores ascendentes.
4. En **Enrutament**, configura NAT y las rutas IPv4 a través de una puerta de enlace de la LAN. En **Tallafoc**, abre los flujos entre redes que necesites y añade redirecciones TCP/UDP de la WAN.
5. Pulsa **Revisa els canvis** y **Aplica el pla** para enviar los ajustes de todas las secciones juntos. Comprueba que tu equipo LAN obtiene dirección, ve su puerta de enlace y tiene la conectividad esperada. Pulsa **Confirma el canvi** en 120 segundos para conservar el plan. El temporizador comprueba las expiraciones cada 15 segundos.

### Estado LAN y cuadrícula VLAN

- En **LAN → Estat** puedes iniciar o parar las redes locales. La parada conserva el plan y suspende sus interfaces, DHCP/DNS, NAT y la entrada de redirecciones. Iniciar vuelve a aplicar las redes guardadas. Confirma el cambio desde una consola o por el panel local si dependes de la LAN para acceder.
- En **LAN → Configuració**, puedes mostrar, modificar, borrar o añadir conexiones directas y bridges. **Guarda** revisa el plan completo antes de enviarlo.
- En **VLAN**, cada fila corresponde a una red y cada columna a un puerto. **T** conserva la etiqueta en un troncal, **U** conecta equipos que esperan tráfico sin etiqueta y **—** excluye el puerto. Los puertos de acceso y los miembros de un bridge directo se reservan para esa red. Los puertos troncales pueden transportar varios VID. [Guía de VLAN de TP-Link Omada](https://www.tp-link.com/us/document/13208/)

### Dependencias

- **Apache 2.4** y **apache2-utils** sirven el panel, ejecutan CGI y gestionan la contraseña con `htpasswd`.
- **Bash**, **sudo**, **util-linux** y **coreutils** ejecutan el punto de entrada privilegiado, bloquean cambios concurrentes y preparan los archivos.
- **SQLite 3 con funciones JSON** guarda la configuración confirmada, el plan temporal y los eventos. La base se crea en `/var/lib/jsbach/jsbach.db`.
- **iproute2**, **Netplan**, **nftables** y **procps** consultan interfaces, generan la red persistente, aplican el cortafuegos y controlan el reenvío IPv4. [Formato de Netplan](https://netplan.readthedocs.io/en/stable/netplan-yaml/) · [NAT de nftables](https://wiki.nftables.org/wiki-nftables/index.php/Performing_Network_Address_Translation_%28NAT%29)
- **dnsmasq-base** aporta DHCP y DNS en las LAN elegidas. La unidad de JSBach ejecuta una instancia dedicada. [Manual de dnsmasq](https://thekelleys.org.uk/dnsmasq/docs/dnsmasq-man.html)
- El panel funciona con un navegador moderno. Python, Playwright y Node.js son opcionales para desarrollo y pruebas.

## Estructura

- `install/install_jsb` instala dependencias, copia los módulos, prepara Apache y las unidades de systemd. El modo `--check` valida los archivos fuente y muestra los paquetes.
- `cgi-bin/router/web` contiene los archivos estáticos del panel. Incluye vistas de interfaces, clientes DHCP, rutas e historial, además de importación y exportación JSON.
- `cgi-bin/router/router.cgi` autentica la entrada mediante Apache y comunica las solicitudes al ejecutable autorizado por sudo. Las escrituras usan POST JSON con una cabecera explícita del panel. [Autenticación en Apache](https://httpd.apache.org/docs/2.4/howto/auth.html)
- `system/jsbach-router` arranca `scripts/router/router`. El backend delega en `config` para validar, `render` para generar programas de configuración, `runtime` para aplicar la red y `state` para las transacciones SQLite.
- `dev/serve.py` sirve el panel local con datos de demostración y permite consultar los CGI originales en `/jsbach/main/main.cgi`. En Windows, esa ruta original utiliza Git Bash.
- `scripts/wan`, `scripts/lan`, `scripts/enrutar` y los CGI anteriores conservan la primera versión. Para una actualización, guarda primero las interfaces y rangos configurados. El instalador desactiva el antiguo sitio CGI y el servicio `jsbach_srv` si están instalados con sus nombres originales. Recrea el plan desde el menú de configuración del nuevo panel. La base de datos antigua se conserva separada.

## Operación y recuperación

JSBach administra `/etc/netplan/99-jsbach-router.yaml`, la tabla `inet jsbach` de nftables y su propia instancia de dnsmasq. Comprueba si las interfaces ya tienen perfiles duplicados, direcciones o rutas por defecto en Netplan o NetworkManager antes de aplicarlas. Otros cortafuegos activos conservan su autoridad sobre el tráfico. Si hay conectividad inesperada con Docker o UFW, revisa sus cadenas de reenvío y la tabla de JSBach.

Las redes LAN pueden salir por la WAN. El tráfico nuevo entre LAN requiere una regla explícita. En WAN se aceptan respuestas de conexiones existentes, DHCP de cliente cuando corresponde y las redirecciones que hayas definido. El temporizador actualiza las direcciones WAN elegibles para redirecciones si cambia la concesión DHCP. NAT IPv4 es opcional. El panel administra IPv4.

Desde una consola local obtén el estado y los últimos eventos:

```bash
printf 'consola\n{"action":"status"}\n' | sudo /usr/local/sbin/jsbach-router
sudo nft list table inet jsbach
sudo journalctl -u jsbach-boot -u jsbach-rollback -u jsbach-dnsmasq
sudo tail -n 50 /var/log/apache2/jsbach-error.log
```

Si caduca el plazo o Ubuntu reinicia con un cambio pendiente, se intenta recuperar la última configuración confirmada. En el panel puedes importar una copia JSON y revisarla como un nuevo plan. Para desactivar la configuración de JSBach desde consola, ejecuta `sudo /usr/local/sbin/jsbach-router --reset`. Esta acción elimina el plan activo del router y retira su Netplan, su tabla de nftables y su servicio DNS. Conserva una copia JSON antes de usarla si quieres volver a cargar el plan.

## Desarrollo y pruebas

```bash
python3 dev/serve.py
bash tests/router_test.sh
bash tests/router_state_test.sh
sudo unshare --net bash tests/router_test.sh --validate-tools
sudo unshare --net bash tests/router_lab.sh
```

En Windows puedes ejecutar `.\.venv\Scripts\python.exe dev/serve.py --ipv6` y abrir [el puerto 8080 de IPv6](http://[::1]:8080/). La vista de demostración ejecuta los cambios de configuración en memoria. Las pruebas de Linux validan Netplan, nftables y dnsmasq cuando se usa `--validate-tools`. El laboratorio usa Python 3 y curl para probar tráfico entre redes virtuales aisladas. La prueba física necesita un equipo con enlaces WAN y LAN.
