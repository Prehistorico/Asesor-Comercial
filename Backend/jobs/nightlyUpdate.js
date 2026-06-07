const cron = require('node-cron');
const { ClientProfile } = require('../models');
const { analyzeClient }         = require('../services/analysisService');
const { snapshotGoalProgress }  = require('../services/goalsService');

function startNightlyJob() {
  cron.schedule('0 2 * * *', async () => {
    console.log('[CRON] Iniciando actualización nocturna...');
    try {
      const cutoff = new Date();
      cutoff.setDate(cutoff.getDate() - 90);

      const profiles = await ClientProfile.find({ last_analyzed: { $gt: cutoff } })
        .select('customer_id').lean();

      console.log(`[CRON] Procesando ${profiles.length} perfiles...`);
      let updated = 0, errors = 0;

      for (const p of profiles) {
        try {
          await analyzeClient(p.customer_id);
          await snapshotGoalProgress(p.customer_id);
          updated++;
        } catch (err) {
          console.error(`[CRON] Error en ${p.customer_id}:`, err.message);
          errors++;
        }
      }
      console.log(`[CRON] Completado — Actualizados: ${updated}, Errores: ${errors}`);
    } catch (err) {
      console.error('[CRON] Error general:', err.message);
    }
  });

  console.log('[CRON] Job nocturno registrado (2:00 AM diario)');
}

function startHourlyAlertJob() {
  cron.schedule('0 * * * *', async () => {
    try {
      const now     = new Date();
      const overdue = await ClientProfile.find({
        predicted_next_order:    { $lte: now },
        avg_days_between_orders: { $exists: true },
      }).select('customer_id predicted_next_order avg_days_between_orders').lean();

      if (overdue.length) {
        console.log(`[CRON-ALERT] ${overdue.length} clientes con ciclo vencido:`);
        for (const c of overdue) {
          const daysLate = Math.round((now - new Date(c.predicted_next_order)) / (1000 * 60 * 60 * 24));
          console.log(`  → ${c.customer_id}: ${daysLate} días de retraso`);
        }
      }
    } catch (err) {
      console.error('[CRON-ALERT] Error:', err.message);
    }
  });

  console.log('[CRON] Job de alertas registrado (cada hora)');
}

module.exports = { startNightlyJob, startHourlyAlertJob };
