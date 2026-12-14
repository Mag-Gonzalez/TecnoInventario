# Despliegue en producción (systemd + Tailscale Serve en subcarpeta)

## Requisitos del sistema
- Linux con `systemd` (probado en Ubuntu 26.04 LTS)
- Node.js 26+ y npm 11+
- PostgreSQL 17 (local en `127.0.0.1:55432` o servicio `postgresql` del sistema)
- Tailscale instalado y autenticado en la tailnet

## 1. Configuración de variables de entorno
Copia `.env.example` a `server/.env` y completa las credenciales reales:
- `APP_ENV=institutional`
- `PORT=8000`
- `BASE_PATH=/tecnoinventario`
- `SERVE_STATIC=true`
- `INSTITUTIONAL_DATABASE_URL`, `DEMO_DATABASE_URL`, `IMPORT_SECRET`

## 2. Compilación con prefijo de subcarpeta
```bash
make install
BASE_PATH=/tecnoinventario make build
```
Vite compila los assets con `base: "/tecnoinventario/"`, React Router usa `basename="/tecnoinventario"` y las llamadas a la API usan `${BASE_PATH}/api/...`. NestJS sirve `frontend/dist` y `/api/*` escuchando exclusivamente en `127.0.0.1:8000`.

## 3. Instalación de servicios systemd
```bash
sudo cp deploy/tecnoinventario-db.service /etc/systemd/system/
sudo cp deploy/tecnoinventario.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now tecnoinventario-db tecnoinventario
sudo systemctl status tecnoinventario --no-pager
curl -I http://127.0.0.1:8000/
```

## 4. Publicación en Tailscale Serve (tailnet privada)
```bash
sudo tailscale serve --bg --set-path /tecnoinventario http://127.0.0.1:8000
tailscale serve status
```
Verifica en el panel de administración de Tailscale (`https://login.tailscale.com/admin`):
- **DNS → MagicDNS**: habilitado.
- **DNS → HTTPS Certificates**: habilitado.
- **Access Controls (ACL)** *(solo si deseas habilitar Funnel público)*: incluir `"funnel"` en `nodeAttrs` para el nodo.

### Exponer a Internet con Funnel (solo bajo confirmación explícita)
```bash
sudo tailscale funnel --bg --set-path /tecnoinventario 8000
tailscale funnel status
```

### Revertir publicación
```bash
sudo tailscale serve --set-path /tecnoinventario off
```
