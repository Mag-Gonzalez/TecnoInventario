from django.db.models import Q
from django.db import transaction
from rest_framework.views import APIView
from rest_framework import generics
from rest_framework.response import Response
from django.shortcuts import get_object_or_404

from .models import Dependencia, Equipo
from .serializers import (
    DependenciaSerializer,
    EquipoSerializer,
    EquipoUbicacionSerializer,
)


class EquipoListCreateView(generics.ListCreateAPIView):
    queryset = Equipo.objects.select_related("dependencia").all()
    serializer_class = EquipoSerializer


class EquipoDetailView(generics.RetrieveUpdateAPIView):
    @transaction.atomic
    def update(self, *args, **kwargs):
        return super().update(*args, **kwargs)

    queryset = Equipo.objects.select_related("dependencia").all()
    serializer_class = EquipoSerializer


class EquipoBuscarPorPlacaView(generics.RetrieveAPIView):
    queryset = Equipo.objects.select_related("dependencia").all()
    serializer_class = EquipoSerializer
    lookup_field = "placa"
    lookup_url_kwarg = "placa"

    def get_object(self):
        queryset = self.filter_queryset(self.get_queryset())
        placa = self.kwargs[self.lookup_url_kwarg]
        return get_object_or_404(queryset, Q(placa=placa) | Q(interno=placa))


class EquipoUbicacionUpdateView(generics.UpdateAPIView):
    queryset = Equipo.objects.select_related("dependencia").all()
    serializer_class = EquipoUbicacionSerializer
    lookup_field = "placa"
    lookup_url_kwarg = "placa"
    http_method_names = ["patch"]

    def get_object(self):
        queryset = self.filter_queryset(self.get_queryset())
        placa = self.kwargs[self.lookup_url_kwarg]
        return get_object_or_404(queryset, Q(placa=placa) | Q(interno=placa))

    @transaction.atomic
    def patch(self, request, *args, **kwargs):
        equipo = self.get_object()
        serializer = self.get_serializer(equipo, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        # Return full representation for convenience.
        return Response(EquipoSerializer(equipo).data)


class DependenciaListCreateView(generics.ListCreateAPIView):
    queryset = Dependencia.objects.all()
    serializer_class = DependenciaSerializer


class DependenciaDetailView(generics.RetrieveUpdateAPIView):
    queryset = Dependencia.objects.all()
    serializer_class = DependenciaSerializer


class HistorialView(APIView):
    def get(self, request, pk):
        equipo = get_object_or_404(Equipo, pk=pk)
        return Response(list(equipo.movimientos.values()))


class EventosView(APIView):
    def get(self, request):
        from .models import Evento

        eventos = Evento.objects.all()
        if request.GET.get("equipo"):
            eventos = eventos.filter(equipo_id=request.GET["equipo"])
        return Response(
            list(
                eventos.values(
                    "id",
                    "equipo_id",
                    "equipo__interno",
                    "equipo__placa",
                    "fecha",
                    "tipo",
                    "anterior",
                    "nuevo",
                )
            )
        )
