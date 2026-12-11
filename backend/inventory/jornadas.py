from django.db import transaction, IntegrityError
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView
from .models import Jornada, Lectura, Equipo, Dependencia, Evento


def exigir(condicion, mensaje):
    if not condicion:
        raise ValidationError(mensaje)


def ficha(e):
    return dict(
        id=e.pk,
        placa=e.placa,
        interno=e.interno,
        descripcion=e.descripcion,
        piso=e.piso,
        dependencia=e.dependencia_id,
        nombre=e.dependencia.nombre if e.dependencia else None,
    )


def resumen(j):
    lecturas = list(j.lecturas.values())
    esperados = {e["id"] for e in j.esperados}
    vistos = {l["equipo_id"] for l in lecturas if l["confirmada"]}
    pendientes = [e for e in j.esperados if e["id"] not in vistos]
    for l in lecturas:
        l["adicional"] = l["equipo_id"] not in esperados and l["confirmada"]
    return dict(
        id=j.pk,
        piso=j.piso,
        inicio=j.inicio,
        fin=j.fin,
        pausada=j.pausada,
        dependencia=j.dependencia_id,
        esperados=j.esperados,
        pendientes=pendientes,
        lecturas=lecturas,
        verificados=len(vistos & esperados),
        adicionales=len(vistos - esperados),
        inconsistencias=sum(bool(l["novedad"]) for l in lecturas),
    )


def area(data, piso):
    exigir(str(data.get("dependencia", "")).isdigit(), "Selecciona una dependencia.")
    dep = Dependencia.objects.filter(
        pk=data["dependencia"], piso=piso, activa=True
    ).first()
    exigir(dep, "Selecciona una dependencia activa del piso.")
    return dep


class JornadasView(APIView):
    def get(self, request):
        return Response([resumen(j) for j in Jornada.objects.all()])

    @transaction.atomic
    def post(self, request, pk=None):
        data = request.data
        if pk is None:
            exigir(str(data.get("piso")) in ("6", "7"), "Selecciona el piso 6 o 7.")
            piso = int(data["piso"])
            dep = area(data, piso)
            esperados = Equipo.objects.select_related("dependencia").filter(
                activo=True, piso=piso
            )
            try:
                j = Jornada.objects.create(
                    piso=piso, dependencia=dep, esperados=[ficha(e) for e in esperados]
                )
            except IntegrityError as exc:
                raise ValidationError(
                    "Ya existe una jornada abierta en este piso."
                ) from exc
            return Response(resumen(j), status=201)
        j = get_object_or_404(Jornada.objects.select_for_update(), pk=pk)
        exigir(not j.fin, "La jornada ya finalizó.")
        accion = data.get("accion")
        if accion == "finalizar":
            j.fin = timezone.now()
            j.pausada = False
        elif accion == "reanudar":
            exigir(j.pausada, "La jornada ya está activa.")
            j.pausada = False
        else:
            exigir(not j.pausada, "Reanuda primero la jornada.")
            if accion == "pausar":
                j.pausada = True
            elif accion == "dependencia":
                j.dependencia = area(data, j.piso)
            elif accion in ("leer", "confirmar"):
                exigir(
                    j.dependencia.activa
                    and j.dependencia.piso == j.piso
                    and data.get("dependencia") == j.dependencia_id,
                    "La dependencia cambió. Actualiza la jornada.",
                )
                return (
                    self.lectura(j, data)
                    if accion == "leer"
                    else self.confirmar(j, data)
                )
            else:
                raise ValidationError("Operación desconocida.")
        j.save()
        return Response(resumen(j))

    def lectura(self, j, data):
        codigo = data.get("codigo")
        exigir(
            isinstance(codigo, str) and 0 < len(codigo.strip()) <= 100,
            "Código inválido.",
        )
        codigo = codigo.strip()
        e = (
            Equipo.objects.select_related("dependencia")
            .filter(Q(placa=codigo) | Q(interno=codigo))
            .first()
        )
        anterior = (
            j.lecturas.filter(equipo=e)
            if e
            else j.lecturas.filter(equipo=None, codigo=codigo)
        ).first()
        if anterior and (anterior.confirmada or not e):
            return Response({**resumen(j), "lectura": anterior.id, "repetida": True})
        novedad = ""
        if not e:
            novedad = "Desconocido"
        elif not e.activo:
            novedad = "Baja"
        elif not e.piso:
            novedad = "Sin ubicación"
        elif e.piso != j.piso:
            novedad = "Otro piso"
        elif e.dependencia_id != j.dependencia_id:
            novedad = "Otra dependencia"
        observado = dict(
            piso=j.piso, dependencia=j.dependencia_id, nombre=j.dependencia.nombre
        )
        l = anterior or Lectura(jornada=j, equipo=e)
        l.codigo = codigo
        l.novedad = novedad
        l.registrado = ficha(e) if e else {}
        l.observado = observado
        l.fecha = timezone.now()
        l.save()
        return Response({**resumen(j), "lectura": l.id, "repetida": bool(anterior)})

    def confirmar(self, j, data):
        exigir(isinstance(data.get("lectura"), int), "Selecciona una lectura.")
        l = get_object_or_404(j.lecturas, pk=data["lectura"])
        exigir(
            l.equipo_id
            and l.equipo.activo
            and l.novedad != "Baja"
            and not l.confirmada,
            "Esta lectura no se puede confirmar de nuevo.",
        )
        e = l.equipo
        exigir(
            l.observado["dependencia"] == j.dependencia_id and ficha(e) == l.registrado,
            "Los datos cambiaron. Vuelve a escanear.",
        )
        if data.get("corregir") is True and l.novedad:
            e.piso = j.piso
            e.dependencia = j.dependencia
            e.save()
            l.corregida = True
        l.confirmada = True
        l.save()
        Evento.objects.create(
            equipo=e,
            tipo="Verificación física",
            anterior=l.registrado,
            nuevo={**l.observado, "jornada": j.id, "novedad": l.novedad},
        )
        return Response({**resumen(j), "lectura": l.id})
