from rest_framework.test import APITestCase
from .models import Equipo, Dependencia


class ActivosTests(APITestCase):
    def test_alta_edicion_y_baja(self):
        r = self.client.post(
            "/api/equipos/", {"placa": None, "descripcion": "Prueba"}, format="json"
        )
        self.assertEqual(r.status_code, 201)
        codigo = r.data["interno"]
        self.assertTrue(codigo.startswith("TEC-"))
        ruta = f"/api/equipos/{r.data['id']}/"
        self.assertEqual(self.client.patch(ruta, {"placa": "0003"}).status_code, 200)
        for clave in ["0003", codigo]:
            self.assertEqual(
                self.client.get(f"/api/equipos/placa/{clave}/").data["interno"], codigo
            )
            self.assertEqual(
                self.client.post("/api/equipos/", {"placa": clave}).status_code, 400
            )
        for activo in (False, True):
            self.assertEqual(
                self.client.patch(ruta, {"activo": activo}, format="json").data[
                    "activo"
                ],
                activo,
            )
        self.assertEqual(Equipo.objects.get().eventos.count(), 4)

    def test_area_invalida(self):
        d = Dependencia.objects.create(nombre="Prueba", piso=7)
        for piso in [6, 7]:
            self.assertEqual(
                self.client.post(
                    "/api/equipos/", {"placa": "A", "piso": piso, "dependencia": d.id}
                ).status_code,
                400,
            )
            d.activa = False
            d.save()

    def test_no_restablecer_base_institucional(self):
        from django.core.management import call_command, CommandError

        Equipo.objects.create(placa="A")
        with self.assertRaises(CommandError):
            call_command("restablecer_demo")
        self.assertEqual(Equipo.objects.count(), 1)

    def test_codigo_interno_protegido(self):
        e = Equipo.objects.create(placa="A")
        self.assertEqual(
            self.client.patch(
                f"/api/equipos/{e.pk}/", {"interno": "TEC-999999"}
            ).status_code,
            400,
        )
        self.assertEqual(
            self.client.post(
                "/api/equipos/", {"placa": "B", "interno": e.interno}
            ).status_code,
            400,
        )
