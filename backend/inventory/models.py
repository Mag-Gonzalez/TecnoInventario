from django.db import models


class Dependencia(models.Model):
    nombre = models.CharField(max_length=255, unique=True)

    class Meta:
        ordering = ["nombre"]
        verbose_name = "Dependencia"
        verbose_name_plural = "Dependencias"

    def __str__(self) -> str:
        return self.nombre


class Equipo(models.Model):
    class Piso(models.IntegerChoices):
        SEIS = 6, "6"
        SIETE = 7, "7"

    regional = models.CharField(max_length=100, blank=True, default="")
    centro = models.CharField(max_length=100, blank=True, default="")
    modulo = models.CharField(max_length=100, blank=True, default="")
    placa = models.CharField(max_length=100, unique=True)
    descripcion = models.CharField(max_length=255, blank=True, default="")
    descripcion_actual = models.CharField(max_length=255, blank=True, default="")
    modelo = models.CharField(max_length=150, blank=True, default="")
    serial = models.CharField(max_length=150, blank=True, default="")
    fecha_adquisicion = models.DateField(null=True, blank=True)
    marca = models.CharField(max_length=150, blank=True, default="")
    bodega = models.CharField(max_length=255, blank=True, default="")
    valor_ingreso = models.DecimalField(
        max_digits=14, decimal_places=2, null=True, blank=True
    )
    piso = models.IntegerField(choices=Piso.choices, null=True, blank=True)
    dependencia = models.ForeignKey(
        Dependencia,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="equipos",
    )

    class Meta:
        ordering = ["placa"]
        verbose_name = "Equipo"
        verbose_name_plural = "Equipos"

    def __str__(self) -> str:
        return f"{self.placa} - {self.descripcion}".strip(" -")
