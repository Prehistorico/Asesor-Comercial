# Tuali Asesor — Frontend

Frontend para el asesor comercial inteligente. Conecta directamente con el backend en `localhost:4000`.

## Cómo usarlo

### Opción A — Abrir directamente (sin servidor)
Abre `index.html` en el navegador. **Importante**: el navegador bloqueará las peticiones al backend por CORS si abres el archivo como `file://`. Usa la Opción B.

### Opción B — Servidor local (recomendado)
```bash
# Con Node.js
npx serve .

# Con Python
python3 -m http.server 8080

# Con VS Code
Instala "Live Server" y haz clic en "Go Live"
```

Luego abre `http://localhost:8080` (o el puerto que te dé).

### Backend
Asegúrate de que tu backend esté corriendo:
```bash
cd tu-proyecto-backend
npm run dev
# → Servidor en http://localhost:4000
```

## Estructura

```
tuali-frontend/
├── index.html   → HTML / estructura de pantallas
├── styles.css   → Diseño completo (tokens, componentes, animaciones)
├── api.js       → Capa de comunicación con el backend
└── app.js       → Lógica de la app, estado, renderizado
```

## Cambiar URL del backend

Si tu backend corre en otro puerto o servidor, edita la primera línea de `api.js`:
```js
const BASE_URL = 'http://localhost:4000'; // ← cambia aquí
```

## Flujo de uso

1. Ingresa el ID del cliente (ej. `CUS10000`)
2. La app carga el perfil automáticamente (o lo analiza si no existe)
3. En **Inicio** → ve el ciclo de reposición, top productos, crecimiento
4. En **Consejos** → genera y responde recomendaciones (el asesor aprende con cada respuesta)
5. En **Metas** → crea metas de negocio y monitorea el progreso
6. En **Análisis** → ve la tasa de aceptación y los pesos aprendidos por el asesor

## Pantallas

| Pantalla | Descripción |
|----------|-------------|
| Login | Entrada por ID de cliente, auto-login con localStorage |
| Inicio | Ciclo de reorden, consejo top, SKUs más vendidos, crecimiento, benchmark |
| Consejos | Lista completa de recomendaciones con feedback |
| Metas | Crear y monitorear metas de ventas, ticket, frecuencia |
| Análisis | Dashboard de aprendizaje del asesor |
