import { Workbook } from 'exceljs';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Database } from '../src/db';
import { saveAsset } from '../src/inventory';
import { Rounds } from '../src/rounds';
import { syncExcelDependencies } from '../src/sync-dependencies-excel';

test('syncExcelDependencies registra dependencias por hoja, relaciona por placa y conserva correcciones manuales', async () => {
  const prevEnv = process.env.APP_ENV;
  process.env.APP_ENV = 'test';
  const db = new Database();
  const dir = await mkdtemp(join(tmpdir(), 'tecno-deps-'));
  try {
    await db.onModuleInit();
    await db.write(async tx => {
      await tx.lectura.deleteMany();
      await tx.jornada.deleteMany();
      await tx.movimiento.deleteMany();
      await tx.evento.deleteMany();
      await tx.equipo.deleteMany();
      await tx.dependencia.deleteMany();
      const manual = await tx.dependencia.create({data: {nombre: 'Manual Especial', piso: 6}});
      await saveAsset(tx, {placa: 'P-100', descripcion: 'Portátil', piso: 6});
      await saveAsset(tx, {placa: 'P-200', descripcion: 'Osciloscopio'});
      await saveAsset(tx, {placa: 'P-300', descripcion: 'Con corrección manual', piso: 6, dependencia_id: manual.id});
      await saveAsset(tx, {descripcion: 'Sin placa'});
    });

    const file = join(dir, 'deps.xlsx');
    const wb = new Workbook();
    const s1 = wb.addWorksheet('TICs e IA');
    s1.addRow(['Numero de Placa']);
    s1.addRow(['P-100']);
    s1.addRow(['P-300']);
    const s2 = wb.addWorksheet('Electrónica');
    s2.addRow(['Numero de Placa']);
    s2.addRow(['P-200']);
    await wb.xlsx.writeFile(file);

    const res = await syncExcelDependencies(db, file, true, 'test');
    assert.equal(res.aplicado, true);
    assert.equal(res.dependenciasPorCrear, 2);
    assert.equal(res.relacionadosAhora, 2);
    assert.equal(res.conflictosManuales.length, 1);
    assert.equal(res.conflictosManuales[0].placa, 'P-300');
    assert.equal(res.sinDeterminar.length, 1);

    const p100 = await db.equipo.findUniqueOrThrow({where: {placa: 'P-100'}, include: {dependencia: true}});
    assert.equal(p100.piso, 6);
    assert.equal(p100.dependencia?.nombre, 'TICs e IA');
    assert.equal(p100.dependencia?.piso, null);

    const p300 = await db.equipo.findUniqueOrThrow({where: {placa: 'P-300'}, include: {dependencia: true}});
    assert.equal(p300.dependencia?.nombre, 'Manual Especial');
  } finally {
    await db.$disconnect();
    await rm(dir, {recursive: true, force: true});
    process.env.APP_ENV = prevEnv;
  }
});

test('jornada general y guardar_verificar actualizan equipo, observaciones y checklist en una transacción', async () => {
  const prevEnv = process.env.APP_ENV;
  process.env.APP_ENV = 'test';
  const db = new Database();
  try {
    await db.onModuleInit();
    const rounds = new Rounds(db);
    let depId = 0;
    let eq1Id = 0;
    let eq2Id = 0;
    await db.write(async tx => {
      await tx.lectura.deleteMany();
      await tx.jornada.deleteMany();
      await tx.movimiento.deleteMany();
      await tx.evento.deleteMany();
      await tx.equipo.deleteMany();
      await tx.dependencia.deleteMany();
      const dep = await tx.dependencia.create({data: {nombre: 'Bio y nano', piso: null}});
      depId = dep.id;
      const e1 = await saveAsset(tx, {placa: '00100', descripcion: 'Microscopio', valor_ingreso: '1500000.00'});
      const e2 = await saveAsset(tx, {placa: '00200', descripcion: 'Balanza', piso: 7, dependencia_id: dep.id});
      eq1Id = e1.id;
      eq2Id = e2.id;
    });

    // General session includes equipment without floor
    const session = await rounds.start({piso: null, dependencia: null});
    assert.equal(session.piso, null);
    assert.equal(session.esperados.length, 2);
    assert.equal(session.verificados, 0);

    // Save & verify eq1 in a single transaction: edit marca, assign piso 6 + dep with piso=null + observaciones
    const after1 = await rounds.act(session.id, {
      accion: 'guardar_verificar',
      equipo_id: eq1Id,
      datos: {
        placa: '00100',
        descripcion: 'Microscopio óptico',
        marca: 'Zeiss',
        modelo: 'EVO 10',
        piso: 6,
        dependencia: depId,
      },
      observaciones: 'Falta cable de poder',
    });
    assert.equal(after1.verificados, 1);
    assert.equal(after1.con_observaciones, 1);
    assert.equal(after1.pendientes.length, 1);
    assert.equal(after1.pendientes[0].id, eq2Id);

    // Duplicate plate rejection inside guardar_verificar
    await assert.rejects(() => rounds.act(session.id, {
      accion: 'guardar_verificar',
      equipo_id: eq1Id,
      datos: {placa: '00200', descripcion: 'Microscopio óptico', piso: 6, dependencia: depId},
      observaciones: '',
    }));

    // Re-verifying same item updates observations without duplicating lectura
    const after1Again = await rounds.act(session.id, {
      accion: 'guardar_verificar',
      equipo_id: eq1Id,
      datos: {placa: '00100', descripcion: 'Microscopio óptico', piso: 6, dependencia: depId},
      observaciones: 'Cable de poder encontrado',
    });
    assert.equal(after1Again.verificados, 1);
    assert.equal(after1Again.lecturas.length, 1);
    assert.equal(after1Again.lecturas[0].observaciones, 'Cable de poder encontrado');

    const eq1Db = await db.equipo.findUniqueOrThrow({where: {id: eq1Id}});
    assert.equal(eq1Db.piso, 6);
    assert.equal(eq1Db.dependencia_id, depId);
    assert.equal(eq1Db.marca, 'Zeiss');
  } finally {
    await db.$disconnect();
    process.env.APP_ENV = prevEnv;
  }
});
