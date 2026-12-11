from rest_framework import serializers

from .models import Dependencia, Equipo


class DependenciaSerializer(serializers.ModelSerializer):
    class Meta:
        model = Dependencia
        fields = ["id", "nombre"]


class UbicacionMixin:
    exige_ubicacion = False

    def validate(self, attrs):
        if self.exige_ubicacion or {"piso", "dependencia"}.intersection(attrs):
            if not attrs.get("piso") or not attrs.get("dependencia"):
                raise serializers.ValidationError("Selecciona piso y dependencia.")
            if self.instance and "anterior" in self.initial_data:
                actual = [self.instance.piso, self.instance.dependencia_id]
                if self.initial_data["anterior"] != actual:
                    raise serializers.ValidationError("La ubicación cambió. Consulta el equipo nuevamente.")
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
        ]
        read_only_fields = ["id", "dependencia_nombre"]

    def get_dependencia_nombre(self, obj):
        return obj.dependencia.nombre if obj.dependencia else None


class EquipoUbicacionSerializer(UbicacionMixin, serializers.ModelSerializer):
    exige_ubicacion = True
    class Meta:
        model = Equipo
        fields = ["id", "placa", "piso", "dependencia"]
        read_only_fields = ["id", "placa"]


