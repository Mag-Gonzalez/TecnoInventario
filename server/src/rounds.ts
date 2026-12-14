import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { isDeepStrictEqual } from 'node:util';
import { Database } from './db';
import { Asset, includeArea, lookup, saveAsset } from './inventory';
import { found, Input, integer, requireValue } from './validation';
import { accionJornadaDto, inicioJornadaDto, observacionesDto } from './dto';

export function snapshot(e: Asset) {
  return {id: e.id, placa: e.placa, interno: e.interno, descripcion: e.descripcion, piso: e.piso,
    dependencia: e.dependencia_id, nombre: e.dependencia?.nombre ?? null};
}
type Snapshot = ReturnType<typeof snapshot>;
export const withReadings = {lecturas: {orderBy: [{fecha: 'desc'}, {id: 'desc'}]}} satisfies Prisma.JornadaInclude;
type Round = Prisma.JornadaGetPayload<{include: {lecturas: true}}>;
export function summary(round: Round) {
  const {dependencia_id, esperados, lecturas, ...data} = round;
  const expected = esperados as Snapshot[];
  const expectedIds = new Set(expected.map(e => e.id));
  const seen = new Set(lecturas.filter(l => l.confirmada).map(l => l.equipo_id));
  const pending = expected.filter(e => !seen.has(e.id));
  return {...data, dependencia: dependencia_id, esperados: expected, pendientes: pending,
    lecturas: lecturas.map(l => ({...l, adicional: l.confirmada && !expectedIds.has(l.equipo_id ?? 0)})),
    verificados: expected.length - pending.length,
    adicionales: [...seen].filter(id => !expectedIds.has(id ?? 0)).length,
    inconsistencias: lecturas.filter(l => l.novedad).length};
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
  private async area(tx: Prisma.TransactionClient, data: Input, floor: number) {
    if (data.dependencia == null) return null;
    const id = integer(data.dependencia);
    requireValue(id !== undefined, 'Selecciona una dependencia.');
    const area = await tx.dependencia.findFirst({where: {id, piso: floor, activa: true}});
    requireValue(area, 'Selecciona una dependencia activa del piso.');
    return area;
  }
  start(data: Input) {
    return this.db.write(async tx => {
      const {piso: floor} = inicioJornadaDto(data);
      const area = await this.area(tx, data, floor);
      requireValue(!await tx.jornada.count({where: {piso: floor, fin: null}}), 'Ya existe una jornada abierta en este piso.');
      const expected = await tx.equipo.findMany({where: {activo: true, piso: floor}, include: includeArea, orderBy: {placa: 'asc'}});
      return summary(await tx.jornada.create({
        data: {piso: floor, dependencia_id: area?.id ?? null, esperados: expected.map(snapshot)}, include: withReadings,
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
        if (action === 'pausar') await tx.jornada.update({where: {id}, data: {pausada: true}});
        else if (action === 'observaciones') {
          requireValue(typeof data.lectura === 'number' && integer(data.lectura) !== undefined, 'Selecciona una lectura.');
          const reading = found(await tx.lectura.findFirst({where: {id: data.lectura, jornada_id: id}}));
          requireValue(reading.confirmada && reading.equipo_id !== null, 'Confirma la presencia antes de editar las observaciones.');
          await tx.lectura.update({where: {id: reading.id}, data: {observaciones: observacionesDto(data.observaciones)}});
        } else if (action === 'dependencia') {
          const area = await this.area(tx, data, round.piso);
          await tx.jornada.update({where: {id}, data: {dependencia_id: area?.id ?? null}});
        } else {
          requireValue((!round.dependencia || (round.dependencia.activa && round.dependencia.piso === round.piso)) &&
            (data.dependencia ?? null) === round.dependencia_id, 'La dependencia cambió. Actualiza la jornada.');
          const observed = {piso: round.piso, dependencia: round.dependencia_id, nombre: round.dependencia?.nombre ?? null};
          const result = action === 'leer' ? await this.read(tx, id, observed, data) : await this.confirm(tx, id, observed, data);
          return {...await this.details(id, tx), ...result};
        }
      }
      return this.details(id, tx);
    });
  }
  private async read(tx: Prisma.TransactionClient, jornada_id: number, observed: {piso: number; dependencia: number | null; nombre: string | null}, input: Input) {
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
    else if (!asset.piso) novedad = 'Sin ubicación';
    else if (asset.piso !== observed.piso) novedad = 'Otro piso';
    else if (observed.dependencia !== null && asset.dependencia_id !== observed.dependencia) novedad = 'Otra dependencia';
    const data = {codigo, novedad, observado: observed, registrado: asset ? snapshot(asset) : {}, fecha: new Date()};
    const reading = previous
      ? await tx.lectura.update({where: {id: previous.id}, data})
      : await tx.lectura.create({data: {...data, jornada_id, equipo_id: asset?.id}});
    return {lectura: reading.id, repetida: !!previous};
  }
  private async confirm(tx: Prisma.TransactionClient, jornada_id: number, observed: {piso: number; dependencia: number | null; nombre: string | null}, input: Input) {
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
