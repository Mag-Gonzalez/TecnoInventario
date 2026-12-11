# Demostración local

El sitio institucional usa db.sqlite3. Para iniciar el frontend de desarrollo ejecuta `npm run dev -- --host 127.0.0.1` desde frontend. Inicia la API desde backend con `python manage.py runserver 127.0.0.1:8000`.

La demo usa demo.sqlite3 y sirve la última compilación del frontend. Requiere el archivo local equipos_privados.json con los 16 equipos iniciales. No compartas el archivo, las bases ni los reportes descargados.

Para preparar la demo ejecuta `npm run build` desde frontend. Desde backend ejecuta lo siguiente.

```powershell
python manage.py migrate --settings=config.demo
python manage.py restablecer_demo --settings=config.demo
python manage.py runserver 127.0.0.1:8011 --settings=config.demo
```

Para retomar una demo existente ejecuta solo el último comando. Restablecer borra las jornadas y los cambios de prueba. Los identificadores internos de la demo pueden cambiar después del restablecimiento.

Abre http://127.0.0.1:8011 y comprueba la franja amarilla antes de registrar cambios. En Inventario físico inicia el piso 6 en PRUEBA · 6A. En Gestión de equipos consulta las placas y códigos internos de cada grupo.

- Un activo de 6A permite confirmar presencia.
- Uno de 6B muestra una diferencia de dependencia.
- Uno de 7A muestra una diferencia de piso.
- Los activos de prueba sin ubicación y el dado de baja permiten comprobar las advertencias.
- Una lectura desconocida permite ir a Ingreso de equipos. Tras el alta vuelve a la jornada y lee de nuevo el código para verificarlo.

Los adicionales se contabilizan al confirmar presencia. La duración total incluye las pausas. La sesión de avisos de lectura repetida del escáner general dura hasta recargar la pestaña. Cada jornada conserva su control de duplicados en SQLite.

Ambos entornos son locales de desarrollo. No exponer en red ni usar en producción sin autenticación y permisos.
