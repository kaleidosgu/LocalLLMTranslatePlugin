# Local LLM Translate Plugin

[Volver al inicio y al índice de idiomas](../../README.md)

Extensión de Chrome que traduce texto seleccionado o páginas web mediante un modelo local con una API compatible con OpenAI. El idioma de destino predeterminado es el chino.

## Funciones

- Selecciona texto y pulsa el icono flotante o `Ctrl + Shift + E` en Chrome para Windows para ver el original y la traducción.
- En la ventana flotante puedes cambiar el idioma de destino, copiar la traducción y sustituir el texto seleccionado en un campo de entrada o área editable.
- El menú contextual permite traducir la página completa, restaurar el original o mostrar un fragmento con su traducción al chino.
- La traducción de página admite vista bilingüe, pausa, reanudación y detención.
- Idiomas de destino: chino, japonés, inglés, coreano, ruso, español, portugués e italiano.

## Instalación

Requiere Chrome 102 o posterior. Es una extensión Manifest V3 escrita en JavaScript, HTML y CSS. No necesita compilación ni dependencias npm.

1. Inicia un servidor local de modelos con API compatible con OpenAI, como Ollama.
2. Abre `chrome://extensions/`, activa el modo desarrollador y pulsa **Cargar descomprimida**. Selecciona la raíz del repositorio, donde se encuentra `manifest.json`.
3. En la ventana de configuración, introduce la URL base de la API y el nombre del modelo. Guarda y prueba la conexión. Para Ollama, usa `http://127.0.0.1:11434/v1`; la API Key puede quedar vacía.
4. Selecciona texto en una página para traducirlo. Puedes cambiar el atajo en `chrome://extensions/shortcuts`.

Solo se aceptan direcciones HTTP(S) locales: `localhost`, `127.0.0.1` y `[::1]`. Si Ollama devuelve HTTP 403, configura `OLLAMA_ORIGINS` como `chrome-extension://ID_de_la_extensión` y reinicia Ollama por completo.

## Desarrollo y pruebas

Para las pruebas se necesita Node.js 18 o posterior. El código no requiere compilación.

```sh
npm run check
npm test
```

No se pueden traducir páginas internas de Chrome ni texto incrustado en imágenes. Si el modelo sigue devolviendo un idioma incorrecto, el fragmento afectado permanece en el idioma original. Consulta la [arquitectura](../architecture.md), la [guía de contribución](../../CONTRIBUTING.md) y la [licencia Apache 2.0](../../LICENSE).
