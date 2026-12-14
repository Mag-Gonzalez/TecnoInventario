import { Injectable } from '@nestjs/common';
import { Dependencia, Prisma } from '@prisma/client';
import { Database } from './db';
import { boolean, field, found, Input, piso, requireValue, str } from './validation';
import { EquipoDto, ubicacionDto } from './dto';

export const textFields = {
  regional: 100, centro: 100, modulo: 100, descripcion: 255, descripcion_actual: 1000,
  modelo: 150, serial: 150, marca: 150, bodega: 255,
} as const;
export const columns = [
  'regional', 'centro', 'modulo', 'placa', 'descripcion', 'descripcion_actual', 'modelo',
  'serial', 'fecha_adquisicion', 'marca', 'bodega', 'valor_ingreso', 'piso', 'dependencia',
] as const;
export const includeArea = {dependencia: true} as const;
export type Asset = Prisma.EquipoGetPayload<{include: typeof includeArea}>;
export const lookup = (code: string) => ({OR: [{placa: code}, {interno: code}]});
const byDate = [{fecha: 'desc'}, {id: 'desc'}] as const;

export function serialize(e: Asset) {
  const { dependencia, dependencia_id, ...asset } = e;
  return {
    ...asset,
    dependencia: dependencia_id,
    dependencia_nombre: dependencia?.nombre ?? null,
    fecha_adquisicion: e.fecha_adquisicion?.toISOString().slice(0, 10) ?? null,
    valor_ingreso: e.valor_ingreso?.toFixed(2) ?? null,
  };
}

export async function validateAsset(
  db: Prisma.TransactionClient,
  input: Input,
  previous?: Asset,
  onlyLocation = false,
  allowPartialLocation = false,
) {
  const data: EquipoDto = {};
  if (!onlyLocation) {
    for (const name of Object.keys(textFields) as (keyof typeof textFields)[]) {
      if (name in input) data[name] = str(input[name], name, textFields[name]);
    }
    if ('placa' in input) {
      const plate = input.placa === null ? '' : str(input.placa, 'placa', 100);
      if (/^TEC-/i.test(plate) || /[^ -~]|\//.test(plate) || plate === '.' || plate === '..') {
        field('placa', 'Placa inválida. TEC- está reservado a identificadores internos.');
      }
      data.placa = plate || null;
      if (plate) {
        const duplicate = await db.equipo.findUnique({where: {placa: plate}});
        if (duplicate && duplicate.id !== previous?.id) field('placa', 'Ya existe equipo con este placa.');
      }
    }
    if ('interno' in input) requireValue(previous && input.interno === previous.interno,
      previous ? 'El código interno no se puede cambiar.' : 'El código interno lo genera el sistema.');
    if ('activo' in input) data.activo = boolean(input.activo, 'activo');
    if ('fecha_adquisicion' in input) {
      const value = input.fecha_adquisicion;
      const date = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(value) : null;
      const today = new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Bogota', dateStyle: 'short'});
      const parts = today.formatToParts(new Date());
      const local = ['year', 'month', 'day'].map(type => parts.find(p => p.type === type)?.value).join('-');
      if (value != null && (!date || !Number.isFinite(+date) || date.toISOString().slice(0, 10) !== value || value.startsWith('0000-'))) {
        field('fecha_adquisicion', 'Fecha de adquisición inválida.');
      }
      if (date && date > new Date(local + 'T00:00:00Z')) field('fecha_adquisicion', 'La fecha de adquisición no puede ser posterior a hoy.');
      data.fecha_adquisicion = date;
    }
    if ('valor_ingreso' in input) {
      const value = input.valor_ingreso;
      if (value == null || value === '') data.valor_ingreso = null;
      else {
        if (typeof value !== 'number' && typeof value !== 'string') field('valor_ingreso', 'Valor de ingreso inválido.');
        const text = String(value).trim();
        if (!/^[+-]?\d{1,12}(\.\d{1,2})?$/.test(text)) field('valor_ingreso', 'Usa hasta 12 dígitos enteros y dos decimales.');
        const amount = new Prisma.Decimal(text);
        if (amount.lt(100)) field('valor_ingreso', 'El valor de ingreso debe ser de al menos $100 COP.');
        data.valor_ingreso = amount;
      }
    }
    const plate = 'placa' in data ? data.placa : previous?.placa;
    requireValue(plate || (data.descripcion ?? previous?.descripcion),
      previous ? 'Se requiere una descripción o placa.' : 'Escribe una descripción para el equipo sin placa.');
  }
  if (onlyLocation || 'piso' in input || 'dependencia' in input) {
    const {piso: floor, dependencia_id: area} = ubicacionDto(input, allowPartialLocation);
    if (area !== null) {
      const dep = await db.dependencia.findUnique({where: {id: area}});
      requireValue(
        dep?.activa && (dep.piso === null || floor === null || dep.piso === floor),
        'La dependencia debe estar activa y pertenecer al piso.',
      );
    }
    requireValue(!previous || previous.activo, 'Equipo dado de baja.');
    if (previous && 'anterior' in input) {
      requireValue(JSON.stringify(input.anterior) === JSON.stringify([previous.piso, previous.dependencia_id]),
        'La ubicación cambió. Consulta el equipo nuevamente.');
    }
    data.piso = floor;
    data.dependencia_id = area;
  }
  return data;
}

const location = (e?: Asset) => ({piso: e?.piso ?? null, dependencia: e?.dependencia?.nombre ?? null});
export async function saveAsset(db: Prisma.TransactionClient, data: Prisma.EquipoUncheckedCreateInput, old?: Asset) {
  let equipo = old
    ? await db.equipo.update({where: {id: old.id}, data, include: includeArea})
    : await db.equipo.create({data, include: includeArea});
  if (!equipo.interno) {
    equipo = await db.equipo.update({
      where: {id: equipo.id}, data: {interno: `TEC-${String(equipo.id).padStart(6, '0')}`}, include: includeArea,
    });
  }
  const events: Prisma.EventoCreateManyInput[] = [];
  const equipo_id = equipo.id;
  if (!old) events.push({equipo_id, tipo: 'Ingreso', nuevo: {identificador: equipo.placa || equipo.interno}});
  else {
    const before = serialize(old);
    const after = serialize(equipo);
    const changed = [...Object.keys(textFields), 'placa', 'fecha_adquisicion', 'valor_ingreso'] as (keyof typeof before)[];
    const fields = changed.filter(key => before[key] !== after[key]);
    if (fields.length) {
      const values = (item: typeof before) => Object.fromEntries(fields.map(key => [key, String(item[key] ?? '')]));
      events.push({equipo_id, tipo: 'Edición', anterior: values(before), nuevo: values(after)});
    }
    if (old.activo !== equipo.activo) events.push({
      equipo_id, tipo: equipo.activo ? 'Restauración' : 'Baja',
      anterior: {activo: old.activo}, nuevo: {activo: equipo.activo},
    });
  }
  if ((old?.piso ?? null) !== equipo.piso || (old?.dependencia_id ?? null) !== equipo.dependencia_id) {
    const anterior = location(old);
    const nuevo = location(equipo);
    events.push({equipo_id, tipo: old?.piso ? 'Traslado' : 'Asignación', anterior, nuevo});
    await db.movimiento.create({data: {
      equipo_id, piso_anterior: anterior.piso, piso_nuevo: nuevo.piso,
      dependencia_anterior: anterior.dependencia ?? '', dependencia_nueva: nuevo.dependencia ?? '',
    }});
  }
  if (events.length) await db.evento.createMany({data: events});
  return equipo;
}

@Injectable()
export class Inventory {
  constructor(readonly db: Database) {}

  async list() {
    return (await this.db.equipo.findMany({include: includeArea, orderBy: [{placa: 'asc'}, {id: 'asc'}]})).map(serialize);
  }
  async get(where: Prisma.EquipoWhereInput) {
    return serialize(found(await this.db.equipo.findFirst({where, include: includeArea})));
  }
  async save(input: Input, where?: Prisma.EquipoWhereInput, onlyLocation = false) {
    return this.db.write(async tx => {
      const previous = where ? found(await tx.equipo.findFirst({where, include: includeArea})) : undefined;
      return serialize(await saveAsset(tx, await validateAsset(tx, input, previous, onlyLocation), previous));
    });
  }
  areas() {
    return this.db.dependencia.findMany({orderBy: {nombre: 'asc'}});
  }
  async area(id: number) {
    return found(await this.db.dependencia.findUnique({where: {id}}));
  }
  async saveArea(input: Input, id?: number, full = false) {
    return this.db.write(async tx => {
      const old = id === undefined ? undefined : found(await tx.dependencia.findUnique({where: {id}}));
      const data: Partial<Pick<Dependencia, 'nombre' | 'piso' | 'activa'>> = {};
      if ('nombre' in input || !old || full) {
        data.nombre = str(input.nombre, 'nombre', 255);
        if (!data.nombre) field('nombre', 'Este campo no puede estar en blanco.');
        const duplicate = await tx.dependencia.findUnique({where: {nombre: data.nombre}});
        if (duplicate && duplicate.id !== id) field('nombre', 'Ya existe una dependencia con este nombre.');
      }
      if ('piso' in input || !old || full) data.piso = piso(input.piso) ?? field('piso', 'Selecciona el piso 6 o 7.');
      if ('activa' in input) data.activa = boolean(input.activa, 'activa');
      if (!old) return tx.dependencia.create({data: {...data, nombre: data.nombre!}});
      if (data.activa === false || (data.piso !== undefined && data.piso !== old.piso)) {
        requireValue(!await tx.jornada.count({where: {dependencia_id: id, fin: null}}),
          'Cambia la dependencia de la jornada abierta antes de desactivar o trasladar esta dependencia.');
      }
      if (data.piso !== undefined && data.piso !== old.piso) {
        requireValue(!await tx.equipo.count({where: {dependencia_id: id}}), 'Traslada los equipos antes de cambiar el piso.');
      }
      return tx.dependencia.update({where: {id}, data});
    });
  }
  async history(id: number) {
    await this.get({id});
    return this.db.movimiento.findMany({where: {equipo_id: id}, orderBy: [...byDate]});
  }
  async events(asset?: number) {
    const rows = await this.db.evento.findMany({
      where: {equipo_id: asset}, orderBy: [...byDate], include: {equipo: {select: {interno: true, placa: true}}},
    });
    const readings = await this.db.lectura.findMany({
      where: {equipo_id: asset, observaciones: {not: null}},
      select: {equipo_id: true, jornada_id: true, observaciones: true},
    });
    const notes = new Map(readings.map(r => [`${r.equipo_id}:${r.jornada_id}`, r.observaciones]));
    return rows.map(({equipo, ...event}) => {
      const jornada = (event.nuevo as Prisma.JsonObject | null)?.jornada;
      const observaciones = event.tipo === 'Verificación física'
        ? notes.get(`${event.equipo_id}:${jornada}`) : undefined;
      return {...event, observaciones, equipo__interno: equipo.interno, equipo__placa: equipo.placa};
    });
  }
}
