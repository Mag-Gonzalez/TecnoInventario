from datetime import datetime
from zoneinfo import ZoneInfo

from rest_framework import serializers

from .models import Dependencia, Equipo


class DependenciaSerializer(serializers.ModelSerializer):
    class Meta:
        model = Dependencia
        fields = ["id", "nombre", "piso", "activa"]
        extra_kwargs = {"piso": {"required": True, "allow_null": False}}

    def validate(self, attrs):
        if (
            self.instance
            and self.instance.jornada_set.filter(fin=None).exists()
            and (
                not attrs.get("activa", True)
                or attrs.get("piso", self.instance.piso) != self.instance.piso
            )
        ):
            raise serializers.ValidationError(
                "Cambia la dependencia de la jornada abierta antes de desactivar o trasladar esta dependencia."
            )
        if (
            self.instance
            and self.instance.equipos.exists()
            and attrs.get("piso", self.instance.piso) != self.instance.piso
        ):
            raise serializers.ValidationError(
                "Traslada los equipos antes de cambiar el piso."
            )
        return attrs


class UbicacionMixin:
    exige_ubicacion = False

    def validate(self, attrs):
        if self.exige_ubicacion or {"piso", "dependencia"}.intersection(attrs):
            if not attrs.get("piso") or not attrs.get("dependencia"):
                raise serializers.ValidationError("Selecciona piso y dependencia.")
            area = attrs["dependencia"]
            if not area.activa or area.piso != attrs["piso"]:
                raise serializers.ValidationError(
                    "La dependencia debe estar activa y pertenecer al piso."
                )
            if self.instance and not self.instance.activo:
                raise serializers.ValidationError("Equipo dado de baja.")
            if self.instance and "anterior" in self.initial_data:
                actual = [self.instance.piso, self.instance.dependencia_id]
                if self.initial_data["anterior"] != actual:
                    raise serializers.ValidationError(
                        "La ubicación cambió. Consulta el equipo nuevamente."
                    )
        if not self.exige_ubicacion:
            if not self.instance and "interno" in self.initial_data:
                raise serializers.ValidationError(
                    "El código interno lo genera el sistema."
                )
            if (
                self.instance
                and "interno" in self.initial_data
                and self.initial_data["interno"] != self.instance.interno
            ):
                raise serializers.ValidationError(
                    "El código interno no se puede cambiar."
                )
            if (
                not self.instance
                and not attrs.get("placa")
                and not attrs.get("descripcion")
            ):
                raise serializers.ValidationError(
                    "Escribe una descripción para el equipo sin placa."
                )
            if (
                self.instance
                and not attrs.get("placa", self.instance.placa)
                and not attrs.get("descripcion", self.instance.descripcion)
            ):
                raise serializers.ValidationError(
                    "Se requiere una descripción o placa."
                )
        return attrs


class EquipoSerializer(UbicacionMixin, serializers.ModelSerializer):
    dependencia_nombre = serializers.SerializerMethodField()

    class Meta:
        model = Equipo
        fields = [
            "id",
            "regional",
            "centro",
            "modulo",
            "placa",
            "descripcion",
            "descripcion_actual",
            "modelo",
            "serial",
            "fecha_adquisicion",
            "marca",
            "bodega",
            "valor_ingreso",
            "piso",
            "dependencia",
            "dependencia_nombre",
            "interno",
            "activo",
            "ingreso",
        ]
        read_only_fields = ["id", "dependencia_nombre"]

    def validate_placa(self, value):
        if value and (
            value.upper().startswith("TEC-")
            or "/" in value
            or value in (".", "..")
            or not value.isascii()
            or not value.isprintable()
        ):
            raise serializers.ValidationError(
                "Placa inválida. TEC- está reservado a identificadores internos."
            )
        return value or None

    def validate_fecha_adquisicion(self, value):
        if value is not None and value > datetime.now(ZoneInfo("America/Bogota")).date():
            raise serializers.ValidationError("La fecha de adquisición no puede ser posterior a hoy.")
        return value

    def validate_valor_ingreso(self, value):
        if value is not None and value < 100:
            raise serializers.ValidationError("El valor de ingreso debe ser de al menos $100 COP.")
        return value

    def get_dependencia_nombre(self, obj):
        return obj.dependencia.nombre if obj.dependencia else None


class EquipoUbicacionSerializer(UbicacionMixin, serializers.ModelSerializer):
    exige_ubicacion = True

    class Meta:
        model = Equipo
        fields = ["id", "placa", "piso", "dependencia"]
        read_only_fields = ["id", "placa"]
