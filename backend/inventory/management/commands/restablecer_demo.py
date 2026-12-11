from django.core.management.base import BaseCommand, CommandError
from django.conf import settings
from django.db import connection, transaction
from pathlib import Path
from inventory.models import Equipo, Dependencia, Jornada, Lectura, Evento, Movimiento
from .cargar_equipos import leer_equipos


class Command(BaseCommand):
    help = "Restablece exclusivamente la base de demostración."

    @transaction.atomic
    def handle(self, *args, **options):
        archivo = Path(connection.settings_dict["NAME"]).resolve()
        if (
            not getattr(settings, "DEMO", False)
            or archivo != settings.BASE_DIR.resolve() / "demo.sqlite3"
            or archivo.samefile(settings.BASE_DIR / "db.sqlite3")
        ):
            raise CommandError(
                "Solo disponible con --settings=config.demo en demo.sqlite3"
            )
        datos = leer_equipos()
        if len(datos) != 16:
            raise CommandError("Se requieren los 16 registros iniciales.")
        for model in (Lectura, Jornada, Evento, Movimiento, Equipo, Dependencia):
            model.objects.all().delete()
        areas = [
            Dependencia.objects.create(nombre=f"PRUEBA · {piso}{letra}", piso=piso)
            for piso in (6, 7)
            for letra in ("A", "B")
        ]
        for i, registro in enumerate(datos):
            area = areas[(0 if i < 10 else 2) + i % 2]
            Equipo.objects.create(**registro, piso=area.piso, dependencia=area)
        for i in range(3):
            Equipo.objects.create(descripcion=f"PRUEBA · Sin ubicación {i+1}")
        Equipo.objects.create(descripcion="PRUEBA · Retirado", activo=False)
        self.stdout.write("Demostración restablecida.")
