import { HttpException } from '@nestjs/common';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseInstitutionalList } from '../src/import-institutional';

const header = 'Regional\tCentro\tMódulo\tPlaca\tDescripción\tDescripción actual\tModelo\tSerial\tFecha Adquisición\tMarca\tBodega\tValor de Ingreso';
const detail = 'TIPO N.A. '.repeat(30).trim();
const reports = (pattern: RegExp) => (error: unknown) =>
  error instanceof HttpException && pattern.test(JSON.stringify(error.getResponse()));

const record = ['05', '0001', 'INVE', '000123', 'TELÓN', detail, 'N/A', '000045', '29/02/2024', '.', 'BODEGA', '$ 1.234,56'];

test('interpreta los doce campos, preserva códigos y admite encabezados repetidos', () => {
  const second = [...record];
  second[3] = '000124';
  second[7] = 'N.A.';
  const input = ['\uFEFF' + header, '', ...record, header, ...second, ''].join('\r\n');
  const result = parseInstitutionalList(input, 2, '2469.12');
  assert.equal(result.total, '2469.12');
  assert.deepEqual(result.records[0].data, {
    regional: '05', centro: '0001', modulo: 'INVE', placa: '000123',
    descripcion: 'TELÓN', descripcion_actual: detail, modelo: null, serial: '000045',
    fecha_adquisicion: '2024-02-29', marca: null, bodega: 'BODEGA', valor_ingreso: '1234.56',
  });
  assert.equal(result.records[1].data.serial, null);
});

test('rechaza placas repetidas, fechas inválidas y discrepancias de conciliación', () => {
  assert.throws(() => parseInstitutionalList([...record, ...record].join('\n'), 2, '2469.12'), reports(/repetida/));
  assert.throws(() => parseInstitutionalList(record.join('\n'), 2, '1234.56'), reports(/campos útiles/));
  assert.throws(() => parseInstitutionalList(record.join('\n'), 1, '1234.55'), reports(/Total calculado/));
  const invalid = [...record];
  invalid[8] = '29/02/2023';
  assert.throws(() => parseInstitutionalList(invalid.join('\n'), 1, '1234.56'), reports(/Fecha inválida/));
  invalid[8] = record[8];
  invalid[11] = '$ 1.23,45';
  assert.throws(() => parseInstitutionalList(invalid.join('\n'), 1, '1234.56'), reports(/Valor de ingreso inválido/));
});
