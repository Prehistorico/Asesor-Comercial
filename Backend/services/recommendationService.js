const { ClientProfile, ClientGoal, Recommendation } = require('../models');

async function generateRecommendations(customer_id) {
  const profile = await ClientProfile.findOne({ customer_id });
  if (!profile) throw new Error('Perfil no encontrado. Ejecuta POST /advisor/analyze primero.');

  const activeGoals = await ClientGoal.find({ customer_id, status: 'active' }).lean();
  const recs = [];

  const reorderRec = buildReorderRecommendation(profile);
  if (reorderRec) recs.push(reorderRec);

  const recurringRecs = buildRecurringProductRecs(profile);
  recs.push(...recurringRecs);

  const newProductRec = buildNewProductRecommendation(profile);
  if (newProductRec) recs.push(newProductRec);

  const diversityRec = buildDiversityRecommendation(profile);
  if (diversityRec) recs.push(diversityRec);

  const timingRec = buildTimingAlert(profile);
  if (timingRec) recs.push(timingRec);

  for (const goal of activeGoals) {
    const goalRec = buildGoalRecommendation(profile, goal);
    if (goalRec) recs.push({ ...goalRec, goal_id: goal._id });
  }

  const weights   = profile.recommendation_scores || {};
  const weightMap = {
    reorder:     weights.reorder_weight     || 1,
    new_product: weights.new_product_weight || 1,
    diversity:   weights.diversity_weight   || 1,
    timing:      weights.reorder_weight     || 1,
    promo:       weights.promo_weight       || 1,
    goal:        weights.reorder_weight     || 1,
  };

  const scored = recs
    .map(r => ({ ...r, priority: Math.round(Math.min(10, r.priority * (weightMap[r.type] || 1))) }))
    .sort((a, b) => b.priority - a.priority || b.confidence - a.confidence)
    .slice(0, 5);

  const saved = await Promise.all(
    scored.map(r =>
      Recommendation.create({
        customer_id,
        type:            r.type,
        title:           r.title,
        message:         r.message,
        data:            r.data,
        goal_id:         r.goal_id || undefined,
        priority:        r.priority,
        confidence:      r.confidence,
        generated_score: Math.round(r.priority * r.confidence * 100) / 100,
        status:          'pending',
      })
    )
  );

  return saved;
}

function buildReorderRecommendation(profile) {
  if (!profile.predicted_next_order || !profile.avg_days_between_orders) return null;

  const today    = new Date();
  const nextDate = new Date(profile.predicted_next_order);
  const daysLeft = Math.round((nextDate - today) / (1000 * 60 * 60 * 24));

  if (daysLeft > 5) return null;

  return {
    type:  'reorder',
    title: daysLeft <= 0 ? '¡Tu pedido está atrasado!' : `Pedido estimado en ${daysLeft} día${daysLeft !== 1 ? 's' : ''}`,
    message: daysLeft <= 0
      ? `Basado en tu ciclo de ${profile.avg_days_between_orders} días, ya deberías haber pedido. ¿Quieres hacerlo ahora?`
      : `Tu ciclo habitual es cada ${profile.avg_days_between_orders} días. Próximo pedido: ${nextDate.toLocaleDateString('es-MX')}.`,
    data: {
      days_left:      daysLeft,
      avg_cycle:      profile.avg_days_between_orders,
      predicted_date: profile.predicted_next_order,
      suggested_skus: (profile.top_skus || []).slice(0, 3),
      suggested_total: profile.avg_ticket,
    },
    priority:   daysLeft <= 0 ? 9 : daysLeft <= 2 ? 7 : 5,
    confidence: profile.cycle_confidence || 0.5,
  };
}

function buildRecurringProductRecs(profile) {
  if (!profile.top_skus?.length || !profile.avg_days_between_orders) return [];

  const now  = new Date();
  const recs = [];

  for (const sku of profile.top_skus.slice(0, 5)) {
    if (!sku.last_ordered) continue;
    const daysSince = (now - new Date(sku.last_ordered)) / (1000 * 60 * 60 * 24);
    if (daysSince >= profile.avg_days_between_orders * 0.8) {
      recs.push({
        type:    'reorder',
        title:   `Reponer: ${sku.nombre}`,
        message: `Compras ${sku.nombre} cada ~${profile.avg_days_between_orders} días. Han pasado ${Math.round(daysSince)} días.`,
        data:    { sku: sku.sku, nombre: sku.nombre, avg_quantity: sku.avg_quantity, days_since: Math.round(daysSince), suggested_qty: sku.avg_quantity },
        priority:   6,
        confidence: 0.75,
      });
    }
  }
  return recs;
}

function buildNewProductRecommendation(profile) {
  if (!profile.top_categories?.length) return null;
  const topCat = profile.top_categories[0];
  return {
    type:    'new_product',
    title:   `Novedades en ${topCat.category}`,
    message: `Como comprador frecuente de ${topCat.category}, hay productos nuevos en tu categoría favorita que podrían interesarte.`,
    data:    { category: topCat.category, avg_spend: topCat.spend },
    priority:   4,
    confidence: 0.6,
  };
}

function buildDiversityRecommendation(profile) {
  const cats = (profile.top_categories || []).map(c => c.category);
  if (cats.length >= 3) return null;
  return {
    type:    'diversity',
    title:   'Amplía tu catálogo',
    message: `La mayoría de tus pedidos son de ${cats.join(' y ')}. Negocios similares manejan más categorías y tienen mayor margen.`,
    data:    { current_categories: cats },
    priority:   3,
    confidence: 0.5,
  };
}

function buildTimingAlert(profile) {
  if (profile.preferred_order_hour == null || profile.preferred_order_day == null) return null;

  const days = ['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
  const now  = new Date();
  const isPreferredTime =
    Math.abs(now.getHours() - profile.preferred_order_hour) <= 1 &&
    now.getDay() === profile.preferred_order_day;

  if (!isPreferredTime) return null;

  return {
    type:    'timing',
    title:   'Tu momento ideal para pedir',
    message: `Habitualmente pides los ${days[profile.preferred_order_day]} alrededor de las ${profile.preferred_order_hour}:00 hrs. ¡Es ahora!`,
    data:    { preferred_hour: profile.preferred_order_hour, preferred_day: profile.preferred_order_day },
    priority:   5,
    confidence: 0.8,
  };
}

function buildGoalRecommendation(profile, goal) {
  const progressPct = goal.baseline_value && goal.target_value
    ? Math.round(((profile.avg_ticket - goal.baseline_value) / (goal.target_value - goal.baseline_value)) * 100)
    : null;

  if (goal.type === 'increase_avg_order') {
    const gap = goal.target_value - (profile.avg_ticket || 0);
    if (gap <= 0) return null;
    return {
      type:    'goal',
      title:   `Meta: aumenta tu ticket promedio`,
      message: `Tu ticket actual es $${profile.avg_ticket?.toFixed(2)}. Tu meta es $${goal.target_value}. Agregar ${Math.ceil(gap / (profile.avg_items_per_order || 1))} producto(s) más por pedido puede lograrlo.`,
      data:    { goal_id: goal._id, gap, current: profile.avg_ticket, target: goal.target_value, progress_pct: progressPct },
      priority:   7,
      confidence: 0.7,
    };
  }

  if (goal.type === 'increase_frequency') {
    const currentCycle = profile.avg_days_between_orders || 999;
    if (currentCycle <= goal.target_value) return null;
    return {
      type:    'goal',
      title:   `Meta: pide con más frecuencia`,
      message: `Actualmente pides cada ${currentCycle} días. Tu meta es cada ${goal.target_value} días. Adelantar tu próximo pedido 2–3 días te acerca a esa frecuencia.`,
      data:    { goal_id: goal._id, current_cycle: currentCycle, target_cycle: goal.target_value, progress_pct: progressPct },
      priority:   6,
      confidence: 0.65,
    };
  }

  if (goal.type === 'increase_sales') {
    return {
      type:    'goal',
      title:   `Meta: aumenta tus ventas`,
      message: `Tu meta es alcanzar $${goal.target_value} ${goal.target_unit} ${goal.target_period === 'monthly' ? 'al mes' : 'en el período'}. ${progressPct !== null ? `Llevas un ${Math.max(0, progressPct)}% de avance.` : 'Empieza con los productos más vendidos.'}`,
      data:    { goal_id: goal._id, target: goal.target_value, progress_pct: progressPct, suggested_skus: (profile.top_skus || []).slice(0, 3) },
      priority:   8,
      confidence: 0.6,
    };
  }

  return null;
}

module.exports = { generateRecommendations };
