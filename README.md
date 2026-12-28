# Plan SG

App web (PWA) para llevar entre dos personas: entrenos con series y kilos, menú semanal, objetivos de calorías y proteína, lista de la compra automática y compartida, peso y progreso, y notificaciones (recordatorios y frases motivadoras).

- Un solo contenedor Node 22 sin frameworks, base de datos SQLite en `./data/plan.db`.
- Cuentas separadas: la del `.env` (`APP_USER`) es la del administrador y dentro puede haber varias personas. Cada amigo invitado tiene su propia cuenta, contraseña y datos.
- Las rutinas y los platos se editan desde la app (Ajustes → Plantillas).

## Probar en local

```bash
npm ci
npm run dev        # http://localhost:3000  · usuario: casa · contraseña: dev
npm test
```

## Instalar en la VPS (una vez)

Requisitos: Docker con el plugin compose, y un dominio o subdominio apuntando a la IP de la VPS (las notificaciones necesitan HTTPS).

```bash
sudo mkdir -p /opt/plan-sg && sudo chown $USER /opt/plan-sg
cd /opt/plan-sg
git clone https://github.com/administracontrol-max/plan-sg .   # o deja que lo copie GitHub Actions
cp .env.example .env && nano .env                               # dominio, usuario, contraseña
docker compose up -d --build
```

Caddy saca el certificado HTTPS solo. Si la VPS ya tiene nginx u otro proxy, quita el servicio `caddy` de `docker-compose.yml` y redirige tu proxy al puerto 3000 del servicio `app`.

## Despliegue automático

Cada push a `main` pasa las pruebas y, si están configurados, copia el código a la VPS y reinicia el contenedor. En GitHub → Settings → Secrets and variables → Actions:

| Tipo | Nombre | Valor |
| --- | --- | --- |
| Secret | `VPS_HOST` | IP o dominio de la VPS |
| Secret | `VPS_USER` | usuario SSH (con permiso para usar Docker) |
| Secret | `VPS_SSH_KEY` | clave privada SSH de despliegue |
| Secret | `VPS_PORT` | opcional, por defecto 22 |
| Secret | `VPS_PATH` | opcional, por defecto `/opt/plan-sg` |
| Variable | `DEPLOY_ENABLED` | `true` |

El `.env` y la carpeta `data` de la VPS nunca se tocan al desplegar.

## Copias de seguridad

Todo está en `data/plan.db`. Basta con copiar esa carpeta, por ejemplo con un cron diario:

```bash
0 4 * * * cd /opt/plan-sg && sqlite3 data/plan.db ".backup data/backup-$(date +\%u).db"
```

## Invitar amigos

En Ajustes → «Invitar amigos», el administrador crea un enlace de un solo uso (caduca a los 7 días). Quien lo abre elige usuario y contraseña y empieza con su propio panel. Desde ahí también se anulan enlaces, se crea un enlace para una contraseña nueva (caduca a los 2 días) y se dan de baja cuentas, lo que borra sus datos.

Solo el administrador puede actualizar la app, cambiar el catálogo de Mercadona y usar la estimación con IA.

## Notificaciones en el móvil

1. Abre la web en el móvil e inicia sesión.
2. Instálala: Android → menú → «Instalar app»; iPhone → Compartir → «Añadir a pantalla de inicio» y ábrela desde el icono.
3. Ajustes → «Activar notificaciones en este móvil». Cada persona en su teléfono.

## Créditos

Fotos de los ejercicios: [free-exercise-db](https://github.com/yuhonas/free-exercise-db) (Unlicense / dominio público). Uso privado.
