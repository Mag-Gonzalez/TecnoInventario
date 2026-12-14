import type { Prisma } from '@prisma/client';
import { field, Input, integer, piso, requireValue } from './validation';

export type EquipoDto = Pick<Prisma.EquipoUncheckedCreateInput,
  'placa' | 'activo' | 'regional' | 'centro' | 'modulo' | 'descripcion' | 'descripcion_actual' |
  'modelo' | 'serial' | 'fecha_adquisicion' | 'marca' | 'bodega' | 'valor_ingreso' |
  'piso' | 'dependencia_id'>;

export function ubicacionDto(input: Input) {
  const floor = piso(input.piso);
  const area = integer(input.dependencia);
  if (input.piso != null && !floor) field('piso', 'Selecciona el piso 6 o 7.');
  if (floor && input.dependencia === null) return {piso: floor, dependencia_id: null};
  requireValue(floor && area, 'Selecciona piso y dependencia.');
  return {piso: floor, dependencia_id: area};
}

export function inicioJornadaDto(input: Input) {
  const floor = piso(input.piso);
  requireValue(floor, 'Selecciona el piso 6 o 7.');
  return {piso: floor};
}

const actions = ['finalizar', 'reanudar', 'pausar', 'dependencia', 'leer', 'confirmar', 'observaciones'] as const;
type Action = typeof actions[number];

export function accionJornadaDto(input: Input): {accion: Action; datos: Input} {
  const action = actions.find(value => value === input.accion);
  requireValue(action, 'Operación desconocida.');
  return {accion: action, datos: input};
}

export function observacionesDto(value: unknown): string | null {
  requireValue(typeof value === 'string', 'Escribe las observaciones como texto.');
  const text = value.trim();
  requireValue([...text].length <= 2000 && !text.includes('\0'), 'Usa hasta 2000 caracteres en las observaciones.');
  return text || null;
}
