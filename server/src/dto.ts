import type { Prisma } from '@prisma/client';
import { field, Input, integer, piso, requireValue } from './validation';

export type EquipoDto = Pick<Prisma.EquipoUncheckedCreateInput,
  'placa' | 'activo' | 'regional' | 'centro' | 'modulo' | 'descripcion' | 'descripcion_actual' |
  'modelo' | 'serial' | 'fecha_adquisicion' | 'marca' | 'bodega' | 'valor_ingreso' |
  'piso' | 'dependencia_id'>;

export function ubicacionDto(input: Input, allowPartial = false) {
  const rawPiso = input.piso === '' ? null : input.piso;
  const rawDep = input.dependencia === '' ? null : input.dependencia;
  const floor = rawPiso == null ? null : piso(rawPiso);
  const area = rawDep == null ? null : integer(rawDep);
  if (rawPiso != null && !floor) field('piso', 'Selecciona el piso 6 o 7.');
  if (rawDep != null && area === undefined) field('dependencia', 'Selecciona una dependencia válida.');
  if (allowPartial) {
    return {piso: floor ?? null, dependencia_id: area ?? null};
  }
  if (floor && rawDep === null) return {piso: floor, dependencia_id: null};
  requireValue(floor && area, 'Selecciona piso y dependencia.');
  return {piso: floor, dependencia_id: area};
}

export function inicioJornadaDto(input: Input) {
  const rawPiso = input.piso === '' ? null : input.piso;
  if (rawPiso === null || rawPiso === undefined) {
    return {piso: null as null};
  }
  const floor = piso(rawPiso);
  requireValue(floor, 'Selecciona el piso 6 o 7.');
  return {piso: floor};
}

const actions = [
  'finalizar',
  'reanudar',
  'pausar',
  'dependencia',
  'leer',
  'confirmar',
  'observaciones',
  'guardar_verificar',
] as const;
type Action = typeof actions[number];

export function accionJornadaDto(input: Input): {accion: Action; datos: Input} {
  const action = actions.find(value => value === input.accion);
  requireValue(action, 'Operación desconocida.');
  return {accion: action, datos: input};
}

export function observacionesDto(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  requireValue(typeof value === 'string', 'Escribe las observaciones como texto.');
  const text = value.trim();
  requireValue([...text].length <= 2000 && !text.includes('\0'), 'Usa hasta 2000 caracteres en las observaciones.');
  return text || null;
}
