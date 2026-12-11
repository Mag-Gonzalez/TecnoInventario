from .jornadas import JornadasView
from django.urls import path

from .archivos import ImportarView, ExportarView, ResultadosView
from .views import (
    EventosView,
    HistorialView,
    DependenciaDetailView,
    DependenciaListCreateView,
    EquipoBuscarPorPlacaView,
    EquipoDetailView,
    EquipoListCreateView,
    EquipoUbicacionUpdateView,
)

from django.conf import settings
from django.http import JsonResponse


def entorno(request):
    return JsonResponse({"demo": getattr(settings, "DEMO", False)})


urlpatterns = [
    path("entorno/", entorno),
    path("jornadas/<int:pk>/exportar/", ResultadosView.as_view()),
    path("jornadas/", JornadasView.as_view()),
    path("jornadas/<int:pk>/", JornadasView.as_view()),
    path("eventos/", EventosView.as_view()),
    path("equipos/<int:pk>/historial/", HistorialView.as_view()),
    path("equipos/importar/", ImportarView.as_view()),
    path("equipos/exportar/", ExportarView.as_view()),
    path("equipos/", EquipoListCreateView.as_view(), name="equipo-list-create"),
    path("equipos/<int:pk>/", EquipoDetailView.as_view(), name="equipo-detail"),
    path(
        "equipos/placa/<str:placa>/",
        EquipoBuscarPorPlacaView.as_view(),
        name="equipo-buscar-placa",
    ),
    path(
        "equipos/placa/<str:placa>/ubicacion/",
        EquipoUbicacionUpdateView.as_view(),
        name="equipo-ubicacion",
    ),
    path(
        "dependencias/",
        DependenciaListCreateView.as_view(),
        name="dependencia-list-create",
    ),
    path(
        "dependencias/<int:pk>/",
        DependenciaDetailView.as_view(),
        name="dependencia-detail",
    ),
]
