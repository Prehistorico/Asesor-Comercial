require('dotenv').config();
const express  = require('express');
const mongoose = require('mongoose');
const cors     = require('cors');

const advisorRoutes = require('./routes/advisor');
const { Order } = require('./models/index');
const { importData } = require('./servicios/importar');
const { startNightlyJob, startHourlyAlertJob } = require('./jobs/nightlyUpdate');

const app  = express();
const PORT = process.env.PORT || 4000;

app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use('/advisor', advisorRoutes);

app.get('/', (req, res) => {
  res.json({
    name:    'Smart Commercial Advisor API',
    version: '2.0.0',
    endpoints: {
      'POST /advisor/analyze':               'Analiza historial y actualiza perfil',
      'GET  /advisor/profile/:id':           'Perfil completo del cliente',
      'POST /advisor/recommendations':       'Genera recomendaciones inteligentes',
      'GET  /advisor/recommendations/:id':   'Lista recomendaciones activas',
      'POST /advisor/feedback':              'Registra feedback (aprendizaje continuo)',
      'GET  /advisor/insights/:id':          'Dashboard de aprendizaje',
      'GET  /advisor/compare/:id':           'Benchmark vs negocios similares',
      'GET  /advisor/history/:id':           'Historial de pedidos',
      'POST /advisor/goals':                 'Crear meta (aumentar ventas / ticket / frecuencia)',
      'GET  /advisor/goals/:id':             'Progreso de metas activas',
      'PATCH /advisor/goals/:id/status':     'Pausar o cancelar meta',
    },
  });
});

app.use((err, req, res, _next) => {
  console.error('[ERROR]', err.message);
  res.status(err.status || 500).json({ error: err.message || 'Error interno del servidor' });
});

mongoose
  .connect(process.env.MONGO_URI)
  .then(async () => {
    console.log('✓ MongoDB conectado');

    const orderCount = await Order.estimatedDocumentCount();
    if (!orderCount) {
      console.warn('⚠ No hay pedidos en MongoDB. Importando datos CSV automáticamente...');
      await importData();
      const importedCount = await Order.estimatedDocumentCount();
      console.log(`✓ Orders en MongoDB: ${importedCount}`);
    }

    startNightlyJob();
    startHourlyAlertJob();
    app.listen(PORT, () => console.log(`✓ Servidor en http://localhost:${PORT}`));
  })
  .catch(err => {
    console.error('✗ Error conectando a MongoDB:', err.message);
    process.exit(1);
  });

module.exports = app;
