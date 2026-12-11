import csv
import hashlib
import io
import re
import unicodedata
from datetime import date, datetime
from zipfile import ZipFile

from django.core import signing
from django.db import IntegrityError, transaction
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from openpyxl import Workbook, load_workbook
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Dependencia, Equipo
from .serializers import EquipoSerializer

CAMPOS = list(EquipoSerializer.Meta.fields[1:15])


def clave(valor):
    texto = unicodedata.normalize("NFD", str(valor).strip().lower())
    return re.sub(
        r"\s+", "_", "".join(c for c in texto if not unicodedata.combining(c))
    )


def filas(archivo):
    if archivo.name.lower().endswith(".csv"):
        texto = archivo.read().decode("utf-8-sig")
        cabecera = texto.splitlines()[0]
        separador = ";" if cabecera.count(";") > cabecera.count(",") else ","
        yield from csv.reader(io.StringIO(texto), delimiter=separador, strict=True)
    elif archivo.name.lower().endswith(".xlsx"):
        with ZipFile(archivo) as zipfile:
            if sum(f.file_size for f in zipfile.infolist()) > 25000000:
                raise ValidationError("El Excel supera 25 MB descomprimido.")
        libro = load_workbook(archivo, read_only=True)
        try:
            hoja = libro.worksheets[0]
            if (hoja.max_column or 0) > 100:
                raise ValidationError("Demasiadas columnas.")
            yield from hoja.values
        finally:
            libro.close()
    else:
        raise ValidationError("Selecciona un CSV o Excel (.xlsx).")


def normalizar(datos, areas):
    if any(isinstance(v, str) and v.startswith("=") for v in datos.values()):
        raise ValueError("Usa valores, no fórmulas.")
    placa = datos.get("placa", "")
    if not placa or "/" in placa or placa in (".", ".."):
        raise ValueError("Placa vacía o inválida.")
    fecha = datos.get("fecha_adquisicion")
    if fecha:
        for formato in ("%Y-%m-%d", "%d/%m/%Y"):
            try:
                datos["fecha_adquisicion"] = (
                    datetime.strptime(fecha, formato).date().isoformat()
                )
                break
            except ValueError:
                continue
        else:
            raise ValueError("Fecha de adquisición inválida.")
    valor = datos.get("valor_ingreso")
    if valor:
        if not re.fullmatch(r"\d{1,12}([.,]\d{1,2})?", valor):
            raise ValueError(
                "Valor de ingreso inválido. Usa hasta dos decimales sin separador de miles."
            )
        datos["valor_ingreso"] = valor.replace(",", ".")
    if "dependencia" in datos:
        if datos["dependencia"] not in areas:
            raise ValueError("Dependencia inexistente.")
        datos["dependencia"] = areas[datos["dependencia"]]


def vista_previa(archivo):
    lector = filas(archivo)
    columnas = [clave(c) for c in next(lector)]
    if (
        "placa" not in columnas
        or len(set(columnas)) != len(columnas)
        or set(columnas) - set(CAMPOS + ["interno", "activo", "ingreso"])
    ):
        raise ValidationError(
            "Revisa los encabezados. Incluye placa y evita columnas desconocidas o repetidas."
        )
    areas = dict(Dependencia.objects.values_list("nombre", "id"))
    placas = set()
    resultado, validos = [], []
    for n, fila in enumerate(lector, 2):
        if n > 5001:
            raise ValidationError("Máximo 5000 filas por archivo.")
        if not any(v is not None and str(v).strip() for v in fila):
            continue
        datos = {
            k: v.strftime("%Y-%m-%d") if isinstance(v, date) else str(v).strip()
            for k, v in zip(columnas, fila)
            if v is not None and str(v).strip()
        }
        registro = {"fila": n, "datos": datos.copy(), "error": ""}
        resultado.append(registro)
        try:
            if len(fila) != len(columnas):
                raise ValueError("Número de columnas incorrecto.")
            if datos.get("interno"):
                if Equipo.objects.filter(interno=datos["interno"]).exists():
                    raise ValueError("Identificador interno existente.")
                raise ValueError(
                    "El identificador interno lo asigna el sistema. Deja esa columna vacía."
                )
            if "activo" in datos or "ingreso" in datos:
                raise ValueError(
                    "El estado y la fecha de ingreso se asignan al registrar."
                )
            original = fila[columnas.index("placa")]
            if original is not None and not isinstance(original, str):
                if type(original) is not int or original < 0 or original >= 10**15:
                    raise ValueError(
                        "Usa una placa de texto para evitar pérdida de precisión."
                    )
            placa = datos.get("placa")
            if placa and placa in placas:
                raise ValueError("Placa duplicada en el archivo.")
            placas.add(placa)
            if placa and Equipo.objects.filter(placa=placa).exists():
                raise ValueError("Placa existente en el inventario.")
            normalizar(datos, areas)
            serializer = EquipoSerializer(data=datos)
            if not serializer.is_valid():
                raise ValueError(
                    " · ".join(f"{k}: {v[0]}" for k, v in serializer.errors.items())
                )
            validos.append(serializer)
        except ValueError as exc:
            registro["error"] = str(exc)
    if not resultado:
        raise ValidationError("El archivo está vacío.")
    return resultado, validos


class ImportarView(APIView):
    def post(self, request):
        archivo = request.FILES.get("archivo")
        if not archivo or archivo.size > 5000000:
            raise ValidationError("Selecciona un archivo de hasta 5 MB.")
        huella = hashlib.sha256(
            archivo.name.lower().split(".")[-1].encode() + archivo.read()
        ).hexdigest()
        archivo.seek(0)
        try:
            registros, validos = vista_previa(archivo)
        except ValidationError:
            raise
        except Exception as exc:
            raise ValidationError(
                "Archivo ilegible. Usa XLSX o CSV UTF-8 con encabezados."
            ) from exc
        completo = len(registros) == len(validos)
        if "confirmar" not in request.data:
            return Response(
                {
                    "filas": registros,
                    "token": signing.dumps(huella) if completo else None,
                }
            )
        try:
            if (
                not completo
                or signing.loads(request.data["confirmar"], max_age=1800) != huella
            ):
                raise ValidationError("Los datos cambiaron. Repite la vista previa.")
            with transaction.atomic():
                for equipo in validos:
                    equipo.save()
        except (signing.BadSignature, IntegrityError) as exc:
            raise ValidationError(
                "No se importó el archivo. Repite la vista previa."
            ) from exc
        return Response({"creados": len(validos)}, status=201)


def excel(nombre, campos, filas):
    libro = Workbook()
    hoja = libro.active
    hoja.title = nombre
    hoja.append(campos)
    hoja.freeze_panes = "A2"
    for fila, datos in enumerate(filas, 2):
        for columna, valor in enumerate(datos, 1):
            celda = hoja.cell(fila, columna, valor)
            if isinstance(valor, str):
                celda.data_type = "s"
            if campos[columna - 1] == "valor_ingreso":
                celda.number_format = "0.00"
    for col in hoja.columns:
        hoja.column_dimensions[col[0].column_letter].width = min(
            55, max(15, max(len(str(c.value)) for c in col) + 3)
        )
    hoja.auto_filter.ref = hoja.dimensions
    respuesta = HttpResponse(
        content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )
    respuesta["Content-Disposition"] = f'attachment; filename="{nombre}.xlsx"'
    libro.save(respuesta)
    return respuesta


class ExportarView(APIView):
    def get(self, request):
        equipos = Equipo.objects.select_related("dependencia")
        for filtro in ("piso", "dependencia"):
            valor = request.GET.get(filtro)
            if valor:
                if not valor.isdigit():
                    raise ValidationError("Filtro inválido.")
                equipos = equipos.filter(**{filtro: valor})
        campos = CAMPOS[:-2] + ["interno", "activo", "ingreso"] + CAMPOS[-2:]

        def valores(e):
            fila = [getattr(e, c) for c in CAMPOS[:-2]]
            return fila + [
                e.interno,
                e.activo,
                e.ingreso.isoformat() if e.ingreso else None,
                e.piso,
                e.dependencia.nombre if e.dependencia else None,
            ]

        return excel("Inventario", campos, (valores(e) for e in equipos))


class ResultadosView(APIView):
    def get(self, request, pk):
        from .jornadas import resumen
        from .models import Jornada

        j = get_object_or_404(Jornada, pk=pk)
        datos = resumen(j)
        tipo = request.GET.get("tipo", "resultados")
        campos = [
            "jornada",
            "piso",
            "inicio",
            "fin",
            "estado",
            "placa",
            "interno",
            "descripcion",
            "piso esperado",
            "dependencia esperada",
            "codigo leido",
            "fecha lectura",
            "piso observado",
            "dependencia observada",
            "novedad",
            "corregida",
        ]
        filas = []
        base = [
            j.pk,
            j.piso,
            j.inicio.isoformat(),
            j.fin.isoformat() if j.fin else None,
        ]
        lecturas = {l["equipo_id"]: l for l in datos["lecturas"] if l["equipo_id"]}

        def agregar(estado, e, l):
            obs = l.get("observado", {})
            filas.append(
                base
                + [
                    estado,
                    e.get("placa"),
                    e.get("interno"),
                    e.get("descripcion"),
                    e.get("piso"),
                    e.get("nombre"),
                    l.get("codigo"),
                    l["fecha"].isoformat() if l else None,
                    obs.get("piso"),
                    obs.get("nombre"),
                    l.get("novedad"),
                    l.get("corregida"),
                ]
            )

        if tipo != "inconsistencias":
            for e in j.esperados:
                l = lecturas.get(e["id"], {})
                if not l.get("confirmada") or tipo == "resultados":
                    agregar("Verificado" if l.get("confirmada") else "Pendiente", e, l)
        if tipo != "pendientes":
            for l in datos["lecturas"]:
                if tipo == "inconsistencias" and not l["novedad"]:
                    continue
                if tipo == "resultados" and any(
                    e["id"] == l["equipo_id"] for e in j.esperados
                ):
                    continue
                agregar(
                    (
                        "Adicional"
                        if l["adicional"]
                        else "Verificado" if l["confirmada"] else "Novedad"
                    ),
                    l["registrado"],
                    l,
                )
        return excel(
            (
                f"Jornada-{pk}-{tipo}"
                if tipo in ("resultados", "pendientes", "inconsistencias")
                else "Jornada"
            ),
            campos,
            filas,
        )
