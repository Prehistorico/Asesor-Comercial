const { Order, OrderDetail, ClientProfile } = require('../models');

async function analyzeClient(customer_id) {
  const orders = await Order.find({ customer_id })
    .sort({ fecha_pedido: 1 })
    .lean();

  if (!orders.length) return null;

  const orderIds = orders.map(o => o.id_pedido);
  const details  = await OrderDetail.find({ id_pedido: { $in: orderIds } }).lean();

  const cycle                                          = computeBuyingCycle(orders);
  const { topSkus, topCategories }                     = computeTopProducts(details, orders);
  const { preferredHour, preferredDay, seasonalPeaks } = computeTemporalPatterns(orders);

  const totalSpend = orders.reduce((s, o) => s + getTotal(o), 0);
  const avgTicket  = orders.length > 0 ? totalSpend / orders.length : 0;
  const avgItems   = orders.length > 0 ? details.length / orders.length : 0;
  const monthlyGrowth = computeMonthlyGrowth(orders);
  const segment    = avgTicket > 2000 ? 'A' : avgTicket > 800 ? 'B' : 'C';

  const profile = await ClientProfile.findOneAndUpdate(
    { customer_id },
    {
      $set: {
        customer_id,
        avg_days_between_orders: cycle.avgDays,
        last_order_date:         cycle.lastOrderDate,
        predicted_next_order:    cycle.nextPrediction,
        cycle_confidence:        cycle.confidence,
        top_skus:                topSkus,
        top_categories:          topCategories,
        preferred_order_hour:    preferredHour,
        preferred_order_day:     preferredDay,
        seasonal_peaks:          seasonalPeaks,
        avg_ticket:              Math.round(avgTicket * 100) / 100,
        avg_items_per_order:     Math.round(avgItems * 10) / 10,
        total_orders:            orders.length,
        total_spend:             Math.round(totalSpend * 100) / 100,
        business_segment:        segment,
        monthly_growth:          monthlyGrowth,
        last_analyzed:           new Date(),
      },
    },
    { upsert: true, new: true }
  );

  return profile;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

// El CSV tiene Total (mayúscula), el modelo tiene total (minúscula).
// Aceptamos ambos para compatibilidad con docs importados de ambas formas.
function getTotal(order) {
  return parseFloat(order.total || order.Total || 0);
}

function getDate(order) {
  const raw = order.fecha_pedido;
  if (!raw) return null;
  const d = new Date(raw);
  return isNaN(d) ? null : d;
}

function computeBuyingCycle(orders) {
  const validOrders = orders.filter(o => getDate(o) !== null);
  if (validOrders.length < 2) {
    return {
      avgDays: null,
      lastOrderDate: getDate(validOrders[0]) || null,
      nextPrediction: null,
      confidence: 0,
    };
  }

  const gaps = [];
  for (let i = 1; i < validOrders.length; i++) {
    const diff =
      (getDate(validOrders[i]) - getDate(validOrders[i - 1])) / (1000 * 60 * 60 * 24);
    if (diff >= 0) gaps.push(diff);
  }

  if (!gaps.length) {
    return { avgDays: null, lastOrderDate: getDate(validOrders[validOrders.length - 1]), nextPrediction: null, confidence: 0 };
  }

  const avgDays  = gaps.reduce((s, d) => s + d, 0) / gaps.length;
  const variance = gaps.reduce((s, d) => s + Math.pow(d - avgDays, 2), 0) / gaps.length;
  const stdDev   = Math.sqrt(variance);
  const confidence = Math.max(0, Math.min(1, 1 - stdDev / (avgDays + 1)));

  const lastDate       = getDate(validOrders[validOrders.length - 1]);
  const nextPrediction = new Date(lastDate);
  nextPrediction.setDate(nextPrediction.getDate() + Math.round(avgDays));

  return {
    avgDays:       Math.round(avgDays),
    lastOrderDate: lastDate,
    nextPrediction,
    confidence:    Math.round(confidence * 100) / 100,
  };
}

function computeTopProducts(details, orders) {
  const orderMap = {};
  for (const o of orders) orderMap[o.id_pedido] = o;

  const skuMap = {};
  for (const d of details) {
    // Acepta sku_solicitado (normalizado) o el campo raw
    const sku  = d.sku_solicitado || d.sku;
    const nombre = (d.nombre_sku || d.nombre_sku_solicitado || '').trim();
    if (!sku) continue;

    if (!skuMap[sku]) skuMap[sku] = { sku, nombre, order_count: 0, total_qty: 0, last_ordered: null };

    const entry = skuMap[sku];
    entry.order_count++;
    // Acepta Quantity (CSV) o quantity (normalizado)
    entry.total_qty += parseInt(d.quantity || d.Quantity) || 0;

    const orderDate = getDate(orderMap[d.id_pedido]);
    if (orderDate && (!entry.last_ordered || orderDate > entry.last_ordered)) {
      entry.last_ordered = orderDate;
    }
  }

  const topSkus = Object.values(skuMap)
    .sort((a, b) => b.order_count - a.order_count)
    .slice(0, 10)
    .map(e => ({
      sku:          e.sku,
      nombre:       e.nombre || e.sku,
      order_count:  e.order_count,
      avg_quantity: e.order_count > 0 ? Math.round((e.total_qty / e.order_count) * 10) / 10 : 0,
      last_ordered: e.last_ordered,
    }));

  const catMap = {};
  for (const o of orders) {
    const cat = o.business_unit || 'Sin categoría';
    if (!catMap[cat]) catMap[cat] = { category: cat, spend: 0, count: 0 };
    catMap[cat].spend += getTotal(o);
    catMap[cat].count++;
  }

  const topCategories = Object.values(catMap)
    .sort((a, b) => b.spend - a.spend)
    .slice(0, 5)
    .map(c => ({ ...c, spend: Math.round(c.spend * 100) / 100 }));

  return { topSkus, topCategories };
}

function computeTemporalPatterns(orders) {
  const hourCounts  = new Array(24).fill(0);
  const dayCounts   = new Array(7).fill(0);
  const monthCounts = new Array(12).fill(0);

  for (const o of orders) {
    const d = getDate(o);
    if (!d) continue;
    hourCounts[d.getHours()]++;
    dayCounts[d.getDay()]++;
    monthCounts[d.getMonth()]++;
  }

  const preferredHour = hourCounts.indexOf(Math.max(...hourCounts));
  const preferredDay  = dayCounts.indexOf(Math.max(...dayCounts));
  const avgMonth      = monthCounts.reduce((s, c) => s + c, 0) / 12;
  const seasonalPeaks = monthCounts
    .map((c, i) => ({ month: i + 1, count: c }))
    .filter(m => m.count > avgMonth)
    .map(m => m.month);

  return { preferredHour, preferredDay, seasonalPeaks };
}

function computeMonthlyGrowth(orders) {
  const byMonth = {};
  for (const o of orders) {
    const d = getDate(o);
    if (!d) continue;
    const key = d.toISOString().slice(0, 7);
    byMonth[key] = (byMonth[key] || 0) + getTotal(o);
  }

  const months = Object.keys(byMonth).sort();
  return months.map((month, i) => {
    const revenue = byMonth[month];
    const prev    = i > 0 ? byMonth[months[i - 1]] : revenue;
    const growth  = prev && prev !== revenue ? ((revenue - prev) / prev) * 100 : 0;
    return { month, revenue: Math.round(revenue * 100) / 100, growth_pct: Math.round(growth * 10) / 10 };
  });
}

module.exports = { analyzeClient };
