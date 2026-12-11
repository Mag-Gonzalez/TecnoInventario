from rest_framework import serializers

from .models import Dependencia, Equipo


class DependenciaSerializer(serializers.ModelSerializer):
    class Meta:
        model = Dependencia
        fields = ["id", "nombre"]


class EquipoSerializer(serializers.ModelSerializer):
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


class EquipoUbicacionSerializer(serializers.ModelSerializer):
    class Meta:
        model = Equipo
        fields = ["id", "placa", "piso", "dependencia"]
        read_only_fields = ["id", "placa"]

    def validate(self, attrs):
        # Ensure at least one location field is provided on update.
        if not attrs and not self.partial:
            raise serializers.ValidationError(
                "Debe proporcionar al menos piso o dependencia."
            )
        if self.partial and "piso" not in attrs and "dependencia" not in attrs:
            raise serializers.ValidationError(
                "Debe proporcionar al menos piso o dependencia."
            )
        return attrs
