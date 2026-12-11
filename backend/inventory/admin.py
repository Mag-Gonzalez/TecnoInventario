from django.contrib import admin

from .models import Dependencia, Equipo


@admin.register(Dependencia)
class DependenciaAdmin(admin.ModelAdmin):
    search_fields = ("nombre",)


@admin.register(Equipo)
class EquipoAdmin(admin.ModelAdmin):
    list_display = ("placa", "descripcion", "piso", "dependencia", "bodega")
    search_fields = ("placa", "descripcion", "serial", "marca")
    list_filter = ("piso", "dependencia")
