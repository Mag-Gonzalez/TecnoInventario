import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { Workbook } from 'exceljs';
import { createApp } from '../src/main';
import { Database } from '../src/db';
import { includeArea, saveAsset } from '../src/inventory';
import { extractDocument, seedDemo } from '../src/seed';

type Asset = {id: number; placa: string | null; interno: string; descripcion: string; piso: number | null;
  dependencia: number | null; activo: boolean; valor_ingreso: string | null; dependencia_nombre: string};
type Area = {id: number; piso: number; nombre: string};
type Round = {id: number; dependencia: number; lectura: number; repetida: boolean; pausada: boolean;
  verificados: number; adicionales: number; inconsistencias: number; pendientes: unknown[];
  lecturas: {novedad: string; observaciones: string | null}[]};
let app: Awaited<ReturnType<typeof createApp>>;
let db: Database;
let root: string;
const assets = 'equipos/';
const rounds = 'jornadas/';
const scan = (code: string) => `${assets}placa/${code}/`;
const move = (code: string) => scan(code) + 'ubicacion/';

async function request(path: string, status = 200, method = 'GET', data?: unknown) {
  const multipart = data instanceof FormData;
  const response = await fetch(root + path, {method,
    headers: data === undefined || multipart ? undefined : {'Content-Type': 'application/json'},
    body: data === undefined ? undefined : multipart ? data : JSON.stringify(data)});
  if (response.status !== status) assert.fail(`${method} ${path}: ${response.status} en vez de ${status}: ${await response.text()}`);
  return response;
}

async function json<T = unknown>(path: string, status = 200, method = 'GET', data?: unknown): Promise<T> {
  return (await request(path, status, method, data)).json() as Promise<T>;
}
const create = (data: object) => json<Asset>(assets, 201, 'POST', data);
const area = (nombre = 'Prueba', piso = 6) => json<Area>('dependencias/', 201, 'POST', {nombre, piso});
const patch = (path: string, data: object, status = 200) => json<Asset>(path, status, 'PATCH', data);

before(async () => {
  process.env.APP_ENV = 'test';
  app = await createApp();
  db = app.get(Database);
  await app.listen(0, '127.0.0.1');
  root = await app.getUrl() + '/api/';
  assert.equal((await db.instalacion.findUniqueOrThrow({where: {id: 1}})).entorno, 'test');
});
after(async () => { await app?.close(); });
beforeEach(async () => {
  await db.write(async tx => {
    await tx.lectura.deleteMany();
    await tx.jornada.deleteMany();
    await tx.evento.deleteMany();
    await tx.movimiento.deleteMany();
    await tx.equipo.deleteMany();
    await tx.dependencia.deleteMany();
  });
});

test('busca exactamente por placa y conserva ceros iniciales', async () => {
  await create({placa: '00100000001', descripcion: 'CAMARA'});
  const found = await json<Asset>(scan('00100000001'));
  assert.equal(found.placa, '00100000001');
  assert.equal(found.descripcion, 'CAMARA');
  assert.equal(found.piso, null);
  assert.equal(found.dependencia, null);
});
test('devuelve 404 para una placa desconocida', async () => { await json(scan('0000'), 404); });
test('rechaza una placa duplicada', async () => {
  await create({placa: 'A'});
  const error = await json<object>(assets, 400, 'POST', {placa: 'A'});
  assert.ok('placa' in error);
  assert.equal(await db.equipo.count(), 1);
});
test('asigna ubicación por placa y devuelve representación completa', async () => {
  const dep = await area();
  await create({placa: 'A'});
  const result = await patch(move('A'), {piso: 6, dependencia: dep.id});
  assert.equal(result.dependencia_nombre, dep.nombre);
  assert.equal((await db.equipo.findUniqueOrThrow({where: {placa: 'A'}})).piso, 6);
});
test('actualizar ubicación de una placa inexistente devuelve 404', async () => { await patch(move('A'), {piso: 7}, 404); });
test('rechaza un piso inválido con error de campo', async () => {
  await create({placa: 'A'});
  assert.ok('piso' in await patch(move('A'), {piso: 5}, 400));
});
test('lista, registra y consulta equipos, y acepta PUT', async () => {
  assert.equal((await json<Asset[]>(assets)).length, 0);
  const asset = await create({placa: 'A', valor_ingreso: '200.41'});
  assert.equal((await json<Asset>(assets + asset.id + '/')).valor_ingreso, '200.41');
  assert.equal((await json<Asset>(assets + asset.id + '/', 200, 'PUT', {descripcion: 'UPS'})).descripcion, 'UPS');
  assert.equal(await db.equipo.count(), 1);
});
test('extracción concilia solo 16 filas individuales y el seed demo es idempotente', async () => {
  const lines = Array.from({length: 16}, (_, i) => `5  123  INVE  ${i + 100}  CAMARA  BODEGA  $${i ? '100,00' : '1.000,00'}`);
  const footer = 'CANTIDAD DE BIENES A CARGO:...... 16\nVALOR TOTAL:...... $2.500,00\nCANTIDAD DE BIENES COMO CUENTADANTE MÚLTIPLE:... 91';
  assert.equal(extractDocument([...lines, footer].join('\n')).count, 16);
  assert.throws(() => extractDocument([...lines.slice(1), footer].join('\n')));
  await db.write(tx => seedDemo(tx));
  await db.write(tx => seedDemo(tx));
  assert.equal(await db.equipo.count(), 20);
});
test('alta sin placa, edición, baja y restauración dejan historial', async () => {
  const asset = await create({placa: null, descripcion: 'Prueba'});
  assert.match(asset.interno, /^TEC-\d+$/);
  const path = assets + asset.id + '/';
  await patch(path, {placa: '0003'});
  for (const code of ['0003', asset.interno]) {
    assert.equal((await json<Asset>(scan(code))).interno, asset.interno);
    await json(assets, 400, 'POST', {placa: code});
  }
  for (const activo of [false, true]) assert.equal((await patch(path, {activo})).activo, activo);
  const events = await json<{tipo: string}[]>('eventos/?equipo=' + asset.id);
  assert.deepEqual(events.map(event => event.tipo), ['Restauración', 'Baja', 'Edición', 'Ingreso']);
});
test('rechaza dependencias de otro piso o dadas de baja', async () => {
  const dep = await area('Prueba', 7);
  await json(assets, 400, 'POST', {placa: 'A', piso: 6, dependencia: dep.id});
  await patch('dependencias/' + dep.id + '/', {activa: false});
  await json(assets, 400, 'POST', {placa: 'A', piso: 7, dependencia: dep.id});
  assert.equal((await json<Area>('dependencias/' + dep.id + '/')).piso, 7);
  assert.equal((await json<Area[]>('dependencias/')).length, 1);
});
test('bloquea el restablecimiento fuera de demo', async () => {
  await create({placa: 'A'});
  assert.deepEqual(await json('entorno/'), {demo: false});
  await json('demo/restablecer/', 404, 'POST', {confirmar: true});
  await assert.rejects(db.write(tx => seedDemo(tx, true)));
  assert.equal(await db.equipo.count(), 1);
});
test('protege el código interno durante alta y edición', async () => {
  const asset = await create({placa: 'A'});
  await patch(assets + asset.id + '/', {interno: 'TEC-999999'}, 400);
  await json(assets, 400, 'POST', {placa: 'B', interno: asset.interno});
});
test('rechaza ubicaciones parciales sin generar movimientos', async () => {
  const dep = await area();
  const asset = await create({placa: 'A'});
  for (const endpoint of [move('A'), assets + asset.id + '/']) {
    for (const data of [{piso: 6}, {dependencia: dep.id}, {piso: null, dependencia: null}]) await patch(endpoint, data, 400);
  }
  assert.equal(await db.movimiento.count(), 0);
});
test('historial conserva nombres originales y evita movimientos repetidos', async () => {
  const a = await area();
  const b = await area('Otra', 7);
  const asset = await create({placa: 'A'});
  for (const dep of [a, a, b]) await patch(move('A'), {piso: dep.piso, dependencia: dep.id});
  await json('dependencias/' + a.id + '/', 200, 'PUT', {nombre: 'Renombrada', piso: 6});
  const rows = await json<{piso_anterior: number | null; piso_nuevo: number; dependencia_anterior: string; fecha: string}[]>(assets + asset.id + '/historial/');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].piso_anterior, 6);
  assert.equal(rows[0].piso_nuevo, 7);
  assert.equal(rows[0].dependencia_anterior, 'Prueba');
  assert.equal(rows[1].piso_anterior, null);
  assert.ok(rows[0].fecha);
});
test('un fallo revierte ubicación, historial y eventos en PostgreSQL', async () => {
  const dep = await area();
  const asset = await create({placa: 'A'});
  await assert.rejects(db.write(async tx => {
    const old = await tx.equipo.findUniqueOrThrow({where: {id: asset.id}, include: includeArea});
    await saveAsset(tx, {piso: 6, dependencia_id: dep.id}, old);
    throw new Error('Fallo simulado');
  }), /Fallo simulado/);
  assert.equal((await json<Asset>(scan('A'))).piso, null);
  assert.equal(await db.movimiento.count(), 0);
  assert.equal(await db.evento.count(), 1);
});
test('una ubicación desactualizada no aplica cambios', async () => {
  const dep = await area();
  await create({placa: 'A'});
  await patch(move('A'), {piso: 6, dependencia: dep.id, anterior: [null, null]});
  await patch(move('A'), {piso: 6, dependencia: dep.id, anterior: [null, null]}, 400);
  assert.equal(await db.movimiento.count(), 1);
});

function upload(content: string | ArrayBuffer, status = 200, token?: string, name = 'datos.csv') {
  const form = new FormData();
  form.append('archivo', new Blob([content]), name);
  if (token !== undefined) form.append('confirmar', token);
  return json<{token: string; filas: {error: string}[]; creados: number}>(assets + 'importar/', status, 'POST', form);
}
async function download(path: string) {
  const response = await request(path);
  assert.match(response.headers.get('content-type') ?? '', /spreadsheetml/);
  const workbook = new Workbook();
  await workbook.xlsx.load(await response.arrayBuffer());
  return workbook.worksheets[0];
}
test('importa CSV solo después de confirmar su huella', async () => {
  await area();
  const data = 'placa;fecha_adquisicion;valor_ingreso;piso;dependencia\n0002;31/12/2025;112,31;6;Prueba';
  const {token} = await upload(data);
  assert.ok(token);
  assert.equal(await db.equipo.count(), 0);
  await upload(data + '2', 400, token);
  assert.equal((await upload(data, 201, token)).creados, 1);
  await upload(data, 400, token);
  assert.equal((await json<Asset>(scan('0002'))).valor_ingreso, '112.31');
  assert.equal(await db.movimiento.count(), 1);
});
test('informa filas inválidas y rechaza archivos ilegibles', async () => {
  await create({placa: '001'});
  const result = await upload('placa,fecha_adquisicion,valor_ingreso\n001,,\n002,,\n002,,\n003,2025-02-29,\n004,,12.345\n005,,-1');
  assert.equal(result.token, null);
  assert.equal(result.filas.filter(f => f.error).length, 5);
  await upload('error\n1', 400);
  await upload('archivo', 400, undefined, 'datos.xlsx');
  assert.equal(await db.equipo.count(), 1);
});
test('importa y exporta Excel con placas como texto', async () => {
  const dep = await area();
  await create({placa: '001', piso: 6, dependencia: dep.id});
  const workbook = new Workbook();
  workbook.addWorksheet('Datos').addRows([['Placa', 'Descripción'], ['0002', 'Prueba']]);
  const data = new Uint8Array(await workbook.xlsx.writeBuffer()).buffer;
  const {token} = await upload(data, 200, undefined, 'datos.xlsx');
  await upload(data, 201, token, 'datos.xlsx');
  const sheet = await download(assets + 'exportar/');
  assert.equal(sheet.rowCount, 3);
  assert.equal(sheet.getCell('D2').value, '0002');
  assert.equal(sheet.getCell('P3').value, 6);
  assert.equal(sheet.getCell('Q3').value, 'Prueba');
});
test('valida fecha de Bogotá y mínimo de adquisición en API y CSV', async () => {
  const asset = await create({placa: 'A'});
  const tomorrow = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString().slice(0, 10);
  for (const [field, value] of [['valor_ingreso', '99.99'], ['fecha_adquisicion', tomorrow]]) {
    const data = {[field]: value};
    assert.ok(field in await json<object>(assets, 400, 'POST', {placa: 'B', ...data}));
    assert.ok(field in await patch(assets + asset.id + '/', data, 400));
    assert.equal((await upload(`placa,${field}\nB,${value}`)).token, null);
  }
  assert.equal((await patch(assets + asset.id + '/', {valor_ingreso: '100', fecha_adquisicion: '2025-12-31'})).valor_ingreso, '100.00');
});

async function trip() {
  const a = await area('A');
  const b = await area('B', 7);
  const c = await area('C');
  for (const [placa, dep] of [['X', a], ['Y', b], ['Z', c]] as const) {
    await create({placa, piso: dep.piso, dependencia: dep.id});
  }
  await create({placa: 'S'});
  await create({placa: 'B', activo: false});
  const data = {piso: 6, dependencia: a.id};
  const round = await json<Round>(rounds, 201, 'POST', data);
  const path = rounds + round.id + '/';
  const act = (accion: string, extra = {}, status = 200) => json<Round>(path, status, 'POST', {...data, accion, ...extra});
  return {a, b, c, data, round, path, act};
}
test('jornada completa, inconsistencias, correcciones y lecturas duplicadas', async () => {
  const {b, data, act} = await trip();
  await json(rounds, 400, 'POST', data);
  await json(rounds, 201, 'POST', {piso: 7, dependencia: b.id});
  await act('pausar');
  await act('leer', {codigo: 'X'}, 400);
  await act('reanudar');
  for (const [codigo, expected] of [['X', ''], ['Y', 'Otro piso'], ['Z', 'Otra dependencia'], ['S', 'Sin ubicación'],
    ['B', 'Baja'], ['U', 'Desconocido']]) {
    const result = await act('leer', {codigo});
    assert.equal(result.lecturas[0].novedad, expected);
    if (['B', 'U'].includes(codigo)) {
      await act('confirmar', {lectura: result.lectura}, 400);
      continue;
    }
    if (codigo === 'Y') assert.equal((await json<Asset>(scan(codigo))).piso, 7);
    await act('confirmar', {lectura: result.lectura, corregir: true});
    await act('confirmar', {lectura: result.lectura}, 400);
    const {interno} = await json<Asset>(scan(codigo));
    assert.equal((await act('leer', {codigo: interno})).repetida, true);
  }
  const final = await act('finalizar');
  assert.deepEqual([final.verificados, final.adicionales, final.inconsistencias], [2, 2, 5]);
  await act('leer', {codigo: 'X'}, 400);
  const asset = await json<Asset>(scan('X'));
  await patch(assets + asset.id + '/', {placa: 'NUEVA'});
  assert.deepEqual((await json<Round[]>(rounds)).at(-1), final);
});
test('cambio de dependencia exige contexto actualizado', async () => {
  const {c, act} = await trip();
  assert.equal((await act('dependencia', {dependencia: c.id})).dependencia, c.id);
  await act('leer', {codigo: 'Z'}, 400);
  assert.equal((await act('leer', {codigo: 'Z', dependencia: c.id})).lecturas[0].novedad, '');
  assert.equal((await act('finalizar')).pendientes.length, 2);
});
test('reportes de jornadas y exportaciones filtradas', async () => {
  const {c, path, act} = await trip();
  await act('leer', {codigo: 'U'});
  for (const [type, count] of [['pendientes', 3], ['inconsistencias', 2], ['resultados', 4]] as const) {
    assert.equal((await download(path + 'exportar/?tipo=' + type)).rowCount, count);
  }
  for (const filter of ['piso=7', 'dependencia=' + c.id]) {
    assert.equal((await download(assets + 'exportar/?' + filter)).rowCount, 2);
  }
});
test('jornada pausada mantiene protegida su dependencia', async () => {
  const {a, data, act} = await trip();
  assert.equal((await act('pausar')).pausada, true);
  await patch('dependencias/' + a.id + '/', {activa: false}, 400);
  await json(rounds, 400, 'POST', data);
});
test('confirmar sin corregir conserva la ubicación anterior', async () => {
  const {act} = await trip();
  const {lectura} = await act('leer', {codigo: 'Y'});
  await act('confirmar', {lectura});
  assert.equal((await json<Asset>(scan('Y'))).piso, 7);
  assert.equal((await act('finalizar')).verificados, 0);
});
test('no confirma una lectura obsoleta si el equipo fue dado de baja', async () => {
  const {act} = await trip();
  const {lectura} = await act('leer', {codigo: 'Y'});
  const asset = await json<Asset>(scan('Y'));
  await patch(assets + asset.id + '/', {activo: false});
  await act('confirmar', {lectura, corregir: true}, 400);
  const stored = await json<Asset>(scan('Y'));
  assert.equal(stored.activo, false);
  assert.equal(stored.piso, 7);
});

test('jornada de piso admite presencia sin dependencia y permite cambiar el alcance', async () => {
  const area6 = await area();
  const asset = await create({placa: 'PISO'});
  await patch(move('PISO'), {piso: 6, dependencia: null, anterior: [null, null]});
  const stored = await json<Asset>(scan('PISO'));
  assert.equal(stored.piso, 6);
  assert.equal(stored.dependencia, null);
  const round = await json<Round>(rounds, 201, 'POST', {piso: 6});
  assert.equal(round.dependencia, null);
  const path = rounds + round.id + '/';
  const reading = await json<Round>(path, 200, 'POST', {accion: 'leer', codigo: asset.interno});
  assert.equal(reading.lecturas[0].novedad, '');
  await json(path, 200, 'POST', {accion: 'dependencia', dependencia: area6.id});
  await json(path, 400, 'POST', {accion: 'confirmar', dependencia: area6.id, lectura: reading.lectura});
  await json(path, 200, 'POST', {accion: 'dependencia', dependencia: null});
  const confirmed = await json<Round>(path, 200, 'POST', {accion: 'confirmar', lectura: reading.lectura});
  assert.equal(confirmed.verificados, 1);
  assert.equal((await json<Asset>(scan('PISO'))).dependencia, null);
});

test('guarda y edita observaciones por jornada, las exporta y conserva las anteriores', async () => {
  const {act, path, data} = await trip();
  const {lectura} = await act('leer', {codigo: 'X'});
  await act('confirmar', {lectura, observaciones: 'a'.repeat(2001)}, 400);
  await act('confirmar', {lectura, observaciones: 'Cable faltante\nGolpe en chasis'});
  const edited = 'Falta el cable.\nGolpe en el chasis.';
  await act('observaciones', {lectura, observaciones: edited});
  const persisted = (await json<Round[]>(rounds)).find(round => round.id === Number(path.split('/')[1]));
  assert.equal(persisted?.lecturas[0].observaciones, edited);
  const workbook = await download(path + 'exportar/?tipo=resultados');
  assert.equal(workbook.getCell('Q1').value, 'Observaciones');
  assert.equal(workbook.getCell('Q2').value, edited);
  await act('pausar');
  await act('observaciones', {lectura, observaciones: 'No aplica'}, 400);
  await act('reanudar');
  await act('finalizar');
  await act('observaciones', {lectura, observaciones: ''}, 400);
  const second = await json<Round>(rounds, 201, 'POST', data);
  const nextPath = rounds + second.id + '/';
  const nextReading = await json<Round>(nextPath, 200, 'POST', {...data, accion: 'leer', codigo: 'X'});
  await json(nextPath, 404, 'POST', {accion: 'observaciones', lectura, observaciones: 'Otra jornada'});
  const next = await json<Round>(nextPath, 200, 'POST', {...data, accion: 'confirmar', lectura: nextReading.lectura});
  assert.equal(next.lecturas[0].observaciones, null);
  const asset = await json<Asset>(scan('X'));
  const events = await json<{tipo: string; observaciones?: string}[]>('eventos/?equipo=' + asset.id);
  assert.deepEqual(events.filter(event => event.tipo === 'Verificación física').map(event => event.observaciones), [undefined, edited]);
});
