from django.db import models, transaction


class Dependencia(models.Model):
    piso = models.IntegerField(choices=[(6, "6"), (7, "7")], null=True)
    activa = models.BooleanField(default=True)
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
    placa = models.CharField(max_length=100, unique=True, null=True, blank=True)
    interno = models.CharField(max_length=32, unique=True, null=True, editable=False)
    activo = models.BooleanField(default=True)
    ingreso = models.DateTimeField(null=True, editable=False)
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
        constraints = [
            models.CheckConstraint(
                condition=~models.Q(placa__istartswith="TEC-"),
                name="prefijo_interno_reservado",
            ),
            models.CheckConstraint(
                condition=models.Q(piso__in=[6, 7]) | models.Q(piso=None),
                name="pisos_validos",
            ),
        ]
        ordering = ["placa"]
        verbose_name = "Equipo"
        verbose_name_plural = "Equipos"

    def __str__(self) -> str:
        return f"{self.placa or self.interno} - {self.descripcion}".strip(" -")

    @transaction.atomic
    def save(self, *args, **kwargs):
        anterior = (
            Equipo.objects.select_for_update()
            .select_related("dependencia")
            .filter(pk=self.pk)
            .first()
            if self.pk
            else None
        )
        if not anterior:
            from django.utils import timezone

            self.ingreso = timezone.now()
        self.placa = self.placa or None
        super().save(*args, **kwargs)
        if not self.interno:
            self.interno = f"TEC-{self.pk:06d}"
            Equipo.objects.filter(pk=self.pk).update(interno=self.interno)
        if not anterior:
            Evento.objects.create(
                equipo=self,
                tipo="Ingreso",
                nuevo={"identificador": self.placa or self.interno},
            )
        else:
            cambios = [
                f.name
                for f in self._meta.fields
                if f.name not in ("activo", "piso", "dependencia")
                and getattr(anterior, f.name) != getattr(self, f.name)
            ]

            def datos(obj):
                return {
                    k: str(getattr(obj, k)) if getattr(obj, k) is not None else ""
                    for k in cambios
                }

            if cambios:
                Evento.objects.create(
                    equipo=self,
                    tipo="Edición",
                    anterior=datos(anterior),
                    nuevo=datos(self),
                )
            if self.activo != anterior.activo:
                Evento.objects.create(
                    equipo=self,
                    tipo="Restauración" if self.activo else "Baja",
                    anterior={"activo": anterior.activo},
                    nuevo={"activo": self.activo},
                )
        if kwargs.get("update_fields") is not None:
            self.refresh_from_db(fields=["piso", "dependencia"])
        origen = (anterior.piso, anterior.dependencia_id) if anterior else (None, None)
        if origen != (self.piso, self.dependencia_id):
            Evento.objects.create(
                equipo=self,
                tipo="Traslado" if origen[1] else "Asignación",
                anterior={
                    "piso": origen[0],
                    "dependencia": anterior.dependencia.nombre if origen[1] else None,
                },
                nuevo={
                    "piso": self.piso,
                    "dependencia": (
                        self.dependencia.nombre if self.dependencia_id else None
                    ),
                },
            )
            Movimiento.objects.create(
                equipo=self,
                piso_anterior=origen[0],
                piso_nuevo=self.piso,
                dependencia_anterior=anterior.dependencia.nombre if origen[1] else "",
                dependencia_nueva=(
                    self.dependencia.nombre if self.dependencia_id else ""
                ),
            )


class Movimiento(models.Model):
    equipo = models.ForeignKey(
        Equipo, related_name="movimientos", on_delete=models.PROTECT
    )
    fecha = models.DateTimeField(auto_now_add=True)
    piso_anterior = models.IntegerField(null=True)
    piso_nuevo = models.IntegerField(null=True)
    # Conservar el nombre vigente al registrar el cambio.
    dependencia_anterior = models.CharField(max_length=255, blank=True)
    dependencia_nueva = models.CharField(max_length=255, blank=True)

    class Meta:
        ordering = ["-fecha", "-pk"]


class Evento(models.Model):
    equipo = models.ForeignKey(Equipo, on_delete=models.PROTECT, related_name="eventos")
    fecha = models.DateTimeField(auto_now_add=True)
    tipo = models.CharField(max_length=60)
    anterior = models.JSONField(default=dict)
    nuevo = models.JSONField(default=dict)

    class Meta:
        ordering = ["-fecha", "-pk"]


class Jornada(models.Model):
    piso = models.IntegerField(choices=Equipo.Piso.choices)
    dependencia = models.ForeignKey(Dependencia, on_delete=models.PROTECT)
    inicio = models.DateTimeField(auto_now_add=True)
    fin = models.DateTimeField(null=True)
    pausada = models.BooleanField(default=False)
    esperados = models.JSONField(default=list)

    class Meta:
        ordering = ["-inicio"]
        constraints = [
            models.UniqueConstraint(
                fields=["piso"],
                condition=models.Q(fin=None),
                name="una_abierta_por_piso",
            )
        ]


class Lectura(models.Model):
    jornada = models.ForeignKey(
        Jornada, related_name="lecturas", on_delete=models.PROTECT
    )
    equipo = models.ForeignKey(Equipo, null=True, on_delete=models.PROTECT)
    codigo = models.CharField(max_length=100)
    fecha = models.DateTimeField(auto_now_add=True)
    registrado = models.JSONField(default=dict)
    observado = models.JSONField()
    novedad = models.CharField(max_length=60, blank=True)
    confirmada = models.BooleanField(default=False)
    corregida = models.BooleanField(default=False)

    class Meta:
        ordering = ["-fecha"]
        constraints = [
            models.UniqueConstraint(
                fields=["jornada", "equipo"], name="lectura_por_activo"
            ),
            models.UniqueConstraint(
                fields=["jornada", "codigo"],
                condition=models.Q(equipo=None),
                name="novedad_desconocida",
            ),
        ]
