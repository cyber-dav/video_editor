# Editor de vídeo

Editor propio, tipo CapCut, que recuerda cómo edita cada cliente. Funciona en tu ordenador: los vídeos no se suben a ningún sitio.

## Abrirlo

1. En GitHub, botón verde **Code** y después **Download ZIP**. Descomprime la carpeta donde quieras guardarla.
2. Doble clic en **Iniciar editor.bat** (en Mac, **Iniciar editor.command**).
3. Se abre en el navegador. Deja abierta la ventana negra mientras editas.

La primera vez necesita internet y tarda unos minutos, porque descarga las piezas. La primera vez que generes subtítulos descarga además el modelo de voz (unos 490 MB).

## Qué hace

- **Edición**: cortar, recortar, ordenar, duplicar, velocidad, volumen, tamaño, giro, color, transiciones, fotos y vídeos encima, música.
- **Textos y subtítulos**: 10 diseños, 13 tipografías y las que subas, animaciones y palabra resaltada. Subtítulos automáticos en español y otros 24 idiomas europeos, editables, con descarga en .srt.
- **Quitar silencios** y muletillas con un botón.
- **Clientes**: cada uno guarda ritmo, subtítulos, título, color, logo, música y cierre. "Montar con este estilo" lo aplica a los clips nuevos.
- **Exportar** en MP4 para 9:16, 4:5, 1:1 y 16:9, con el volumen que usan las redes (-14 LUFS).

## Dónde se guarda todo

En la carpeta `datos/`: proyectos, estilos de clientes y vídeos exportados. Esa carpeta **no se sube a GitHub**. Haz copia de seguridad de ella.

## Límites de esta versión

- De un vídeo de referencia mide solo el formato, el ritmo aproximado de cortes, el volumen y los colores. Las tipografías, los textos y las animaciones hay que elegirlos (o pedírselo a Claude, que mira los fotogramas).
- No elige la mejor toma ni detecta frases repetidas por sí solo.
- No tiene plantillas, pegatinas, efectos ni música de CapCut.

## Licencias

FFmpeg (GPL), sherpa-onnx (Apache 2.0), modelo de voz NVIDIA Parakeet TDT 0.6B v3 (CC BY 4.0), tipografías con licencia SIL OFL.

## Dentro de Claude, sin instalar nada
La carpeta `artefacto/` contiene la versión que se abre como página en claude.ai. Los proyectos se guardan en tu cuenta de Claude y los clips originales en tu navegador. Usa Mediabunny (MPL-2.0), onnxruntime-web (MIT) y el modelo de voz FastConformer en español de NVIDIA (CC-BY-4.0).
