# Porra Mundial 2026

Web pública para jugar una porra del Mundial con amigos, basada en el Excel `Excel-Mundial-2026.xlsx`.

Incluye:

- Frontend React + Vite.
- API serverless con Azure Functions.
- Base de datos sencilla con Azure Table Storage.
- Registro de jugadores con código de invitación.
- Panel de jugador para pronósticos.
- Panel de administrador para resultados reales, cierre de la porra y exportación JSON.
- Clasificación automática por puntos.
- Script para volver a importar los datos del Excel.

## Reglas de puntos incluidas

Puedes cambiarlas en `src/data/tournamentData.json` y `api/data/tournamentData.json`.

```json
{
  "exactScore": 3,
  "correctOutcome": 1,
  "knockoutWinner": 2,
  "groupExactPosition": 2,
  "qualifiedExactTeam": 2,
  "champion": 8,
  "runnerUp": 5,
  "thirdPlace": 4,
  "award": 3
}
```

El Excel subido parece ser la plantilla de jugador; no incluye el Excel de administrador con las reglas exactas de puntuación. Por eso esta web trae reglas configurables que cubren todas las secciones de la hoja `Pool`.

## Estructura

```text
.
├── api/                         # Azure Functions
│   ├── data/tournamentData.json
│   └── src/
├── src/                         # React/Vite
│   └── data/tournamentData.json
├── scripts/import_excel.py       # Importador del Excel a JSON
├── staticwebapp.config.json
└── .github/workflows/azure-static-web-apps.yml
```

## Desarrollo local

### 1. Instala requisitos

- Node.js 20 o superior.
- npm.
- Azure Functions Core Tools si quieres levantar el API local.
- Azure Static Web Apps CLI si quieres simular Azure en local.

### 2. Instala dependencias

```bash
npm install
cd api
npm install
cd ..
```

### 3. Configura el API local

Copia el ejemplo:

```bash
cp api/local.settings.example.json api/local.settings.json
```

Para probar sin Azure Storage, deja `LOCAL_STORE_PATH`: el API guardará en un JSON local. Para probar con Azure Storage, añade `STORAGE_CONNECTION_STRING` en `api/local.settings.json`.

### 4. Arranca local

Terminal 1:

```bash
npm run dev
```

Terminal 2, desde la raíz del proyecto:

```bash
npx @azure/static-web-apps-cli start http://localhost:5173 --api-location api
```

Abre la URL que muestre la CLI, normalmente `http://localhost:4280`.

## Importar de nuevo el Excel

Copia tu Excel en la raíz o usa una ruta absoluta:

```bash
python scripts/import_excel.py Excel-Mundial-2026.xlsx
```

Esto actualiza:

- `src/data/tournamentData.json`
- `api/data/tournamentData.json`

Después haz commit y push.

## Despliegue en GitHub + Azure

### 1. Sube el proyecto a GitHub

```bash
git init
git add .
git commit -m "Porra Mundial 2026"
git branch -M main
git remote add origin https://github.com/TU_USUARIO/TU_REPO.git
git push -u origin main
```

### 2. Crea recursos en Azure con CLI

Cambia los nombres por los tuyos. El nombre de Storage debe ser único globalmente y solo puede usar minúsculas y números.

```bash
az login
az group create --name rg-porra-mundial --location westeurope

az storage account create \
  --name porramundial2026store \
  --resource-group rg-porra-mundial \
  --location westeurope \
  --sku Standard_LRS

CONN=$(az storage account show-connection-string \
  --name porramundial2026store \
  --resource-group rg-porra-mundial \
  --query connectionString \
  --output tsv)
```

### 3. Crea la Azure Static Web App

Opción portal:

1. Azure Portal > Create a resource > Static Web App.
2. Conecta tu cuenta de GitHub.
3. Elige tu repositorio y rama `main`.
4. Build preset: `React` o `Custom`.
5. App location: `/`.
6. API location: `api`.
7. Output location: `dist`.
8. Crea el recurso.

Azure puede crear automáticamente un workflow. Si lo crea, puedes usarlo en lugar del workflow incluido. Si usas el workflow incluido, guarda el deployment token en GitHub como `AZURE_STATIC_WEB_APPS_API_TOKEN`.

### 4. Configura variables de entorno en Azure Static Web Apps

Desde Azure Portal: Static Web App > Configuration > Application settings.

Añade:

```text
ADMIN_CODE=un-codigo-admin-largo
PUBLIC_JOIN_CODE=codigo-que-daras-a-tus-amigos
TOKEN_SECRET=un-secreto-aleatorio-largo
STORAGE_CONNECTION_STRING=<valor de CONN>
TABLE_NAME=MundialPorra
```

También puedes hacerlo con CLI:

```bash
az staticwebapp appsettings set \
  --name TU_STATIC_WEB_APP \
  --resource-group rg-porra-mundial \
  --setting-names \
  "ADMIN_CODE=un-codigo-admin-largo" \
  "PUBLIC_JOIN_CODE=codigo-que-daras-a-tus-amigos" \
  "TOKEN_SECRET=un-secreto-aleatorio-largo" \
  "STORAGE_CONNECTION_STRING=$CONN" \
  "TABLE_NAME=MundialPorra"
```

### 5. Comprueba el despliegue

1. Ve a la URL pública de Azure Static Web Apps.
2. Crea un jugador usando `PUBLIC_JOIN_CODE`.
3. Rellena algunos pronósticos y guarda.
4. Entra en la pestaña Admin con `ADMIN_CODE`.
5. Introduce un resultado real.
6. Mira la pestaña Clasificación.

## Cómo jugar con amigos

1. Define el `PUBLIC_JOIN_CODE`.
2. Comparte la URL pública y el código con tus amigos.
3. Antes del primer partido, entra como Admin y marca `Cerrar porra a cambios`.
4. Durante el torneo, mete resultados reales en Admin.
5. La clasificación se recalcula automáticamente.

## Personalización rápida

- Cambiar puntos: edita `scoringRules` en ambos JSON (`src/data` y `api/data`).
- Cambiar textos/estilo: edita `src/App.jsx` y `src/styles.css`.
- Cambiar equipos/partidos: edita el Excel y ejecuta `python scripts/import_excel.py ...`.
- Quitar código de invitación: elimina `PUBLIC_JOIN_CODE` de las app settings.

## Seguridad práctica para una porra de amigos

Este proyecto usa códigos simples (`PUBLIC_JOIN_CODE` y `ADMIN_CODE`) para mantenerlo fácil. Para una porra grande o con dinero, conviene añadir autenticación real con proveedores de Azure Static Web Apps o Microsoft Entra ID.
