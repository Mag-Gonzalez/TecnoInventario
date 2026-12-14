import { HttpException } from '@nestjs/common';
import { readFile } from 'node:fs/promises';
import { Prisma } from '@prisma/client';
import { Database } from './db';
import { columns, includeArea, saveAsset, serialize, validateAsset } from './inventory';
import { requireValue } from './validation';

const sourceFields = columns.slice(0, 12) as readonly Exclude<typeof columns[number], 'piso' | 'dependencia'>[];
type SourceField = typeof sourceFields[number];
type AssetRecord = {line: number; data: Record<SourceField, string | null>};
const header = 'regional centro modulo placa descripcion descripcion actual modelo serial fecha adquisicion marca bodega valor de ingreso';
const missing = /^(?:N\/A|N\.A\.|\.)$/i;

function decimal(text: string) {
  const match = /^\$?\s*((?:\d+|\d{1,3}(?:\.\d{3})+)),(\d{2})$/.exec(text);
  return match ? `${match[1].replaceAll('.', '')}.${match[2]}` : null;
}

export function parseInstitutionalList(text: string, expectedCount: number, expectedTotal: string) {
  requireValue(Number.isSafeInteger(expectedCount) && expectedCount > 0, 'Cantidad esperada inválida.');
  requireValue(/^\d+\.\d{2}$/.test(expectedTotal), 'Escribe el total de control con punto decimal y dos centavos.');
  const content = text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/).map((value, index) => ({
    value: value.trim(), line: index + 1,
  })).filter(({value}) => value && value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/\s+/g, ' ') !== header);
  requireValue(content.length === expectedCount * sourceFields.length,
    `El archivo contiene ${content.length} campos útiles. Se esperaban ${expectedCount * sourceFields.length}.`);

  const plates = new Set<string>();
  const records: AssetRecord[] = [];
  let total = new Prisma.Decimal(0);
  for (let offset = 0; offset < content.length; offset += sourceFields.length) {
    const line = content[offset].line;
    const data = Object.fromEntries(sourceFields.map((field, position) => {
      const {value} = content[offset + position];
      return [field, missing.test(value) ? null : value];
    })) as AssetRecord['data'];
    const placa = data.placa;
    requireValue(placa && !plates.has(placa), `Placa ausente o repetida en el bloque que empieza en la línea ${line}.`);
    plates.add(placa);
    if (data.fecha_adquisicion !== null) {
      const date = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(data.fecha_adquisicion);
      requireValue(date, `Fecha inválida en el bloque que empieza en la línea ${line}.`);
      data.fecha_adquisicion = `${date[3]}-${date[2]}-${date[1]}`;
      const parsed = new Date(data.fecha_adquisicion);
      requireValue(date[3] !== '0000' && Number.isFinite(+parsed) &&
        parsed.toISOString().slice(0, 10) === data.fecha_adquisicion,
      `Fecha inválida en el bloque que empieza en la línea ${line}.`);
    }
    if (data.valor_ingreso !== null) {
      const amount = decimal(data.valor_ingreso);
      requireValue(amount !== null, `Valor de ingreso inválido en el bloque que empieza en la línea ${line}.`);
      data.valor_ingreso = new Prisma.Decimal(amount).toFixed(2);
      total = total.plus(data.valor_ingreso);
    }
    records.push({line, data});
  }
  requireValue(total.eq(expectedTotal), `Total calculado COP ${total.toFixed(2)}. Total esperado COP ${expectedTotal}.`);
  return {records, total: total.toFixed(2)};
}

export async function importInstitutionalList(db: Database, records: AssetRecord[], apply: boolean) {
  return db.write(async tx => {
    requireValue((await tx.instalacion.findUnique({where: {id: 1}}))?.entorno === 'institutional',
      'La base seleccionada no está identificada como institucional.');
    const before = await tx.equipo.count();
    const existing = new Map((await tx.equipo.findMany({
      where: {placa: {in: records.map(({data}) => data.placa!)}}, include: includeArea,
    })).map(asset => [asset.placa, serialize(asset)]));
    const pending = [];
    const omitted = [];
    for (const {line, data} of records) {
      const current = existing.get(data.placa);
      if (current) {
        const camposDistintos = sourceFields.filter(field => current[field] !== data[field]);
        omitted.push({linea: line, placa: data.placa, camposDistintos});
        continue;
      }
      const input = Object.fromEntries(Object.entries(data).filter(([, value]) => value !== null));
      const validated = await validateAsset(tx, input);
      pending.push({source: data, validated});
    }
    const proposed = pending.reduce((total, row) => total.plus(row.validated.valor_ingreso?.toString() ?? '0'), new Prisma.Decimal(0));
    const createdIds = [];
    if (apply) {
      for (const {source, validated} of pending) {
        const saved = serialize(await saveAsset(tx, validated));
        requireValue(sourceFields.every(field => saved[field] === source[field]) &&
          saved.piso === null && saved.dependencia === null,
        'La verificación de persistencia del equipo falló.');
        createdIds.push(saved.id);
      }
      requireValue(!await tx.lectura.count({where: {equipo_id: {in: createdIds}}}),
        'Se encontraron lecturas para equipos recién importados.');
    }
    const after = await tx.equipo.count();
    requireValue(after === before + createdIds.length, 'El conteo posterior a la importación no coincide.');
    return {anteriores: before, porInsertar: pending.length, insertados: createdIds.length, omitidos: omitted.length,
      conflictos: omitted.filter(row => row.camposDistintos.length > 0), finales: after,
      valorPorInsertar: proposed.toFixed(2), valorImportado: apply ? proposed.toFixed(2) : '0.00'};
  });
}

async function run() {
  const [path, count, total, action, ...extra] = process.argv.slice(2);
  requireValue(path && count && total && (!action || action === '--apply') && !extra.length,
    'Uso: npm run import:institutional -- <archivo> <cantidad> <total-decimal> [--apply]');
  const {records, total: validated} = parseInstitutionalList(await readFile(path, 'utf8'), Number(count), total);
  console.log(`Archivo validado: ${records.length} placas únicas. Total COP ${validated}.`);
  const db = new Database();
  try {
    requireValue(db.settings.mode === 'institutional', 'La carga solo se permite en el entorno institucional.');
    console.log(JSON.stringify(await importInstitutionalList(db, records, action === '--apply'), null, 2));
  } finally {
    await db.$disconnect();
  }
}

if (require.main === module) {
  void run().catch((error: unknown) => {
    const response = error instanceof HttpException ? error.getResponse() : undefined;
    const message = response && typeof response === 'object'
      ? Object.entries(response).map(([field, value]) => `${field}: ${String(value)}`).join(' · ')
      : response ?? (error instanceof Error ? error.message : 'No se pudo completar la importación.');
    console.error(message);
    process.exitCode = 1;
  });
}
