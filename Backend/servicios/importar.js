const path     = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const fs       = require('fs');
const csv      = require('csv-parser');
const mongoose = require('mongoose');

const MONGO_URI = process.env.MONGO_URI;
if (!MONGO_URI) { console.error('❌ MONGO_URI no definida en .env'); process.exit(1); }

// strict:false → guarda exactamente lo que viene del CSV
const Order       = mongoose.model('orders',       new mongoose.Schema({}, { strict: false }));
const OrderDetail = mongoose.model('orderdetails', new mongoose.Schema({}, { strict: false }));

// Convierte "26/02/2025 14:56" → Date válida
function parseDate(str) {
  if (!str) return null;
  // Formato DD/MM/YYYY HH:MM o DD/MM/YYYY
  const m = str.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
  if (!m) return null;
  return new Date(`${m[3]}-${m[2]}-${m[1]}T${m[4] || '00'}:${m[5] || '00'}:00`);
}

// Limpia SKU con formato Excel: ="123456" → "123456"
function cleanSku(raw) {
  if (!raw) return raw;
  return raw.replace(/^="?|"?$/g, '').trim();
}

// Normaliza una fila de orders al esquema del modelo
function normalizeOrder(row) {
  return {
    id_pedido:       row.id_pedido,
    customer_id:     row.customer_id,
    pais:            row.pais,
    id_businessunit: Number(row.id_businessunit) || null,
    business_unit:   row.business_unit,
    cedis:           Number(row.cedis) || null,
    fecha_pedido:    parseDate(row.fecha_pedido),
    fecha_entrega:   parseDate(row.fecha_entrega),
    status_final:    row.status_final,
    valor_pedido:    parseFloat(row.valor_pedido) || null,
    subtotal:        parseFloat(row.SubTotal || row.subtotal) || null,
    total:           parseFloat(row.Total   || row.total)    || 0,
  };
}

// Normaliza una fila de orderDetails
function normalizeDetail(row) {
  return {
    id_linea:       Number(row.id_linea),
    id_pedido:      row.id_pedido,
    sku_solicitado: cleanSku(row.sku_solicitado),
    nombre_sku:     (row.nombre_sku_solicitado || row.nombre_sku || '').trim(),
    quantity:       parseInt(row.Quantity || row.quantity) || 0,
    status:         row.Status || row.status,
  };
}

function importarCSV(rutaArchivo, Modelo, nombre, normalizeFn, batchSize = 500) {
  return new Promise((resolve, reject) => {
    const rows = [];
    let total = 0, dupes = 0;

    const flush = async () => {
      if (!rows.length) return;
      const batch = rows.splice(0, rows.length);
      try {
        await Modelo.insertMany(batch, { ordered: false });
        total += batch.length;
      } catch (err) {
        const inserted = batch.length - (err.writeErrors?.length || 0);
        dupes += err.writeErrors?.length || 0;
        total += inserted;
      }
      process.stdout.write(`\r  ${nombre}: ${total} insertados, ${dupes} duplicados omitidos...`);
    };

    fs.createReadStream(rutaArchivo, { encoding: 'utf8' })
      .pipe(csv({ mapHeaders: ({ header }) => header.replace(/^\uFEFF/, '').trim() }))
      .on('data', async row => {
        const normalized = normalizeFn(row);
        // Saltar filas sin campos clave
        if (!normalized.id_pedido && !normalized.id_linea) return;
        rows.push(normalized);
        if (rows.length >= batchSize) await flush();
      })
      .on('end', async () => {
        await flush();
        console.log(`\n  ✓ ${nombre}: ${total} registros importados`);
        resolve(total);
      })
      .on('error', reject);
  });
}

async function importData() {
  if (mongoose.connection.readyState !== 1) {
    await mongoose.connect(MONGO_URI);
    console.log('✓ Conectado a MongoDB para importación\n');
  }

  const ordersPath  = path.join(__dirname, '../csv/orders.csv');
  const detailsPath = path.join(__dirname, '../csv/orderDetails.csv');

  if (fs.existsSync(ordersPath)) {
    console.log('Importando orders.csv...');
    await importarCSV(ordersPath, Order, 'orders', normalizeOrder);
  } else {
    console.log('⚠ orders.csv no encontrado');
  }

  if (fs.existsSync(detailsPath)) {
    console.log('Importando orderDetails.csv...');
    await importarCSV(detailsPath, OrderDetail, 'orderDetails', normalizeDetail);
  } else {
    console.log('⚠ orderDetails.csv no encontrado');
  }

  console.log('\n✅ Importación completa');
}

if (require.main === module) {
  importData()
    .then(() => mongoose.connection.close())
    .then(() => process.exit(0))
    .catch(err => {
      console.error('\n❌ Error:', err.message);
      process.exit(1);
    });
}

module.exports = { importData };
