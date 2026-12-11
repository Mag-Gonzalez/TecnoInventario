from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from io import BytesIO
from unittest.mock import patch

from django.core.files.uploadedfile import SimpleUploadedFile
from openpyxl import load_workbook, Workbook
from rest_framework.test import APITestCase

from .models import Dependencia, Equipo, Movimiento


class EtapaTresTests(APITestCase):
    endpoint = "/api/equipos/importar/"

    def setUp(self):
        self.equipo = Equipo.objects.create(placa="001")
        self.area = Dependencia.objects.create(piso=6,nombre="Prueba")
        self.url = "/api/equipos/placa/001/ubicacion/"
        self.destino = {"piso": 6, "dependencia": self.area.id}

    def test_parcial_rechazado(self):
        for url in (self.url, f"/api/equipos/{self.equipo.pk}/"):
            for datos in ({"piso": 6}, {"dependencia": self.area.pk}, {"piso": None, "dependencia": None}):
                self.assertEqual(self.client.patch(url, datos, format="json").status_code, 400)
        self.assertFalse(Movimiento.objects.exists())

    def test_historial_sin_repeticiones(self):
        otra = Dependencia.objects.create(piso=7,nombre="Otro piso")
        for piso in [6, 6, 7]:
            r = self.client.patch(self.url, {"dependencia":otra.id if piso==7 else self.area.id, "piso": piso})
            self.assertEqual(r.status_code, 200)
        self.area.nombre = "Otro"
        self.area.save()
        rows = self.client.get(f"/api/equipos/{self.equipo.pk}/historial/").json()
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]["piso_anterior"], 6)
        self.assertEqual(rows[0]["piso_nuevo"], 7)
        self.assertEqual(rows[0]["dependencia_anterior"], "Prueba")
        self.assertIsNone(rows[1]["piso_anterior"])
        self.assertTrue(rows[0]["fecha"])

    def test_fallo_revierte_equipo(self):
        with patch.object(Movimiento.objects, "create", side_effect=RuntimeError):
            with self.assertRaises(RuntimeError):
                self.client.patch(self.url, self.destino)
        self.equipo.refresh_from_db()
        self.assertIsNone(self.equipo.piso)

    def test_destino_desactualizado(self):
        self.client.patch(self.url, self.destino)
        r = self.client.patch(self.url, {**self.destino, "piso": 7, "anterior": [None, None]}, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertEqual(Movimiento.objects.count(), 1)

    def subir(self, contenido, token=None, nombre="datos.csv"):
        data = {"archivo": SimpleUploadedFile(nombre, contenido)}
        if token is not None:
            data["confirmar"] = token
        return self.client.post(self.endpoint, data, format="multipart")

    def test_csv(self):
        datos = b"placa;fecha_adquisicion;valor_ingreso;piso;dependencia\n0002;31/12/2025;112,31;6;Prueba"
        token = self.subir(datos).json()["token"]
        self.assertTrue(token)
        self.assertEqual(Equipo.objects.count(), 1)
        self.assertEqual(self.subir(datos + b"2", token).status_code, 400)
        self.assertEqual(self.subir(datos, token).status_code, 201)
        self.assertEqual(self.subir(datos, token).status_code, 400)
        equipo = Equipo.objects.get(placa="0002")
        self.assertEqual(str(equipo.valor_ingreso), "112.31")
        self.assertEqual(equipo.movimientos.count(), 1)

    def test_errores(self):
        datos = b"placa,fecha_adquisicion,valor_ingreso\n001,,\n002,,\n002,,\n003,2025-02-29,\n004,,12.345\n005,,-1"
        resultado = self.subir(datos).json()
        self.assertFalse(resultado["token"])
        self.assertEqual(sum(bool(f["error"]) for f in resultado["filas"]), 5)
        self.assertEqual(Equipo.objects.count(), 1)
        self.assertEqual(self.subir(b"error\n1").status_code, 400)
        self.assertEqual(self.subir(b"archivo", nombre="datos.xlsx").status_code, 400)

    def test_excel(self):
        libro = Workbook()
        libro.active.append(["Placa", "Descripción"])
        libro.active.append(["0002", "Prueba"])
        archivo = BytesIO()
        libro.save(archivo)
        contenido = archivo.getvalue()
        token = self.subir(contenido, nombre="datos.xlsx").json()["token"]
        self.assertEqual(self.subir(contenido, token, "datos.xlsx").status_code, 201)
        self.client.patch(self.url, self.destino)
        xlsx = self.client.get("/api/equipos/exportar/")
        rows = list(load_workbook(BytesIO(xlsx.content)).active.values)
        self.assertEqual(len(rows), 3)
        self.assertEqual(rows[1][3], "0002")
        self.assertEqual(rows[2][-2:], (6, "Prueba"))

    def test_limites_de_adquisicion(self):
        hoy = datetime.now(ZoneInfo("America/Bogota")).date()
        manana = hoy + timedelta(days=1)
        ruta = f"/api/equipos/{self.equipo.pk}/"
        for campo, valor in [("valor_ingreso", "99.99"), ("fecha_adquisicion", manana.isoformat())]:
            datos = {campo: valor}
            for respuesta in (
                self.client.post("/api/equipos/", {"placa": "NUEVA", **datos}),
                self.client.patch(ruta, datos),
            ):
                self.assertEqual(respuesta.status_code, 400)
                self.assertIn(campo, respuesta.data)
            archivo = f"placa,{campo}\nNUEVA,{valor}".encode()
            self.assertFalse(self.subir(archivo).json()["token"])
        respuesta = self.client.patch(ruta, {"fecha_adquisicion": hoy.isoformat(), "valor_ingreso": "100"})
        self.assertEqual(respuesta.status_code, 200)
