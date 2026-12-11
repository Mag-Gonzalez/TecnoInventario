from django.contrib import admin
from django import forms
from .models import Dependencia, Equipo
from .serializers import DependenciaSerializer, EquipoSerializer


class SinBorradoAdmin(admin.ModelAdmin):
    def has_delete_permission(self, request, obj=None):
        return False


class ValidarFormulario(forms.ModelForm):
    def clean(self):
        datos = super().clean()
        if not self.errors:
            copia = datos.copy()
            if "dependencia" in copia:
                if copia["dependencia"]:
                    copia["dependencia"] = copia["dependencia"].pk
                elif not copia.get("piso") and not self.instance.piso:
                    copia.pop("dependencia")
                    copia.pop("piso", None)
            validador = self.serializer(
                self.instance if self.instance.pk else None, data=copia
            )
            if not validador.is_valid():
                raise forms.ValidationError(
                    [
                        str(error)
                        for errores in validador.errors.values()
                        for error in errores
                    ]
                )
        return datos


class FormularioDependencia(ValidarFormulario):
    serializer = DependenciaSerializer


class FormularioEquipo(ValidarFormulario):
    serializer = EquipoSerializer


@admin.register(Dependencia)
class DependenciaAdmin(SinBorradoAdmin):
    form = FormularioDependencia
    list_display = ("nombre", "piso", "activa")
    search_fields = ("nombre",)


@admin.register(Equipo)
class EquipoAdmin(SinBorradoAdmin):
    form = FormularioEquipo
    list_display = ("interno", "placa", "descripcion", "piso", "dependencia", "activo")
    search_fields = ("interno", "placa", "descripcion", "serial", "marca")
    list_filter = ("piso", "dependencia", "bodega", "activo")
