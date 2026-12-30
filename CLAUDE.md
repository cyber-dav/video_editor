# Editor de vídeo: guía para Claude

La usuaria escribe en español y no es técnica. Interfaz, mensajes y respuestas en español llano.

## Montar un vídeo para ella
Trabaja con `node server/cli.js` (sin argumentos muestra la ayuda). Orden habitual:
1. `nuevo "Título" clips...` y `transcribir <proyecto>` para leer lo que se dice.
2. Lee `datos/estilos/<cliente>/estilo.json`, incluidas `notes`. `montar <proyecto> --estilo <cliente> --titulo "Gancho"`.
3. `ver <proyecto>` genera una hoja de fotogramas: **mírala siempre** antes de dar nada por bueno.
4. Ajusta `proyecto.json` (tomas repetidas, orden, textos) y `exportar`. Si el editor está abierto se actualiza solo.

Al editar `proyecto.json` a mano: usa `loadProject`/`saveProject` de `server/lib.js` (llevan `rev`) y `relayout`/`anchor` de `shared/model.js`.

## Aprender el estilo de un cliente
`estilo "Nombre"`, luego `referencia <estilo> videos...`. Mide formato, ritmo, volumen y colores, y crea una hoja de fotogramas en `referencias/`. Mira la hoja y completa a mano `subs`, `title`, `filter`, `zoom`, `transition`, `outro` y `notes`. La detección de cortes no ve bien los saltos dentro de un mismo plano.

## Código
- `shared/`: modelo, dibujo y montaje automático. Lo usan navegador y servidor; `render.js` pinta tanto la vista previa como el MP4, así que no los separes.
- `server/`: servidor local (solo 127.0.0.1), FFmpeg, transcripción y línea de comandos.
- `web/`: interfaz sin compilación ni framework.
- El clip principal es magnético (`start` se calcula). Textos, subtítulos y capas se enganchan a él con `anchor`.
- No se usa Remotion a propósito: su licencia es de pago para empresas de más de 3 personas.
- `datos/` tiene material de clientes y el repositorio es público: nunca lo subas.
- Pruebas: `npm test`.

## Versión artefacto (`artefacto/`)
El mismo editor funcionando dentro de una página de claude.ai, sin servidor. `artefacto/motor.js` sustituye a `web/motor.js`: hace en el navegador lo del servidor (importar, voz, montar, exportar). Lo demás de `web/` y `shared/` es común: cualquier función nueva del servidor hay que añadirla en los dos motores.
- Construir: `npm run artefacto -- <carpeta del modelo sherpa-onnx-nemo-fast-conformer-ctc-es-1424-int8>` (necesita `npm install`, con dependencias de desarrollo). Se publica `artefacto/salida` con `publish_files`, en tandas de menos de 64 MB; en un cambio pequeño basta con los archivos tocados.
- Datos: base de datos del artefacto. `proyectos/<id>` (mismo formato que `proyecto.json`), `estilos/<id>`, `guiones/<id de medio>` con `palabras: [[texto, inicio, fin]]`. `borrado: true` = papelera.
- Editar uno de sus proyectos: `db_get`, cambiarlo con `shared/model.js` o `shared/auto.js`, **sumar 1 a `rev`** y `db_write` con `ifVersion`. Si ella lo tiene abierto se actualiza solo.
- Ver los clips: `media[id].nube` da el id de cada archivo subido; `read_asset` por trozos de 4 MB (`<id>.previa.mp4` es la copia ligera). Con `node artefacto/traer.js proyecto.json carpeta` y `ver` se revisa el montaje.
- Exportar solo puede hacerlo ella, desde la página (los originales están en su navegador).
- Chat dentro del editor (`web/asistente.js` + `shared/asistente.js`): usa la capacidad `sample` del artefacto (`{images:true}`), con el consumo de su cuenta. `aplicar(p, cambios)` es la única puerta por la que Claude toca el proyecto y también sirve para editar desde fuera; `MANUAL` explica las operaciones y `resumen(p, palabras)` cuenta el proyecto en texto. Una función nueva del editor debe llegar también ahí. En la versión instalada no hay chat (`claude()` devuelve `null`).
- Portada: `p.cover = {t, text}`, pintada con `vistaPortada(p)`. Comparación con la referencia: `web/comparar.js`.
