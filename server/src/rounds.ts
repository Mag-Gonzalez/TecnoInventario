import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { isDeepStrictEqual } from 'node:util';
import { Database } from './db';
import { Asset, includeArea, lookup, saveAsset, serialize, validateAsset } from './inventory';
import { body, found, Input, integer, requireValue } from './validation';
import { accionJornadaDto, inicioJornadaDto, observacionesDto } from './dto';

export function snapshot(e: Asset) {
  return {
    id: e.id,
    placa: e.placa,
    interno: e.interno,
    descripcion: e.descripcion,
    marca: e.marca,
    modelo: e.modelo,
    serial: e.serial,
    piso: e.piso,
    dependencia: e.dependencia_id,
    nombre: e.dependencia?.nombre ?? null,
  };
}
type Snapshot = ReturnType<typeof snapshot>;

export const withReadings = {
  dependencia: true,
  lecturas: {orderBy: [{fecha: 'desc'}, {id: 'desc'}]},
} satisfies Prisma.JornadaInclude;

type Round = Prisma.JornadaGetPayload<{include: typeof withReadings}>;

export function summary(round: Round) {
  const {dependencia, dependencia_id, esperados, lecturas, ...data} = round;
  const expected = esperados as Snapshot[];
  const expectedIds = new Set(expected.map(e => e.id));
  const seen = new Set(lecturas.filter(l => l.confirmada).map(l => l.equipo_id));
  const pending = expected.filter(e => !seen.has(e.id));
  return {
    ...data,
    dependencia: dependencia_id,
    dependencia_nombre: dependencia?.nombre ?? null,
    esperados: expected,
    pendientes: pending,
    lecturas: lecturas.map(l => ({...l, adicional: l.confirmada && !expectedIds.has(l.equipo_id ?? 0)})),
    verificados: expected.length - pending.length,
    con_observaciones: lecturas.filter(l => l.confirmada && Boolean(l.observaciones?.trim())).length,
    adicionales: [...seen].filter(id => !expectedIds.has(id ?? 0)).length,
    inconsistencias: lecturas.filter(l => l.novedad).length,
  };
}

@Injectable()
export class Rounds {
  constructor(private readonly db: Database) {}

  async list() {
    return (await this.db.jornada.findMany({include: withReadings, orderBy: [{inicio: 'desc'}, {id: 'desc'}]})).map(summary);
  }

  async details(id: number, db: Prisma.TransactionClient = this.db) {
    return summary(found(await db.jornada.findUnique({where: {id}, include: withReadings})));
  }

  private async area(tx: Prisma.TransactionClient, data: Input, floor: number | null) {
    if (data.dependencia == null || data.dependencia === '') return null;
    const id = integer(data.dependencia);
    requireValue(id !== undefined, 'Selecciona una dependencia.');
    const area = await tx.dependencia.findUnique({where: {id}});
    requireValue(
      area?.activa && (floor === null || area.piso === null || area.piso === floor),
      'Selecciona una dependencia activa compatible con el piso.',
    );
    return area;
  }

  start(data: Input) {
    return this.db.write(async tx => {
      const {piso: floor} = inicioJornadaDto(data);
      const area = await this.area(tx, data, floor);
      if (floor !== null && !area) {
        requireValue(!await tx.jornada.count({where: {piso: floor, fin: null}}),
          'Ya existe una jornada abierta en este piso.');
      } else {
        requireValue(!await tx.jornada.count({where: {piso: floor, dependencia_id: area?.id ?? null, fin: null}}),
          'Ya existe una jornada abierta con este mismo alcance.');
      }
      const where: Prisma.EquipoWhereInput = {activo: true};
      if (floor !== null) where.piso = floor;
      if (area && floor === null) where.dependencia_id = area.id;
      const expected = await tx.equipo.findMany({where, include: includeArea, orderBy: [{placa: 'asc'}, {id: 'asc'}]});
      return summary(await tx.jornada.create({
        data: {piso: floor, dependencia_id: area?.id ?? null, esperados: expected.map(snapshot)},
        include: withReadings,
      }));
    });
  }

  act(id: number, input: Input) {
    return this.db.write(async tx => {
      const round = found(await tx.jornada.findUnique({where: {id}, include: {dependencia: true}}));
      requireValue(!round.fin, 'La jornada ya finalizó.');
      const {accion: action, datos: data} = accionJornadaDto(input);
      if (action === 'finalizar' || action === 'reanudar') {
        requireValue(action === 'finalizar' || round.pausada, 'La jornada ya está activa.');
        await tx.jornada.update({where: {id}, data: {fin: action === 'finalizar' ? new Date() : undefined, pausada: false}});
      } else {
        requireValue(!round.pausada, 'Reanuda primero la jornada.');
        if (action === 'pausar') {
          await tx.jornada.update({where: {id}, data: {pausada: true}});
        } else if (action === 'observaciones') {
          requireValue(typeof data.lectura === 'number' && integer(data.lectura) !== undefined, 'Selecciona una lectura.');
          const reading = found(await tx.lectura.findFirst({where: {id: data.lectura, jornada_id: id}}));
          requireValue(reading.confirmada && reading.equipo_id !== null, 'Confirma la presencia antes de editar las observaciones.');
          await tx.lectura.update({where: {id: reading.id}, data: {observaciones: observacionesDto(data.observaciones)}});
        } else if (action === 'dependencia') {
          const area = await this.area(tx, data, round.piso);
          await tx.jornada.update({where: {id}, data: {dependencia_id: area?.id ?? null}});
        } else if (action === 'guardar_verificar') {
          const result = await this.saveAndVerify(tx, round, data);
          return {...await this.details(id, tx), ...result};
        } else {
          requireValue(
            (!round.dependencia || (round.dependencia.activa && (round.piso === null || round.dependencia.piso === null || round.dependencia.piso === round.piso))) &&
              (data.dependencia ?? null) === round.dependencia_id,
            'La dependencia cambió. Actualiza la jornada.',
          );
          const observed = {piso: round.piso, dependencia: round.dependencia_id, nombre: round.dependencia?.nombre ?? null};
          const result = action === 'leer' ? await this.read(tx, id, observed, data) : await this.confirm(tx, id, observed, data);
          return {...await this.details(id, tx), ...result};
        }
      }
      return this.details(id, tx);
    });
  }

  private async saveAndVerify(
    tx: Prisma.TransactionClient,
    round: {id: number; piso: number | null; dependencia_id: number | null; dependencia: {nombre: string} | null},
    input: Input,
  ) {
    const equipoId = integer(input.equipo_id);
    requireValue(equipoId !== undefined, 'Selecciona un equipo válido.');
    const previous = found(await tx.equipo.findUnique({where: {id: equipoId}, include: includeArea}));
    requireValue(previous.activo, 'No se puede verificar un equipo dado de baja.');

    const payload = input.datos ? body(input.datos) : {};
    const validated = await validateAsset(tx, payload, previous, false, true);
    const updated = await saveAsset(tx, validated, previous);

    const observaciones = 'observaciones' in input ? observacionesDto(input.observaciones) : null;
    const observed = {
      piso: updated.piso,
      dependencia: updated.dependencia_id,
      nombre: updated.dependencia?.nombre ?? null,
    };

    let novedad = '';
    if (round.piso !== null && updated.piso !== round.piso) {
      novedad = updated.piso === null ? 'Sin piso' : 'Otro piso';
    } else if (round.dependencia_id !== null && updated.dependencia_id !== round.dependencia_id) {
      novedad = updated.dependencia_id === null ? 'Sin dependencia' : 'Otra dependencia';
    }

    const locationChanged = previous.piso !== updated.piso || previous.dependencia_id !== updated.dependencia_id;
    const codigo = updated.placa || updated.interno || String(updated.id);
    const existing = await tx.lectura.findUnique({
      where: {jornada_id_equipo_id: {jornada_id: round.id, equipo_id: updated.id}},
    });

    const readingData = {
      codigo,
      fecha: new Date(),
      registrado: snapshot(previous),
      observado: observed,
      novedad,
      confirmada: true,
      corregida: locationChanged || (existing?.corregida ?? false),
      observaciones,
    };

    const reading = existing
      ? await tx.lectura.update({where: {id: existing.id}, data: readingData})
      : await tx.lectura.create({data: {...readingData, jornada_id: round.id, equipo_id: updated.id}});

    await tx.evento.create({
      data: {
        equipo_id: updated.id,
        tipo: existing?.confirmada ? 'Actualización de verificación' : 'Verificación física',
        anterior: snapshot(previous),
        nuevo: {...observed, jornada: round.id, novedad},
      },
    });

    return {lectura: reading.id, equipo: serialize(updated), repetida: Boolean(existing?.confirmada)};
  }

  private async read(
    tx: Prisma.TransactionClient,
    jornada_id: number,
    observed: {piso: number | null; dependencia: number | null; nombre: string | null},
    input: Input,
  ) {
    const codigo = typeof input.codigo === 'string' ? input.codigo.trim() : '';
    requireValue(codigo && [...codigo].length <= 100, 'Código inválido.');
    const asset = await tx.equipo.findFirst({where: lookup(codigo), include: includeArea});
    const previous = await tx.lectura.findFirst({where: asset
      ? {jornada_id, equipo_id: asset.id}
      : {jornada_id, equipo_id: null, codigo}});
    if (previous && (previous.confirmada || !asset)) return {lectura: previous.id, repetida: true};
    let novedad = '';
    if (!asset) novedad = 'Desconocido';
    else if (!asset.activo) novedad = 'Baja';
    else if (observed.piso !== null && !asset.piso) novedad = 'Sin ubicación';
    else if (observed.piso !== null && asset.piso !== observed.piso) novedad = 'Otro piso';
    else if (observed.dependencia !== null && asset.dependencia_id !== observed.dependencia) novedad = 'Otra dependencia';
    const data = {codigo, novedad, observado: observed, registrado: asset ? snapshot(asset) : {}, fecha: new Date()};
    const reading = previous
      ? await tx.lectura.update({where: {id: previous.id}, data})
      : await tx.lectura.create({data: {...data, jornada_id, equipo_id: asset?.id}});
    return {lectura: reading.id, repetida: !!previous};
  }

  private async confirm(
    tx: Prisma.TransactionClient,
    jornada_id: number,
    observed: {piso: number | null; dependencia: number | null; nombre: string | null},
    input: Input,
  ) {
    requireValue(typeof input.lectura === 'number' && integer(input.lectura) !== undefined, 'Selecciona una lectura.');
    const reading = found(await tx.lectura.findFirst({where: {id: input.lectura, jornada_id}, include: {equipo: {include: includeArea}}}));
    const asset = reading.equipo;
    requireValue(asset?.activo && reading.novedad !== 'Baja' && !reading.confirmada, 'Esta lectura no se puede confirmar de nuevo.');
    const oldObservation = reading.observado as {dependencia: number | null};
    requireValue(oldObservation.dependencia === observed.dependencia && isDeepStrictEqual(snapshot(asset), reading.registrado),
      'Los datos cambiaron. Vuelve a escanear.');
    const observaciones = 'observaciones' in input ? observacionesDto(input.observaciones) : undefined;
    const corregida = input.corregir === true && !!reading.novedad;
    if (corregida) await saveAsset(tx, {piso: observed.piso, dependencia_id: observed.dependencia}, asset);
    await tx.lectura.update({where: {id: reading.id}, data: {confirmada: true, corregida, observaciones}});
    await tx.evento.create({data: {
      equipo_id: asset.id, tipo: 'Verificación física', anterior: snapshot(asset),
      nuevo: {...reading.observado as Prisma.JsonObject, jornada: jornada_id, novedad: reading.novedad},
    }});
    return {lectura: reading.id};
  }
}
