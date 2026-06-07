const { Recommendation, RecoEvent, ClientProfile } = require('../models');

async function processFeedback({ recommendation_id, event_type, revenue_delta = 0 }) {
  const rec = await Recommendation.findById(recommendation_id);
  if (!rec) throw new Error('Recomendación no encontrada');

  rec.status       = event_type;
  rec.responded_at = new Date();
  if (revenue_delta) rec.post_action_revenue = Number(revenue_delta);
  await rec.save();

  const now = new Date();
  await RecoEvent.create({
    recommendation_id,
    customer_id: rec.customer_id,
    rec_type:    rec.type, 
    event_type,
    context: {
      hour:  now.getHours(),
      day:   now.getDay(),
      month: now.getMonth() + 1,
    },
    revenue_delta: Number(revenue_delta) || 0,
  });

  await adjustProfileWeights(rec.customer_id, rec.type, event_type);

  return { ok: true, message: `Feedback '${event_type}' registrado y perfil actualizado.` };
}

async function adjustProfileWeights(customer_id, rec_type, event_type) {
  const weightKey = getWeightKey(rec_type);
  if (!weightKey) return;

  const deltas = { purchased: 0.20, accepted: 0.10, ignored: -0.08, dismissed: -0.05 };
  const delta  = deltas[event_type];
  if (delta === undefined) return;

  const profile = await ClientProfile.findOne({ customer_id });
  if (!profile) return;

  const current = (profile.recommendation_scores || {})[weightKey] || 1;
  const next    = Math.max(0.2, Math.min(2.0, current + delta));

  await ClientProfile.updateOne(
    { customer_id },
    { $set: { [`recommendation_scores.${weightKey}`]: next } }
  );
}

function getWeightKey(rec_type) {
  const map = {
    reorder:     'reorder_weight',
    timing:      'reorder_weight',
    goal:        'reorder_weight',
    new_product: 'new_product_weight',
    diversity:   'diversity_weight',
    promo:       'promo_weight',
  };
  return map[rec_type] || null;
}

async function getLearningInsights(customer_id) {
  const events = await RecoEvent.find({ customer_id }).lean();

  const summary = {
    total:                    events.length,
    accepted:                 0,
    ignored:                  0,
    purchased:                0,
    dismissed:                0,
    shown:                    0,
    total_revenue_attributed: 0,
    acceptance_rate:          0,
    by_type:                  {},
  };

  for (const e of events) {
    if (summary[e.event_type] !== undefined) summary[e.event_type]++;
    summary.total_revenue_attributed += e.revenue_delta || 0;

    const type = e.rec_type || 'unknown';
    if (!summary.by_type[type]) {
      summary.by_type[type] = { shown: 0, accepted: 0, ignored: 0, purchased: 0, dismissed: 0, revenue: 0 };
    }
    summary.by_type[type][e.event_type] = (summary.by_type[type][e.event_type] || 0) + 1;
    summary.by_type[type].revenue += e.revenue_delta || 0;
  }

  const actionable = summary.accepted + summary.purchased;
  if (summary.total > 0) {
    summary.acceptance_rate = Math.round((actionable / summary.total) * 100);
  }

  summary.best_performing_type = Object.entries(summary.by_type)
    .map(([type, c]) => {
      const total = c.shown + c.accepted + c.ignored + c.purchased + c.dismissed;
      return { type, rate: total > 0 ? (c.accepted + c.purchased) / total : 0 };
    })
    .sort((a, b) => b.rate - a.rate)[0]?.type || null;

  summary.total_revenue_attributed = Math.round(summary.total_revenue_attributed * 100) / 100;

  const profile = await ClientProfile.findOne({ customer_id }).select('recommendation_scores').lean();
  summary.current_weights = profile?.recommendation_scores || {};

  return summary;
}

module.exports = { processFeedback, getLearningInsights };
