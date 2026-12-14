import { execFileSync } from 'node:child_process';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { Prisma } from '@prisma/client';
import { Database } from './db';
import { saveAsset, validateAsset } from './inventory';
import { body, requireValue } from './validation';

export async function seedDemo(tx: Prisma.TransactionClient, reset = false) {
  if (reset) {
    const marker = await tx.instalacion.findUnique({where: {id: 1}});
    requireValue(marker?.entorno === 'demo', 'Solo se puede restablecer la demostración.');
    await tx.lectura.deleteMany();
    await tx.jornada.deleteMany();
    await tx.evento.deleteMany();
    await tx.movimiento.deleteMany();
    await tx.equipo.deleteMany();
    await tx.dependencia.deleteMany();
  }
  const areas = [];
  for (const floor of [6, 7]) {
    for (const letter of ['A', 'B']) {
      const nombre = `PRUEBA · ${floor}${letter}`;
      areas.push(await tx.dependencia.upsert({where: {nombre}, create: {nombre, piso: floor}, update: {}}));
    }
  }
  for (let i = 0; i < 20; i++) {
    const placa = `DEMO-${String(i + 1).padStart(3, '0')}`;
    const area = i < 16 ? areas[(i < 10 ? 0 : 2) + i % 2] : undefined;
    const descripcion = i < 16 ? `PRUEBA · Equipo ${i + 1}` : i === 19 ? 'PRUEBA · Retirado' : `PRUEBA · Sin ubicación ${i - 15}`;
    if (!await tx.equipo.findUnique({where: {placa}})) await saveAsset(tx, {
      placa, descripcion, activo: i !== 19, piso: area?.piso, dependencia_id: area?.id,
    });
  }
}

const documentCount = 16;
type Source = {regional: string; centro: string; modulo: string; placa: string; descripcion: string; bodega: string; valor_ingreso: string};

export function extractDocument(text: string) {
  const rows: Source[] = [];
  const individual = /^\s*(\d+)\s{2,}(\d+)\s{2,}(\S+)\s{2,}(\d+)\s{2,}(.+?)\s{2,}(.+?)\s{2,}\$([\d.]+,\d{2})\s*$/;
  const lines = text.split(/\r?\n/);
  for (const [index, line] of lines.entries()) {
    const match = individual.exec(line);
    if (!match) continue;
    const [, regional, centro, modulo, placa, descripcion, warehouse, value] = match;
    const column = line.indexOf(warehouse, line.indexOf(placa) + placa.length);
    const continuation = lines[index + 1];
    const bodega = continuation && continuation.slice(0, column).trim() === '' &&
      continuation.slice(column).trim() && !continuation.includes('$')
      ? `${warehouse.trim()} ${continuation.trim()}` : warehouse.trim();
    rows.push({regional, centro, modulo, placa, descripcion: descripcion.trim(), bodega,
      valor_ingreso: value.replaceAll('.', '').replace(',', '.')});
  }
  const count = /CANTIDAD DE BIENES A CARGO:[.\s]*(\d+)/.exec(text)?.[1];
  const amount = /VALOR TOTAL:[.\s]*\$([\d.]+,\d{2})/.exec(text)?.[1]?.replaceAll('.', '').replace(',', '.');
  const sum = rows.reduce((total, row) => total.plus(row.valor_ingreso), new Prisma.Decimal(0));
  requireValue(rows.length === Number(count) && count === String(documentCount) &&
    amount && sum.eq(amount) && new Set(rows.map(row => row.placa)).size === rows.length,
  'Las filas individuales no cuadran con el total del documento.');
  return {count: rows.length, total: sum.toFixed(2), records: rows};
}

async function seedInstitutional(db: Database) {
  const path = resolve(process.env.INVENTORY_SOURCE ?? 'private/equipos_privados.json');
  const input: unknown = JSON.parse(await readFile(path, 'utf8'));
  const source = body(input);
  requireValue(source.count === documentCount && Array.isArray(source.records) && source.records.length === source.count,
    'Se requieren los 16 registros individuales.');
  const records = source.records.map(body);
  const plates = records.map(record => record.placa);
  requireValue(plates.every(plate => typeof plate === 'string' && plate.trim() === plate && plate.length > 0) &&
    new Set(plates).size === records.length, 'Las placas deben ser únicas y válidas.');
  const total = records.reduce((sum, row) => sum.plus(String(row.valor_ingreso)), new Prisma.Decimal(0));
  requireValue(typeof source.total === 'string' && total.eq(source.total), 'El valor total debe coincidir con el documento.');
  const created = await db.write(async tx => {
    let count = 0;
    for (const record of records) {
      const placa = String(record.placa);
      if (await tx.equipo.findUnique({where: {placa}})) continue;
      await saveAsset(tx, await validateAsset(tx, record));
      count++;
    }
    return count;
  });
  console.log(`Fuente validada: ${records.length} equipos, COP ${total.toFixed(2)}. Creados: ${created}. Existentes: ${records.length - created}.`);
}

async function run() {
  const [action, pdf, destination] = process.argv.slice(2);
  if (action === 'extract') {
    requireValue(pdf, 'Indica la ruta del PDF institucional.');
    const target = resolve(destination ?? process.env.INVENTORY_SOURCE ?? 'private/equipos_privados.json');
    const text = execFileSync('pdftotext', ['-layout', resolve(pdf), '-'], {encoding: 'utf8'});
    const source = extractDocument(text);
    await mkdir(dirname(target), {recursive: true, mode: 0o700});
    await writeFile(target, JSON.stringify(source, null, 2) + '\n', {flag: 'wx', mode: 0o600});
    console.log(`${source.count} registros individuales extraídos. Total: COP ${source.total}.`);
    return;
  }
  requireValue(action === 'institutional' || action === 'demo', 'Indica institutional o demo.');
  const db = new Database();
  requireValue(db.settings.mode === action, 'El seed debe coincidir con APP_ENV.');
  try {
    await db.onModuleInit();
    if (action === 'institutional') await seedInstitutional(db);
    else await db.write(tx => seedDemo(tx));
  } finally {
    await db.$disconnect();
  }
}

if (require.main === module) {
  void run().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'No se pudo ejecutar el seed.');
    process.exitCode = 1;
  });
}
