require('dotenv').config({ path: '../.env' });
const fs       = require('fs');
const csv      = require('csv-parser');
const mongoose = require('mongoose');
const path     = require('path');

const MONGO_URI = process.env.MONGO_URI;
if (!MONGO_URI) {
  console.error('MONGO_URI no definida. Verifica el archivo .env');
  process.exit(1);
}

const orderSchema = new mongoose.Schema({}, { strict: false });
const orderDetailSchema = new mongoose.Schema({}, { strict: false });

const Order       = mongoose.models.orders       || mongoose.model('orders',       orderSchema);
const OrderDetail = mongoose.models.orderdetails || mongoose.model('orderdetails', orderDetailSchema);

function importarCSV(rutaArchivo, Modelo, nombre, batchSize = 500) {
  return new Promise((resolve, reject) => {
    const rows = [];
    let total  = 0;

    const flush = async () => {
      if (!rows.length) return;
      const batch = rows.splice(0, rows.length);
      try {
        await Modelo.insertMany(batch, { ordered: false });
        total += batch.length;
        process.stdout.write(`\r  ${nombre}: ${total} filas insertadas...`);
      } catch (err) {
        const inserted = batch.length - (err.writeErrors?.length || 0);
        total += inserted;
        process.stdout.write(`\r  ${nombre}: ${total} filas insertadas (${err.writeErrors?.length || 0} duplicados omitidos)...`);
      }
    };

    fs.createReadStream(rutaArchivo)
      .pipe(csv())
      .on('data', async (row) => {
        rows.push(row);
        if (rows.length >= batchSize) await flush();
      })
      .on('end', async () => {
        await flush();
        console.log(`\n  ✓ ${nombre} importado: ${total} registros`);
        resolve(total);
      })
      .on('error', reject);
  });
}

(async () => {
  try {
    await mongoose.connect(MONGO_URI);
    console.log('✓ Conectado a MongoDB');

    const ordersPath  = path.join(__dirname, '../csv/orders.csv');
    const detailsPath = path.join(__dirname, '../csv/orderDetails.csv');

    if (fs.existsSync(ordersPath)) {
      console.log('Importando orders.csv...');
      await importarCSV(ordersPath, Order, 'orders');
    } else {
      console.log('⚠ orders.csv no encontrado, omitiendo.');
    }

    if (fs.existsSync(detailsPath)) {
      console.log('Importando orderDetails.csv...');
      await importarCSV(detailsPath, OrderDetail, 'orderDetails');
    } else {
      console.log('⚠ orderDetails.csv no encontrado, omitiendo.');
    }

    console.log('\nImportación completa');
    await mongoose.connection.close();
    process.exit(0);
  } catch (err) {
    console.error('Error:', err.message);
    process.exit(1);
  }
})();
