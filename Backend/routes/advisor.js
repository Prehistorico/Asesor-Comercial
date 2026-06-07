const express = require('express');
const router  = express.Router();

const { analyzeClient }                        = require('../services/analysisService');
const { generateRecommendations }              = require('../services/recommendationService');
const { processFeedback, getLearningInsights } = require('../services/learningService');
const { getBenchmark }                         = require('../services/benchmarkService');
const { createGoal, getGoalProgress, updateGoalStatus } = require('../services/goalsService');
const { ClientProfile, Recommendation, Order } = require('../models/index');

router.post('/analyze', async (req, res) => {
  const { customer_id } = req.body;

  console.log(`\n🔍 Analizando cliente: ${customer_id}...`);
  if (!customer_id) return res.status(400).json({ error: 'customer_id requerido' });

  const profile = await analyzeClient(customer_id);
  if (!profile) return res.status(404).json({ error: 'No se encontraron pedidos para este cliente' });

  res.json({
    ok: true,
    message: 'Perfil analizado y actualizado',
    summary: {
      avg_cycle_days:       profile.avg_days_between_orders,
      predicted_next_order: profile.predicted_next_order,
      cycle_confidence:     profile.cycle_confidence,
      avg_ticket:           profile.avg_ticket,
      total_orders:         profile.total_orders,
      total_spend:          profile.total_spend,
      top_sku:              profile.top_skus?.[0]?.nombre,
      segment:              profile.business_segment,
    },
  });
});

router.get('/profile/:customer_id', async (req, res) => {
  const profile = await ClientProfile.findOne({ customer_id: req.params.customer_id }).lean();
  if (!profile) return res.status(404).json({ error: 'Perfil no encontrado. Ejecuta POST /advisor/analyze primero.' });
  res.json(profile);
});

router.post('/recommendations', async (req, res) => {
  const { customer_id } = req.body;
  if (!customer_id) return res.status(400).json({ error: 'customer_id requerido' });

  const recommendations = await generateRecommendations(customer_id);

  const ids = recommendations.map(r => r._id);
  await Recommendation.updateMany({ _id: { $in: ids } }, { $set: { status: 'shown', shown_at: new Date() } });

  res.json({ ok: true, count: recommendations.length, recommendations });
});

router.get('/recommendations/:customer_id', async (req, res) => {
  const recs = await Recommendation.find({
    customer_id: req.params.customer_id,
    status: { $in: ['pending', 'shown'] },
  }).sort({ priority: -1, createdAt: -1 }).lean();

  res.json({ count: recs.length, recommendations: recs });
});

router.post('/feedback', async (req, res) => {
  const { recommendation_id, event_type, revenue_delta } = req.body;
  if (!recommendation_id || !event_type) {
    return res.status(400).json({ error: 'recommendation_id y event_type requeridos' });
  }
  const result = await processFeedback({ recommendation_id, event_type, revenue_delta });
  res.json(result);
});

router.get('/insights/:customer_id', async (req, res) => {
  const insights = await getLearningInsights(req.params.customer_id);
  res.json(insights);
});

router.get('/compare/:customer_id', async (req, res) => {
  const benchmark = await getBenchmark(req.params.customer_id);
  res.json(benchmark);
});

router.get('/history/:customer_id', async (req, res) => {
  const { limit = 20, skip = 0 } = req.query;
  const [orders, total] = await Promise.all([
    Order.find({ customer_id: req.params.customer_id })
      .sort({ fecha_pedido: -1 })
      .limit(Number(limit))
      .skip(Number(skip))
      .lean(),
    Order.countDocuments({ customer_id: req.params.customer_id }),
  ]);
  res.json({ total, count: orders.length, orders });
});

router.post('/goals', async (req, res) => {
  const { customer_id, type, description, target_value, target_unit, target_period, deadline } = req.body;
  if (!customer_id || !type || !target_value) {
    return res.status(400).json({ error: 'customer_id, type y target_value son requeridos' });
  }
  const goal = await createGoal(customer_id, { type, description, target_value, target_unit, target_period, deadline });
  res.status(201).json({ ok: true, goal });
});

router.get('/goals/:customer_id', async (req, res) => {
  const result = await getGoalProgress(req.params.customer_id);
  res.json(result);
});

router.patch('/goals/:goal_id/status', async (req, res) => {
  const { status } = req.body;
  if (!['active', 'paused', 'cancelled'].includes(status)) {
    return res.status(400).json({ error: 'status debe ser: active, paused o cancelled' });
  }
  const goal = await updateGoalStatus(req.params.goal_id, status);
  if (!goal) return res.status(404).json({ error: 'Meta no encontrada' });
  res.json({ ok: true, goal });
});

module.exports = router;
