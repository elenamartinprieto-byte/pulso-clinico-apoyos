# Pulso Clínico & Apoyos

Portal web estático, gratuito y autoactualizable cada día con **GitHub Actions** y **GitHub Pages**, enfocado en:

1. **Evidencia en Fisioterapia** (parálisis cerebral, rehabilitación motora, espasticidad, postura, movilidad y guías clínicas).
2. **Grandes Necesidades de Apoyo** (pluridiscapacidad, restos funcionales, causa-efecto, micropulsadores, comunicación aumentativa/alternativa y participación en el entorno).
3. **Impresión 3D y Ayudas Técnicas** (productos de apoyo de bajo coste, diseño abierto, nivel técnico intermedio y casos aplicables en consulta o centro).

---

## Estructura del proyecto

```text
portal-fisioterapia-apoyo/
├── .github/
│   └── workflows/
│       └── update.yml        # Flujo diario automático (GitHub Actions)
├── data/
│   └── content.json          # Base de datos JSON (actualizada automáticamente)
├── scripts/
│   └── fetch_content.py      # Recopilador sin APIs de pago (PubMed/Europe PMC + RSS)
├── index.html                # Estructura accesible de la web
├── styles.css                # Diseño editorial claro/oscuro y responsive
├── app.js                    # Buscador, filtros, favoritos e IA local (Gemini Nano)
└── README.md                 # Esta guía paso a paso
```

---

## Guía paso a paso para publicarla gratis en GitHub

### 1. Crear el repositorio en GitHub y subir los archivos
1. Entra en [github.com](https://github.com) e inicia sesión (o crea una cuenta gratuita).
2. Pulsa el botón **`+`** arriba a la derecha y elige **New repository**.
3. Ponle un nombre sencillo sin espacios, por ejemplo: `pulso-clinico-apoyos`.
4. Selecciona **Public** (necesario para GitHub Pages gratuito) y pulsa **Create repository**.
5. En la pantalla siguiente, haz clic en el enlace **uploading an existing file**.
6. Arrastra **todos los archivos y carpetas** de `portal-fisioterapia-apoyo/` (asegúrate de incluir la carpeta oculta `.github/workflows/update.yml`, `data/`, `scripts/`, `index.html`, `styles.css` y `app.js`).
   - *Consejo en Mac:* si no ves la carpeta `.github` en el Finder, pulsa **`Cmd + Shift + .`** (punto) para mostrar archivos ocultos antes de arrastrarla.
7. Escribe un mensaje como `Primera versión de la web` y pulsa **Commit changes**.

### 2. Activar GitHub Pages (tu URL pública gratuita)
1. Dentro de tu repositorio, entra en la pestaña **Settings** (arriba).
2. En el menú lateral izquierdo, haz clic en **Pages**.
3. En el apartado **Build and deployment**:
   - **Source**: selecciona `Deploy from a branch`.
   - **Branch**: elige `main` y carpeta `/ (root)`.
4. Pulsa **Save**.
5. Espera 1 o 2 minutos y recarga la página: arriba aparecerá tu enlace público (algo como `https://tu-usuario.github.io/pulso-clinico-apoyos/`).

### 3. Activar permisos de escritura de GitHub Actions (para que se actualice sola)
1. Ve a **Settings → Actions → General**.
2. Baja hasta la sección **Workflow permissions**.
3. Marca la opción **Read and write permissions** y pulsa **Save**.
4. Ahora ve a la pestaña **Actions** (arriba), selecciona **Actualizar contenidos diariamente** en la izquierda y pulsa **Run workflow → Run workflow** para probar tu primera actualización automática al instante.
5. A partir de ese momento, GitHub ejecutará el script cada mañana automáticamente y actualizará la web sin que tengas que hacer nada.

### 4. Activar Gemini Nano en Google Chrome (opcional, para resúmenes locales en español)
Gemini Nano funciona de forma experimental en **Google Chrome de escritorio** (macOS, Windows o Linux con al menos ~22 GB libres y GPU compatible):

1. Abre Google Chrome actualizado y escribe en la barra de direcciones:
   - `chrome://flags/#optimization-guide-on-device-model` → selecciona **Enabled BypassPerfRequirement**.
   - `chrome://flags/#prompt-api-for-gemini-nano` → selecciona **Enabled**.
   - `chrome://flags/#summarization-api-for-gemini-nano` → selecciona **Enabled**.
2. Pulsa **Relaunch** para reiniciar Chrome.
3. Abre `chrome://components`, busca **Optimization Guide On Device Model** y pulsa **Check for update** para descargar el modelo local si aún no se ha bajado.
4. Al recargar tu web, verás el indicador **`Gemini Nano listo (IA local)`** en la cabecera y el botón **«Resumir / Traducir (IA local)»** en cada tarjeta.
5. Si usas el móvil o un navegador sin Gemini Nano, la web funciona igualmente sin errores y ofrece un enlace directo **«Traducir fuente»** en los artículos en inglés.
