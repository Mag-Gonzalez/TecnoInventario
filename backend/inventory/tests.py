from unittest.mock import patch
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APITestCase

from .models import Dependencia, Equipo


class EquipoAPITests(APITestCase):
    def setUp(self):
        self.dependencia = Dependencia.objects.create(piso=6,nombre="Laboratorio Redes")
        self.equipo = Equipo.objects.create(
            regional="5",
            centro="001000",
            modulo="INVE",
            placa="00100000001",
            descripcion="CAMARA",
            bodega="Prueba",
            valor_ingreso="100.00",
        )

    def test_busqueda_exacta_por_placa(self):
        response = self.client.get("/api/equipos/placa/00100000001/")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["placa"], "00100000001")
        self.assertEqual(response.data["descripcion"], "CAMARA")
        self.assertIsNone(response.data["piso"])
        self.assertIsNone(response.data["dependencia"])

    def test_busqueda_placa_inexistente(self):
        response = self.client.get("/api/equipos/placa/00000000000/")

        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_placa_duplicada_no_se_permite(self):
        payload = {
            "regional": "5",
            "centro": "001000",
            "modulo": "INVE",
            "placa": "00100000001",  # ya existe
            "descripcion": "CAMARA DUPLICADA",
        }
        response = self.client.post("/api/equipos/", payload, format="json")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("placa", response.data)
        self.assertEqual(Equipo.objects.filter(placa="00100000001").count(), 1)

    def test_actualizar_ubicacion_por_placa(self):
        payload = {"piso": 6, "dependencia": self.dependencia.id}
        response = self.client.patch(
            "/api/equipos/placa/00100000001/ubicacion/",
            payload,
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.equipo.refresh_from_db()
        self.assertEqual(self.equipo.piso, 6)
        self.assertEqual(self.equipo.dependencia_id, self.dependencia.id)
        self.assertEqual(response.data["dependencia_nombre"], "Laboratorio Redes")

    def test_actualizar_ubicacion_placa_inexistente(self):
        response = self.client.patch(
            "/api/equipos/placa/99999999999/ubicacion/",
            {"piso": 7},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_piso_invalido_rechazado(self):
        response = self.client.patch(
            "/api/equipos/placa/00100000001/ubicacion/",
            {"piso": 5},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("piso", response.data)

    def test_listar_y_registrar_equipos(self):
        list_response = self.client.get("/api/equipos/")
        self.assertEqual(list_response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(list_response.data), 1)

        payload = {
            "regional": "5",
            "centro": "001000",
            "modulo": "INVE",
            "placa": "00100000002",
            "descripcion": "UPS",
            "bodega": "Prueba",
            "valor_ingreso": "200.41",
        }
        create_response = self.client.post("/api/equipos/", payload, format="json")
        self.assertEqual(create_response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(Equipo.objects.count(), 2)


class CargaInicialCommandTests(TestCase):
    @patch("inventory.management.commands.cargar_equipos.leer_equipos", return_value=[{"placa": str(i)} for i in range(16)])
    def test_comando_carga_inicial_crea_16_equipos(self, _leer):
        from django.core.management import call_command
        from io import StringIO

        out = StringIO()
        call_command("cargar_equipos", stdout=out)

        self.assertEqual(Equipo.objects.count(), 16)
        self.assertIn("Creados: 16", out.getvalue())

        # Idempotencia: segunda ejecución no duplica
        out2 = StringIO()
        call_command("cargar_equipos", stdout=out2)
        self.assertEqual(Equipo.objects.count(), 16)
        self.assertIn("Actualizados: 16", out2.getvalue())
