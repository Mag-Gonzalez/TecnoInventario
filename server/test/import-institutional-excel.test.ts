import { HttpException } from '@nestjs/common';
import { Workbook } from 'exceljs';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Database } from '../src/db';
import { parseInstitutionalExcel, replaceInstitutionalInventory } from '../src/import-institutional-excel';
import { saveAsset } from '../src/inventory';

const headers = [
  'Codigo ', 'Descripcion regional', 'Codigo Cencos', 'Descripcion Centro de Costo', 'Area', 'Modulo ',
  'Codigo ', 'Descripcion Almacen', 'Codigo ', 'Descripcion Bodega', 'Cedula Cuentadante', 'Nombre',
  'Clase', 'Contrato', 'Fecha incial ', 'Fecha final ', 'Codigo ', 'Descripcion Segmento', 'Consecutivo',
  'Tipo Codigo', 'Tipo Descripcion', 'Descripcion Elemento', 'Numero de Placa', 'Atributos',
  'Fecha Adquisicion', 'Descripcion Unimed', 'Cantidad', 'Cantidad Transito', 'Valor Adquisicion',
  'Otros Costos', 'Costo Total', 'Vida Útil', 'Codigo Areadante', 'Ficha Sofia', 'Placa Padre',
  'Última Fecha Inventario', 'Tipo convenio', 'Rubro presupuestal',
];

function makeRow(placa: string, desc: string, attrs: string, excelDate: number, valor: number) {
  const row: (string | number | null)[] = Array.from({length: headers.length}, () => '');
  row[0] = '05';
  row[2] = '940210';
  row[5] = 'INVE';
  row[9] = 'CTRO DE SERV Y GEST EMPRESAR -ANTIOQUIA';
  row[21] = desc;
  row[22] = placa;
  row[23] = attrs;
  row[24] = excelDate;
  row[28] = valor;
  row[30] = valor;
  return row;
}

const reports = (pattern: RegExp) => (error: unknown) =>
  error instanceof HttpException && pattern.test(JSON.stringify(error.getResponse()));

test('parseInstitutionalExcel lee múltiples hojas, preserva ceros y valida duplicados', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tecno-excel-'));
  try {
    const file = join(dir, 'oficial.xlsx');
    const wb = new Workbook();
    const s1 = wb.addWorksheet('Hoja Uno');
    s1.addRow(headers);
    s1.addRow(makeRow(
      '000940201',
      'COMPUTADOR PORTATIL >> TIPO ELEMENTO DEVOLUTIVO',
      'MARCA:LENOVO;SERIAL:000ABC123;MODELO:E14;OBSERVACIONES:Equipo de pruebas',
      45292.5,
      3500000.5,
    ));
    const s2 = wb.addWorksheet('Hoja Dos');
    s2.addRow(headers);
    s2.addRow(makeRow(
      '940202',
      'MESA >> MATERIAL=METAL',
      'MARCA:N/A;SERIAL:.;MODELO:N.A.;OBSERVACIONES:Mesa de trabajo',
      44175,
      250000,
    ));
    await wb.xlsx.writeFile(file);

    const parsed = await parseInstitutionalExcel(file);
    assert.equal(parsed.sheets.length, 2);
    assert.equal(parsed.records.length, 2);
    assert.equal(parsed.total, '3750000.50');
    assert.equal(parsed.records[0].data.placa, '000940201');
    assert.equal(parsed.records[0].data.serial, '000ABC123');
    assert.equal(parsed.records[0].data.regional, '05');
    assert.equal(parsed.records[0].data.fecha_adquisicion, '2024-01-01');
    assert.equal(parsed.records[0].data.valor_ingreso, '3500000.50');
    assert.equal(parsed.records[1].data.marca, null);
    assert.equal(parsed.records[1].data.serial, null);
    assert.equal(parsed.records[1].data.modelo, null);

    // Duplicate plate across sheets must be rejected
    s2.addRow(makeRow('000940201', 'DUPLICADO >> X', 'MARCA:X;SERIAL:Y;MODELO:Z;OBSERVACIONES:W', 44175, 100000));
    const dupFile = join(dir, 'dup.xlsx');
    await wb.xlsx.writeFile(dupFile);
    await assert.rejects(() => parseInstitutionalExcel(dupFile), reports(/Placa duplicada/));
  } finally {
    await rm(dir, {recursive: true, force: true});
  }
});

test('replaceInstitutionalInventory conserva historial/ubicación de coincidentes y retira ausentes sin borrar historial', async () => {
  const prevEnv = process.env.APP_ENV;
  process.env.APP_ENV = 'test';
  const db = new Database();
  try {
    await db.onModuleInit();
    await db.write(async tx => {
      await tx.lectura.deleteMany();
      await tx.jornada.deleteMany();
      await tx.movimiento.deleteMany();
      await tx.evento.deleteMany();
      await tx.equipo.deleteMany();
      await tx.dependencia.deleteMany();
      const dep = await tx.dependencia.create({data: {nombre: 'Laboratorio Bio', piso: 6}});
      await saveAsset(tx, {
        placa: 'PLACA-KEEP', descripcion: 'EQUIPO VIEJO', piso: 6, dependencia_id: dep.id,
        valor_ingreso: '100000.00',
      });
      await saveAsset(tx, {
        placa: 'PLACA-RETIRE', descripcion: 'EQUIPO RETIRADO', piso: 6, dependencia_id: dep.id,
        valor_ingreso: '200000.00',
      });
    });

    const keepBefore = await db.equipo.findUniqueOrThrow({where: {placa: 'PLACA-KEEP'}});
    const records = [
      {
        sheet: 'Hoja 1', row: 2,
        data: {
          regional: '5', centro: '940210', modulo: 'INVE', placa: 'PLACA-KEEP',
          descripcion: 'EQUIPO ACTUALIZADO', descripcion_actual: 'Detalle nuevo',
          modelo: 'M1', serial: 'S1', fecha_adquisicion: '2024-05-10',
          marca: 'HP', bodega: 'BODEGA', valor_ingreso: '500000.00',
        },
      },
      {
        sheet: 'Hoja 1', row: 3,
        data: {
          regional: '5', centro: '940210', modulo: 'INVE', placa: 'PLACA-NEW',
          descripcion: 'EQUIPO NUEVO', descripcion_actual: null,
          modelo: null, serial: null, fecha_adquisicion: '2024-05-11',
          marca: null, bodega: 'BODEGA', valor_ingreso: '300000.00',
        },
      },
    ];

    const dry = await replaceInstitutionalInventory(db, records, false, 'test');
    assert.equal(dry.aplicado, false);
    assert.equal(dry.coincidentes, 1);
    assert.equal(dry.nuevos, 1);
    assert.equal(dry.retirados, 1);

    const applied = await replaceInstitutionalInventory(db, records, true, 'test');
    assert.equal(applied.aplicado, true);
    assert.equal(applied.finalesActivos, 2);
    assert.equal(applied.retirados, 1);

    const keepAfter = await db.equipo.findUniqueOrThrow({where: {placa: 'PLACA-KEEP'}});
    assert.equal(keepAfter.id, keepBefore.id);
    assert.equal(keepAfter.interno, keepBefore.interno);
    assert.equal(keepAfter.piso, 6);
    assert.equal(keepAfter.dependencia_id, keepBefore.dependencia_id);
    assert.equal(keepAfter.descripcion, 'EQUIPO ACTUALIZADO');

    const retiredAfter = await db.equipo.findUniqueOrThrow({where: {placa: 'PLACA-RETIRE'}});
    assert.equal(retiredAfter.activo, false);
    const retiredEvents = await db.evento.findMany({where: {equipo_id: retiredAfter.id}});
    assert.ok(retiredEvents.some(e => e.tipo === 'Baja'));

    const createdAfter = await db.equipo.findUniqueOrThrow({where: {placa: 'PLACA-NEW'}});
    assert.equal(createdAfter.piso, null);
    assert.equal(createdAfter.dependencia_id, null);
  } finally {
    await db.$disconnect();
    process.env.APP_ENV = prevEnv;
  }
});
