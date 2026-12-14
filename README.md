# TecnoInventario

Inventario de activos de Tecnoparque SENA. React, Vite y Tailwind CSS en la interfaz. NestJS y Prisma en la API. TypeScript y PostgreSQL en el proyecto activo.

## Primera ejecución

Usa Node.js 26 y npm. Los comandos se ejecutan desde la raíz del repositorio en Linux.

1. Prepara PostgreSQL con dos bases independientes y roles separados. En Ubuntu o Debian puedes instalarlo con `sudo apt install postgresql postgresql-client` y arrancarlo con `sudo systemctl enable --now postgresql`. En el equipo ya preparado, la alternativa local existente se inicia con `npm run db:local` y escucha en el puerto 55432. Deja abierta esa terminal.
2. Copia `server/.env.example` a `server/.env` si aún no existe. Configura las URL institucional y demo, con sus propias credenciales, y genera el secreto de importación con `openssl rand -hex 32`.
3. Instala y aplica las migraciones.

```bash
npm run setup
npm run db:prepare
```

Ejemplo para crear una instalación nueva desde `psql` con un usuario que pueda crear roles y bases.

```sql
CREATE ROLE tecnoinventario_app LOGIN;
\\password tecnoinventario_app
CREATE DATABASE tecnoinventario OWNER tecnoinventario_app;
REVOKE CONNECT ON DATABASE tecnoinventario FROM PUBLIC;

CREATE ROLE tecnoinventario_demo_app LOGIN;
\\password tecnoinventario_demo_app
CREATE DATABASE tecnoinventario_demo OWNER tecnoinventario_demo_app;
REVOKE CONNECT ON DATABASE tecnoinventario_demo FROM PUBLIC;
```

### Carga inicial

```bash
npm run seed
npm run seed:demo
```

El seed institucional usa `server/private/equipos_privados.json`. Si necesitas recrearlo desde el PDF original, instala `poppler-utils` y ejecuta `npm run seed:extract -- "/ruta/al/documento-institucional.pdf"`. El extractor valida cantidad y valor de los bienes individuales. Los campos sin fuente quedan nulos. Repetir el seed conserva los equipos que ya existen. La demo usa 20 equipos ficticios. El PDF, las credenciales, los archivos privados y las exportaciones deben permanecer fuera de Git.

### Importar un listado institucional de texto

Mantén el archivo fuera del repositorio. Pasa la ruta absoluta, la cantidad de equipos y el total esperado con punto decimal. Ejecuta primero la previsualización para comprobar la conciliación y detectar placas existentes.

```bash
npm run import:institutional -- "/ruta/al/listado.txt" 2 2469.12
npm run import:institutional -- "/ruta/al/listado.txt" 2 2469.12 --apply
```

La segunda orden aplica la carga en una sola transacción, exclusivamente en la base institucional. Las placas existentes se omiten y, si difieren de la fuente, se indican los campos en conflicto. La carga deja sin asignar el piso y la dependencia. Aplica las migraciones pendientes con `npm run db:prepare` antes de usar el comando.

## Uso diario

| Comando | Resultado |
| --- | --- |
| `npm run dev` | Abre [Inventario institucional](http://127.0.0.1:5173) con la API en [el puerto 8000](http://127.0.0.1:8000/api/entorno/). |
| `npm run demo` | Compila y sirve la [demostración](http://127.0.0.1:8011) en otra terminal. |
| `npm run db:prepare` | Aplica las migraciones pendientes a ambas bases. |
| `npm run lint` | Comprueba el código de frontend, backend y arranque. |
| `npm run typecheck` | Comprueba los tipos de TypeScript. |
| `npm test` | Migra la base de pruebas y ejecuta las pruebas de integración. Configura `TEST_DATABASE_URL` con una tercera base exclusiva cuyas tablas se pueden limpiar entre casos. |
| `npm run build` | Compila frontend y backend. |

Detén cada comando con **Ctrl+C** en su terminal. `npm run dev` detiene juntos Vite y la API. Para reiniciar, vuelve a ejecutar el mismo comando. Si usas el PostgreSQL local de este equipo, arráncalo primero con `npm run db:local` cuando esté detenido. El clúster persiste en `server/private/postgres17/`. Los servidores de la plataforma escuchan en loopback.

## Prisma Studio

Ejecuta cada comando desde la raíz del repositorio. Prisma Studio toma la URL del entorno correspondiente en `server/.env` y la pasa a Prisma como `DATABASE_URL` solo para ese proceso. PostgreSQL sigue en el puerto 55432 en este equipo.

| Comando | Base | URL |
| --- | --- | --- |
| `npm run studio` | Institucional | [Studio institucional](http://127.0.0.1:5555/) |
| `npm run studio:demo` | Demostración | [Studio demo](http://127.0.0.1:5556/) |
| `npm run studio:test` | Pruebas | [Studio de pruebas](http://127.0.0.1:5557/) |

Puedes abrir las tres instancias en terminales distintas. Usa **Ctrl+C** en la terminal correspondiente para detener Studio.

## Probar un lector

1. Conecta el lector USB o empareja el lector Bluetooth y selecciona el modo teclado HID en el dispositivo.
2. Abre **Escáner** en la demo. En **Etiquetas**, selecciona un activo de prueba e imprime su Code 128, o usa su código escrito como control.
3. Enfoca el campo **Placa o identificador interno**. Escanea con terminador **Enter** o **Tab**. Si el lector envía solo el código, pulsa **Buscar**.
4. Abre **Diagnóstico del lector** para ver código, longitud, terminador y resultado. En la demo también puedes simular un código conocido o desconocido con consultas reales a la API.
5. Para el levantamiento inicial entra en **Localizar equipos**, indica el piso y, si corresponde, la dependencia. Revisa cada identificación y confirma antes de guardar. En **Inventario físico**, inicia una jornada por piso y cambia la dependencia durante el recorrido si corresponde. **Confirmar presencia** registra la verificación. **Confirmar y corregir ubicación** también cambia la ubicación previa.

La API local conserva el alcance de desarrollo. Para revisar el respaldo histórico, usa la etiqueta Git `checkpoint/pre-typescript-postgresql`.

## Despliegue en producción (subcarpeta + systemd + Tailscale)

Consulta la guía completa en [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

Resumen rápido con `Makefile`:

```bash
make install                     # Instala dependencias fijadas (lockfiles) y genera Prisma Client
BASE_PATH=/tecnoinventario make build  # Compila backend y frontend con prefijo de subcarpeta
make test                        # Ejecuta typecheck, lint y pruebas de integración
make deploy                      # Compila, migra y reinicia el servicio systemd
make logs                        # Muestra los últimos 50 registros de journalctl
```

La aplicación escucha exclusivamente en `127.0.0.1:8000` (sin abrir puertos en el firewall) y se publica bajo una subcarpeta (por ejemplo `/tecnoinventario`) mediante `tailscale serve`.
