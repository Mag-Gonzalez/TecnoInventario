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
from openpyxl import Workbook, load_workbook
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Dependencia, Equipo
from .serializers import EquipoSerializer

CAMPOS = list(EquipoSerializer.Meta.fields[1:-1])


def clave(valor):
    texto = unicodedata.normalize("NFD", str(valor).strip().lower())
    return re.sub(r"\s+", "_", "".join(c for c in texto if not unicodedata.combining(c)))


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
                datos["fecha_adquisicion"] = datetime.strptime(fecha, formato).date().isoformat()
                break
            except ValueError:
                continue
        else:
            raise ValueError("Fecha de adquisición inválida.")
    valor = datos.get("valor_ingreso")
    if valor:
        if not re.fullmatch(r"\d{1,12}([.,]\d{1,2})?", valor):
            raise ValueError("Valor de ingreso inválido. Usa hasta dos decimales sin separador de miles.")
        datos["valor_ingreso"] = valor.replace(",", ".")
    if "dependencia" in datos:
        if datos["dependencia"] not in areas:
            raise ValueError("Dependencia inexistente.")
        datos["dependencia"] = areas[datos["dependencia"]]


def vista_previa(archivo):
    lector = filas(archivo)
    columnas = [clave(c) for c in next(lector)]
    if "placa" not in columnas or len(set(columnas)) != len(columnas) or set(columnas)-set(CAMPOS):
        raise ValidationError("Revisa los encabezados. Incluye placa y evita columnas desconocidas o repetidas.")
    areas = dict(Dependencia.objects.values_list("nombre", "id"))
    placas = set()
    resultado, validos = [], []
    for n, fila in enumerate(lector, 2):
        if n > 5001:
            raise ValidationError("Máximo 5000 filas por archivo.")
        if not any(v is not None and str(v).strip() for v in fila):
            continue
        datos = {k: v.strftime("%Y-%m-%d") if isinstance(v, date) else str(v).strip()
                 for k,v in zip(columnas, fila) if v is not None and str(v).strip()}
        registro = {"fila": n, "datos": datos.copy(), "error": ""}
        resultado.append(registro)
        try:
            if len(fila) != len(columnas):
                raise ValueError("Número de columnas incorrecto.")
            original = fila[columnas.index("placa")]
            if original is not None and not isinstance(original, str):
                if type(original) is not int or original < 0 or original >= 10**15:
                    raise ValueError("Usa una placa de texto para evitar pérdida de precisión.")
            placa = datos.get("placa")
            if placa and placa in placas:
                raise ValueError("Placa duplicada en el archivo.")
            placas.add(placa)
            if placa and Equipo.objects.filter(placa=placa).exists():
                raise ValueError("Placa existente en el inventario.")
            normalizar(datos, areas)
            serializer = EquipoSerializer(data=datos)
            if not serializer.is_valid():
                raise ValueError(" · ".join(f"{k}: {v[0]}" for k,v in serializer.errors.items()))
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
        huella = hashlib.sha256(archivo.name.lower().split(".")[-1].encode() + archivo.read()).hexdigest()
        archivo.seek(0)
        try:
            registros, validos = vista_previa(archivo)
        except ValidationError:
            raise
        except Exception as exc:
            raise ValidationError("Archivo ilegible. Usa XLSX o CSV UTF-8 con encabezados.") from exc
        completo = len(registros) == len(validos)
        if "confirmar" not in request.data:
            return Response({"filas": registros, "token": signing.dumps(huella) if completo else None})
        try:
            if not completo or signing.loads(request.data["confirmar"], max_age=1800) != huella:
                raise ValidationError("Los datos cambiaron. Repite la vista previa.")
            with transaction.atomic():
                for equipo in validos:
                    equipo.save()
        except (signing.BadSignature, IntegrityError) as exc:
            raise ValidationError("No se importó el archivo. Repite la vista previa.") from exc
        return Response({"creados": len(validos)}, status=201)


class ExportarView(APIView):
    def get(self, request):
        libro = Workbook()
        hoja = libro.active
        hoja.title = "Inventario"
        hoja.append(CAMPOS)
        hoja.freeze_panes = "A2"
        for fila, equipo in enumerate(Equipo.objects.select_related("dependencia"), 2):
            for columna, campo in enumerate(CAMPOS, 1):
                valor = getattr(equipo, campo)
                if campo == "dependencia" and valor:
                    valor = valor.nombre
                celda = hoja.cell(fila, columna, valor)
                if isinstance(valor, str):
                    celda.data_type = "s"
                if campo == "valor_ingreso":
                    celda.number_format = "0.00"
        respuesta = HttpResponse(content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
        respuesta["Content-Disposition"] = 'attachment; filename="inventario.xlsx"'
        libro.save(respuesta)
        return respuesta

