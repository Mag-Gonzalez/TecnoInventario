from django.urls import path

from .views import (
    DependenciaDetailView,
    DependenciaListCreateView,
    EquipoBuscarPorPlacaView,
    EquipoDetailView,
    EquipoListCreateView,
    EquipoUbicacionUpdateView,
)

urlpatterns = [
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
