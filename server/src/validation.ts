import { BadRequestException, NotFoundException } from '@nestjs/common';

export type Input = Record<string, unknown>;
export function requireValue(condition: unknown, message: string): asserts condition {
  if (!condition) throw new BadRequestException({non_field_errors: [message]});
}
export function found<T>(value: T | null | undefined): T {
  if (value == null) throw new NotFoundException({detail: 'No encontrado.'});
  return value;
}
export function field(name: string, message: string): never {
  throw new BadRequestException({[name]: [message]});
}
export function integer(value: unknown): number | undefined {
  if (typeof value !== 'number' && !(typeof value === 'string' && /^\d+$/.test(value))) return;
  const result = Number(value);
  return Number.isSafeInteger(result) && result >= 0 && result <= 2147483647 ? result : undefined;
}
export function id(value: unknown): number {
  return found(integer(value));
}
export function piso(value: unknown): 6 | 7 | undefined {
  const parsed = integer(value);
  return parsed === 6 || parsed === 7 ? parsed : undefined;
}
export function body(value: unknown): Input {
  requireValue(value && typeof value === 'object' && !Array.isArray(value), 'Envía un objeto JSON.');
  return value as Input;
}
export function str(value: unknown, name: string, max: number): string {
  if (typeof value !== 'string' && typeof value !== 'number') field(name, 'Escribe un texto válido.');
  const result = String(value).trim();
  if ([...result].length > max || result.includes('\0')) field(name, `Longitud máxima: ${max}.`);
  return result;
}
export function boolean(value: unknown, name: string): boolean {
  if ([true, 1, '1', 'true', 'on', 'yes'].includes(value as never)) return true;
  if ([false, 0, '0', 'false', 'off', 'no'].includes(value as never)) return false;
  field(name, 'Escribe un booleano válido.');
}
