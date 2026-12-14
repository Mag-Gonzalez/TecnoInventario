-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "Dependencia" (
    "id" SERIAL NOT NULL,
    "nombre" VARCHAR(255) NOT NULL,
    "piso" INTEGER,
    "activa" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Dependencia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Equipo" (
    "id" SERIAL NOT NULL,
    "placa" VARCHAR(100),
    "interno" VARCHAR(32),
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "ingreso" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "regional" VARCHAR(100),
    "centro" VARCHAR(100),
    "modulo" VARCHAR(100),
    "descripcion" VARCHAR(255),
    "descripcion_actual" VARCHAR(255),
    "modelo" VARCHAR(150),
    "serial" VARCHAR(150),
    "fecha_adquisicion" DATE,
    "marca" VARCHAR(150),
    "bodega" VARCHAR(255),
    "valor_ingreso" DECIMAL(14,2),
    "piso" INTEGER,
    "dependencia_id" INTEGER,

    CONSTRAINT "Equipo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Evento" (
    "id" SERIAL NOT NULL,
    "equipo_id" INTEGER NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tipo" VARCHAR(60) NOT NULL,
    "anterior" JSONB NOT NULL DEFAULT '{}',
    "nuevo" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "Evento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Movimiento" (
    "id" SERIAL NOT NULL,
    "equipo_id" INTEGER NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "piso_anterior" INTEGER,
    "piso_nuevo" INTEGER,
    "dependencia_anterior" VARCHAR(255) NOT NULL,
    "dependencia_nueva" VARCHAR(255) NOT NULL,

    CONSTRAINT "Movimiento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Jornada" (
    "id" SERIAL NOT NULL,
    "piso" INTEGER NOT NULL,
    "dependencia_id" INTEGER NOT NULL,
    "inicio" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fin" TIMESTAMP(3),
    "pausada" BOOLEAN NOT NULL DEFAULT false,
    "esperados" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "Jornada_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Lectura" (
    "id" SERIAL NOT NULL,
    "jornada_id" INTEGER NOT NULL,
    "equipo_id" INTEGER,
    "codigo" VARCHAR(100) NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "registrado" JSONB NOT NULL DEFAULT '{}',
    "observado" JSONB NOT NULL,
    "novedad" VARCHAR(60) NOT NULL DEFAULT '',
    "confirmada" BOOLEAN NOT NULL DEFAULT false,
    "corregida" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "Lectura_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Instalacion" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "entorno" VARCHAR(20) NOT NULL,

    CONSTRAINT "Instalacion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Dependencia_nombre_key" ON "Dependencia"("nombre");

-- CreateIndex
CREATE UNIQUE INDEX "Equipo_placa_key" ON "Equipo"("placa");

-- CreateIndex
CREATE UNIQUE INDEX "Equipo_interno_key" ON "Equipo"("interno");

-- CreateIndex
CREATE INDEX "Equipo_piso_activo_idx" ON "Equipo"("piso", "activo");

-- CreateIndex
CREATE INDEX "Equipo_dependencia_id_idx" ON "Equipo"("dependencia_id");

-- CreateIndex
CREATE INDEX "Evento_equipo_id_fecha_idx" ON "Evento"("equipo_id", "fecha");

-- CreateIndex
CREATE INDEX "Movimiento_equipo_id_fecha_idx" ON "Movimiento"("equipo_id", "fecha");

-- CreateIndex
CREATE INDEX "Jornada_dependencia_id_idx" ON "Jornada"("dependencia_id");

-- CreateIndex
CREATE UNIQUE INDEX "Lectura_jornada_id_equipo_id_key" ON "Lectura"("jornada_id", "equipo_id");

-- AddForeignKey
ALTER TABLE "Equipo" ADD CONSTRAINT "Equipo_dependencia_id_fkey" FOREIGN KEY ("dependencia_id") REFERENCES "Dependencia"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Evento" ADD CONSTRAINT "Evento_equipo_id_fkey" FOREIGN KEY ("equipo_id") REFERENCES "Equipo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Movimiento" ADD CONSTRAINT "Movimiento_equipo_id_fkey" FOREIGN KEY ("equipo_id") REFERENCES "Equipo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Jornada" ADD CONSTRAINT "Jornada_dependencia_id_fkey" FOREIGN KEY ("dependencia_id") REFERENCES "Dependencia"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lectura" ADD CONSTRAINT "Lectura_jornada_id_fkey" FOREIGN KEY ("jornada_id") REFERENCES "Jornada"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lectura" ADD CONSTRAINT "Lectura_equipo_id_fkey" FOREIGN KEY ("equipo_id") REFERENCES "Equipo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "Dependencia" ADD CONSTRAINT "dependencia_piso_valido" CHECK ("piso" IN (6, 7));
ALTER TABLE "Equipo" ADD CONSTRAINT "pisos_validos" CHECK ("piso" IN (6, 7));
ALTER TABLE "Equipo" ADD CONSTRAINT "prefijo_interno_reservado" CHECK ("placa" NOT ILIKE 'TEC-%');
ALTER TABLE "Jornada" ADD CONSTRAINT "jornada_piso_valido" CHECK ("piso" IN (6, 7));
CREATE UNIQUE INDEX "una_abierta_por_piso" ON "Jornada" ("piso") WHERE "fin" IS NULL;
CREATE UNIQUE INDEX "novedad_desconocida" ON "Lectura" ("jornada_id", "codigo") WHERE "equipo_id" IS NULL;
