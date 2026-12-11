import json

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from inventory.models import Equipo


def leer_equipos():
    archivo = settings.BASE_DIR / "equipos_privados.json"
    if not archivo.exists():
        raise CommandError("Falta el archivo local equipos_privados.json")
    return json.loads(archivo.read_text(encoding="utf-8"))


class Command(BaseCommand):
    help = "Carga inicial de los 16 equipos reales del inventario."

    @transaction.atomic
    def handle(self, *args, **options):
        creados = 0
        actualizados = 0
        equipos = leer_equipos()
        for datos in equipos:
            placa = datos["placa"]
            _, created = Equipo.objects.update_or_create(
                placa=placa,
                defaults=datos,
            )
            if created:
                creados += 1
            else:
                actualizados += 1

        self.stdout.write(
            self.style.SUCCESS(
                f"Carga completada. Creados: {creados}. Actualizados: {actualizados}. Total: {len(equipos)}."
            )
        )
