# BCPOS Bridge Lite

Bridge compacto para enviar ventas a Business Central con perfiles por tenant/empresa y UI simple.

## Requisitos

- Node.js 18+
- Acceso a la base de datos SQL Server (si vas a procesar pendientes)

## Configuración

1. Copia `.env.example` a `.env` y completa credenciales.
2. Abre la UI en `http://localhost:3000`.
3. Configura perfiles en la sección **Editar Perfil**.

## Endpoints

- `GET /api/health`
- `GET /api/config`
- `PUT /api/config`
- `POST /api/config/active`
- `POST /api/send`
- `POST /api/transactions/process`
- `GET /api/logs`
- `DELETE /api/logs`

## Notas

- El envío automático se activa con `ENABLE_SEND=true`.
- `ALLOWED_TRANSACTION_TYPES` filtra transacciones por tipo. Por defecto `1,3` (ventas y notas de crédito).
- Para notas de crédito (`Transaction Type = 3`) se envía `Document_Type = NC` (BC lo mapea a Credit Memo).
- Los errores incluyen `request-id` cuando BC lo devuelve.
