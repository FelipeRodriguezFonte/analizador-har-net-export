# Analizador de net-export (sin extensiones)

Aplicación web estática para analizar archivos de tráfico sin instalar extensiones:

- `chrome://net-export` (`.json`)
- `HAR` (`.har`)
- `CSV` exportado por esta app (reimportable)

## Qué replica de la extensión

- Cabecera con acciones `Actualizar`, `Exportar`, `Importar`.
- KPIs tipo dashboard: duración, eventos, pestañas, iframes, top-level, errores, payload y third-party.
- Filtros avanzados:
  - método HTTP
  - código HTTP (`200`, `4xx`, `>=400`, `200-299`)
  - solo XHR/Fetch
  - ocultar terceros
  - regex URL
  - regex headers
  - búsqueda full-text
- Mapa de flujo de navegación (transiciones origen -> destino) con selección.
  - modo `Transición exacta`
  - modo `Agrupado por endpoint` (útil para no fragmentar por parámetros dinámicos)
- Tabla de endpoints agrupados (`total`, `errores`, `avg`, `p95`, `% first-party`, origen principal).
- Tabla de detalle de peticiones y panel de detalle por request (`Resumen`, `Request`, `Response`, `Evento JSON`).
- Tabla de navegación y timeline completo.
- Exportación CSV del resultado filtrado.

## Uso

1. Abre `index.html` en el navegador.
2. Pulsa `Importar` o arrastra un archivo `net-export (.json)` o `HAR (.har)`.
3. También puedes reimportar un `CSV` generado con `Exportar` para continuar análisis.
4. Ajusta filtros y selecciona filas/transiciones para profundizar.
5. Pulsa `Exportar` para descargar CSV.

## Limitaciones del formato net-export

- `net-export` normalmente **no incluye IDs reales de tab/frame** como los de la API de extensiones.
- El **body real de request/response** no siempre está disponible; se trabaja sobre headers, metadatos y bytes.
- Algunas métricas de navegación se reconstruyen de forma estimada a partir de `request_type`, `initiator`, redirects y timestamps.

## Notas sobre HAR

- HAR suele traer menos eventos de bajo nivel que net-export, pero es muy útil para requests, timings y headers.
- Cuando `log.entries[].response.content.text` está presente, la app muestra el body en la pestaña `Response`.
- Si el HAR no incluye campos extendidos (por ejemplo `_resourceType`), algunos tipos se infieren de MIME/URL.

## Privacidad

Todo se procesa localmente en tu navegador. No se envían datos a servicios externos.
