#!/bin/bash

printf 'Content-Type: text/html; charset=utf-8\n\n'

/bin/cat << EOM

<html>
<head>
<meta charset="UTF-8">
<meta content="MSHTML 6.00.2900.3660" name=GENERATOR> 

EOM
cat ../utils/styles.css
/bin/cat << EOM

</head>
<body>
<h2>WAN</h2>

<h4><a href="/jsbach/wan/wan.cgi?comand=iniciar&" target="body">iniciar</a></h4>
<h4><a href="/jsbach/wan/wan.cgi?comand=aturar&" target="body">aturar</a></h4>
<h4><a href="/jsbach/wan/wan.cgi?comand=estat&" target="body">estat</a></h4>
<h4><a href="/jsbach/wan/wan-configurar.cgi" target="body">configuracio</a></h4>
</body>
</html>

EOM
