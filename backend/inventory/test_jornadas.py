from rest_framework.test import APITestCase
from .models import Equipo, Dependencia, Jornada


class RecorridoTests(APITestCase):
    def setUp(self):
        self.a = Dependencia.objects.create(nombre="A", piso=6)
        self.b = Dependencia.objects.create(nombre="B", piso=7)
        self.c = Dependencia.objects.create(nombre="C", piso=6)
        for placa, area in [("X", self.a), ("Y", self.b), ("Z", self.c)]:
            Equipo.objects.create(placa=placa, dependencia=area, piso=area.piso)
        Equipo.objects.create(placa="S")
        Equipo.objects.create(placa="B", activo=False)
        self.ruta = "/api/jornadas/"
        self.datos = {"piso": 6, "dependencia": self.a.id}
        self.j = self.client.post(self.ruta, self.datos, format="json").data

    def op(self, accion, status=200, **kw):
        r = self.client.post(
            self.ruta + str(self.j["id"]) + "/",
            {**self.datos, "accion": accion, **kw},
            format="json",
        )
        self.assertEqual(r.status_code, status, r.data)
        return r.data

    def test_recorrido(self):
        self.assertEqual(self.client.post(self.ruta, self.datos).status_code, 400)
        self.assertEqual(
            self.client.post(
                self.ruta, {"piso": 7, "dependencia": self.b.pk}
            ).status_code,
            201,
        )
        self.op("pausar")
        self.op("leer", 400, codigo="X")
        self.op("reanudar")
        for codigo, novedad in [
            ("X", ""),
            ("Y", "Otro piso"),
            ("Z", "Otra dependencia"),
            ("S", "Sin ubicación"),
            ("B", "Baja"),
            ("U", "Desconocido"),
        ]:
            r = self.op("leer", codigo=codigo)
            self.assertEqual(r["lecturas"][0]["novedad"], novedad)
            if codigo in ["B", "U"]:
                self.op("confirmar", 400, lectura=r["lectura"])
                continue
            if codigo == "Y":
                self.assertEqual(Equipo.objects.get(placa=codigo).piso, 7)
            self.op("confirmar", lectura=r["lectura"], corregir=True)
            self.op("confirmar", 400, lectura=r["lectura"])
            self.assertTrue(
                self.op("leer", codigo=Equipo.objects.get(placa=codigo).interno)[
                    "repetida"
                ]
            )
        final = self.op("finalizar")
        self.assertEqual(
            (final["verificados"], final["adicionales"], final["inconsistencias"]),
            (2, 2, 5),
        )
        self.op("leer", 400, codigo="X")
        e = Equipo.objects.get(placa="X")
        e.placa = "NUEVA"
        e.save()
        self.assertEqual(self.client.get(self.ruta).data[-1], final)

    def test_cambio_dependencia(self):
        self.op("dependencia", dependencia=self.c.pk)
        self.assertEqual(Jornada.objects.get().dependencia, self.c)
        self.op("leer", 400, codigo="Z")
        self.assertFalse(
            self.op("leer", codigo="Z", dependencia=self.c.pk)["lecturas"][0]["novedad"]
        )
        self.assertEqual(len(self.op("finalizar")["pendientes"]), 2)

    def test_reportes(self):
        from io import BytesIO
        from openpyxl import load_workbook

        self.op("leer", codigo="U")
        for tipo, cantidad in [
            ("pendientes", 2),
            ("inconsistencias", 1),
            ("resultados", 3),
        ]:
            ruta = f"/api/jornadas/{self.j['id']}/exportar/?tipo={tipo}"
            self.assertEqual(
                load_workbook(BytesIO(self.client.get(ruta).content)).active.max_row,
                cantidad + 1,
            )
        for filtro in ["piso=7", "dependencia=" + str(self.c.id)]:
            r = self.client.get("/api/equipos/exportar/?" + filtro)
            self.assertEqual(load_workbook(BytesIO(r.content)).active.max_row, 2)

    def test_pausa_y_proteccion_de_dependencia(self):
        self.op("pausar")
        self.assertEqual(
            self.client.patch(
                f"/api/dependencias/{self.a.pk}/", {"activa": False}, format="json"
            ).status_code,
            400,
        )
        self.assertEqual(self.client.post(self.ruta, self.datos).status_code, 400)

    def test_confirmar_sin_trasladar(self):
        lectura = self.op("leer", codigo="Y")["lectura"]
        self.op("confirmar", lectura=lectura)
        self.assertEqual(Equipo.objects.get(placa="Y").piso, 7)
        self.assertEqual(self.op("finalizar")["verificados"], 0)

    def test_no_confirmar_datos_obsoletos(self):
        lectura = self.op("leer", codigo="Y")["lectura"]
        e = Equipo.objects.get(placa="Y")
        e.activo = False
        e.save()
        self.op("confirmar", 400, lectura=lectura, corregir=True)
        e.refresh_from_db()
        self.assertEqual(e.piso, 7)
        self.assertFalse(e.activo)
