---
title: Files (.mdj and .ssp)
description: 'How OpenUML stores models: one .mdj file of JSON per project, the format other UML tools that use .mdj files read and write, and .ssp files for Simple Space.'
---

OpenUML saves each project as one `.mdj` file: JSON text with the model elements and the diagrams that show them. It is the format other UML tools that use `.mdj` files read and write, so models can move between them.

- Opening a file never changes it until you save.
- Unsaved work is kept for recovery after a crash.
- Export a diagram as PNG, SVG or PDF, or the whole model as an offline interactive website.

## Simple Space files (.ssp)

A project with a [Simple Space](/simple-space/) is saved as a `.ssp` file by default. It holds the whole space: every level, the text, the highlights and the pictures.

- Inside, it is a ZIP file with the model as JSON (the same format as a `.mdj`) and each picture as a separate image file, stored once even when several blocks use it.
- Large pictures are made smaller when you add them: at most 1024 px on their longest side.
- **File › Save As** can also save a Simple Space as `.mdj`, with the pictures inside the JSON, and OpenUML opens it the same way.
- A `.ssp` file needs OpenUML 0.2.1 or later.
