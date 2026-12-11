from rest_framework.test import APITestCase
from .models import Equipo, Dependencia


class ActivosTests(APITestCase):
    def test_alta_edicion_y_baja(self):
        r = self.client.post('/api/equipos/', {'placa':None, 'descripcion':'Prueba'}, format='json')
        self.assertEqual(r.status_code,201)
        codigo = r.data['interno']
        self.assertTrue(codigo.startswith('TEC-'))
        ruta = f"/api/equipos/{r.data['id']}/"
        self.assertEqual(self.client.patch(ruta, {'placa':'0003'}).status_code,200)
        for clave in ['0003',codigo]:
            self.assertEqual(self.client.get(f'/api/equipos/placa/{clave}/').data['interno'],codigo)
            self.assertEqual(self.client.post('/api/equipos/', {'placa':clave}).status_code,400)
        for activo in (False,True):
            self.assertEqual(self.client.patch(ruta, {'activo':activo},format='json').data['activo'],activo)
        self.assertEqual(Equipo.objects.get().eventos.count(),4)

    def test_area_invalida(self):
        d = Dependencia.objects.create(nombre='Prueba',piso=7)
        for piso in [6,7]:
            self.assertEqual(self.client.post('/api/equipos/',{'placa':'A','piso':piso,'dependencia':d.id}).status_code,400)
            d.activa = False
            d.save()

