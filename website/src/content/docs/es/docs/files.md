---
title: Archivos (.mdj y .ssp)
description: 'Cómo guarda OpenUML los modelos: un archivo .mdj de JSON por proyecto, el formato que leen y escriben otras herramientas UML que usan archivos .mdj, y archivos .ssp para Simple Space.'
---

OpenUML guarda cada proyecto en un solo archivo `.mdj`: texto JSON con los elementos del modelo y los diagramas que los muestran. Es el formato que leen y escriben otras herramientas UML que usan archivos `.mdj`, así que los modelos pueden pasar de una a otra.

- Abrir un archivo nunca lo cambia hasta que guardas.
- El trabajo sin guardar se conserva para recuperarlo tras un cierre inesperado.
- Exporta un diagrama como PNG, SVG o PDF, o el modelo completo como un sitio web interactivo sin conexión.

## Archivos de Simple Space (.ssp)

Un proyecto con un [Simple Space](/es/simple-space/) se guarda por defecto como archivo `.ssp`. Guarda el espacio completo: todos los niveles, el texto, los resaltados y las imágenes.

- Por dentro es un ZIP con el modelo en JSON (el mismo formato que un `.mdj`) y cada imagen como un archivo de imagen aparte, guardado una sola vez aunque la usen varios bloques.
- Las imágenes grandes se reducen al añadirlas: 1024 px como máximo por su lado más largo.
- **File › Save As** también puede guardar un Simple Space como `.mdj`, con las imágenes dentro del JSON, y OpenUML lo abre igual.
- Un archivo `.ssp` necesita OpenUML 0.2.1 o posterior.
