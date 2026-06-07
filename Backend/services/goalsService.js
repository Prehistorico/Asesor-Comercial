const { ClientGoal, ClientProfile, Order } = require('../models');

async function createGoal(customer_id, { type, description, target_value, target_unit, target_period, deadline }) {
  const profile = await ClientProfile.findOne({ customer_id }).lean();

  let baseline_value = null;
  if (profile) {
    if (type === 'increase_avg_order')  baseline_value = profile.avg_ticket || 0;
    if (type === 'increase_frequency')  baseline_value = profile.avg_days_between_orders || null;
    if (type === 'increase_sales') {
      // Baseline = promedio mensual de los últimos 3 meses
      const growth = profile.monthly_growth || [];
      const last3  = growth.slice(-3).map(m => m.revenue || 0);
      baseline_value = last3.length ? Math.round(last3.reduce((s, v) => s + v, 0) / last3.length) : 0;
    }
  }

  const goal = await ClientGoal.create({
    customer_id,
    type,
    description,
    target_value:  Number(target_value),
    target_unit:   target_unit || 'MXN',
    target_period: target_period || 'monthly',
    baseline_value,
    baseline_date: new Date(),
    deadline:      deadline ? new Date(deadline) : null,
    status:        'active',
  });

  return goal;
}

async function getGoalProgress(customer_id) {
  const goals   = await ClientGoal.find({ customer_id }).sort({ createdAt: -1 }).lean();
  const profile = await ClientProfile.findOne({ customer_id }).lean();

  if (!goals.length) return { goals: [], message: 'No hay metas definidas.' };

  const results = await Promise.all(goals.map(async goal => {
    const current = await getCurrentValue(customer_id, goal, profile);
    const pct     = computeProgress(goal.baseline_value, goal.target_value, current);
    const daysLeft = goal.deadline
      ? Math.round((new Date(goal.deadline) - new Date()) / (1000 * 60 * 60 * 24))
      : null;

    const achieved = current !== null && current >= goal.target_value;

    return {
      _id:            goal._id,
      type:           goal.type,
      description:    goal.description,
      status:         achieved ? 'achieved' : goal.status,
      target_value:   goal.target_value,
      target_unit:    goal.target_unit,
      target_period:  goal.target_period,
      baseline_value: goal.baseline_value,
      current_value:  current,
      progress_pct:   pct,
      days_left:      daysLeft,
      achieved,
      narrative:      buildProgressNarrative(goal, current, pct, daysLeft),
      snapshots:      (goal.progress_snapshots || []).slice(-6), // últimos 6
    };
  }));

  return { goals: results };
}

async function getCurrentValue(customer_id, goal, profile) {
  if (!profile) return null;

  if (goal.type === 'increase_avg_order') return profile.avg_ticket || null;
  if (goal.type === 'increase_frequency') return profile.avg_days_between_orders || null;

  if (goal.type === 'increase_sales') {
    const now   = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    const orders = await Order.find({
      customer_id,
      fecha_pedido: { $gte: start },
    }).select('total').lean();
    return Math.round(orders.reduce((s, o) => s + (Number(o.total) || 0), 0) * 100) / 100;
  }

  return null;
}

function computeProgress(baseline, target, current) {
  if (current === null || baseline === null || target === null) return null;
  if (target === baseline) return 100;
  const pct = ((current - baseline) / (target - baseline)) * 100;
  return Math.round(Math.min(100, Math.max(0, pct)));
}

function buildProgressNarrative(goal, current, pct, daysLeft) {
  if (current === null) return 'Sin datos suficientes para calcular progreso.';
  if (pct >= 100) return `✅ ¡Meta alcanzada! Tu valor actual (${current}) superó el objetivo (${goal.target_value}).`;

  const remaining = goal.target_value - current;
  const timeStr   = daysLeft !== null ? ` Quedan ${daysLeft} días.` : '';

  if (goal.type === 'increase_avg_order') {
    return `Ticket actual: $${current?.toFixed(2)}. Falta $${remaining?.toFixed(2)} para alcanzar tu meta de $${goal.target_value}.${timeStr}`;
  }
  if (goal.type === 'increase_frequency') {
    return `Ciclo actual: cada ${current} días. Meta: cada ${goal.target_value} días. ${pct}% de avance.${timeStr}`;
  }
  if (goal.type === 'increase_sales') {
    return `Ventas este mes: $${current?.toFixed(2)}. Falta $${remaining?.toFixed(2)} para tu meta de $${goal.target_value}.${timeStr}`;
  }
  return `Progreso: ${pct}% — Actual: ${current}, Meta: ${goal.target_value}.${timeStr}`;
}

async function snapshotGoalProgress(customer_id) {
  const goals   = await ClientGoal.find({ customer_id, status: 'active' });
  const profile = await ClientProfile.findOne({ customer_id }).lean();

  for (const goal of goals) {
    const current = await getCurrentValue(customer_id, goal, profile);
    const pct     = computeProgress(goal.baseline_value, goal.target_value, current);
    if (current === null) continue;

    goal.progress_snapshots.push({ date: new Date(), current_value: current, pct_progress: pct });

    if (current >= goal.target_value) {
      goal.status      = 'achieved';
      goal.achieved_at = new Date();
    }
    await goal.save();
  }
}

async function updateGoalStatus(goal_id, status) {
  return ClientGoal.findByIdAndUpdate(goal_id, { status }, { new: true });
}

module.exports = { createGoal, getGoalProgress, snapshotGoalProgress, updateGoalStatus };
