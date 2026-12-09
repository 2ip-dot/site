<?php
// NETIP.ICU: приёмник для замера скорости отдачи. Читает тело запроса и отбрасывает его.
header('Cache-Control: no-store');
header('Content-Type: text/plain; charset=utf-8');
$in = fopen('php://input', 'rb');
$n = 0;
while (!feof($in)) { $n += strlen((string) fread($in, 65536)); }
echo 'ok ' . $n;
