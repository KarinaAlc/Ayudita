# Dashboard de posgrado: MGPP y MCPRI

Sitio estático (HTML, CSS y JavaScript) con el embudo de admisión y los perfiles de estudiantes de MGPP y MCPRI. No necesita servidor: funciona en GitHub Pages.

## Qué contiene

- `index.html`: la página.
- `assets/`: estilos, lógica del dashboard y librerías (Chart.js 4.6.3, chartjs-plugin-datalabels 2.2.0, Leaflet 1.9.4).
- `data/datos.js`: **solo datos agregados** (conteos y sumas por periodo de admisión, modalidad y condición). No hay nombres, DNI, códigos ni filas individuales.
- `herramientas/build_data.py`: script que regenera `data/datos.js` a partir de las bases limpias.

## Publicar en GitHub Pages

1. Crea un repositorio en GitHub (puede ser público o privado con Pages habilitado).
2. Sube **el contenido de esta carpeta** (no la carpeta contenedora) a la rama `main`.
3. En el repositorio: **Settings → Pages → Build and deployment → Source: Deploy from a branch**, rama `main`, carpeta `/ (root)`. Guarda.
4. En uno o dos minutos el sitio queda en `https://<tu-usuario>.github.io/<nombre-del-repo>/`.

Enlaces directos a cada programa y sección: `#mgpp/embudo`, `#mcpri/laboral`, `#mgpp/desempeno`, etc.

## Actualizar los datos

1. Ten en una misma carpeta (fuera del repositorio) `MGPP_2026-2_limpio.xlsx`, `MCPRI_2026-2_limpio.xlsx` y `Registro_de_cambios_y_pendientes.xlsx`.
2. Ejecuta (Python 3 con pandas y openpyxl):

   ```
   python3 herramientas/build_data.py /ruta/a/la/carpeta data/datos.js
   ```

3. Sube el nuevo `data/datos.js`. Si cambia el semestre de corte, edita `CORTE` en el script.

**Importante:** no subas los Excel al repositorio. Contienen nombres y DNI, y GitHub Pages es público. El archivo `.gitignore` ya bloquea `.xlsx`, `.xls` y `.csv`.

## Ver el sitio en tu computadora

Abre una terminal en esta carpeta y ejecuta `python3 -m http.server`, luego entra a `http://localhost:8000`. (Abrir `index.html` con doble clic también funciona en la mayoría de navegadores.)
