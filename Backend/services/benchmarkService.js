const { ClientProfile, Order } = require('../models');

async function getBenchmark(customer_id) {
  const profile = await ClientProfile.findOne({ customer_id }).lean();
  if (!profile) throw new Error('Perfil no encontrado');

  const segment = profile.business_segment || 'B';
  const peers = await ClientProfile.find({
    customer_id:      { $ne: customer_id },
    business_segment: segment,
  }).lean();

  if (!peers.length) {
    return {
      segment,
      message: 'Aún no hay suficientes negocios similares para comparar.',
      peers_count: 0,
    };
  }

  const peerAvgTickets = peers.map(p => p.avg_ticket || 0);
  const peerMedianTicket = median(peerAvgTickets);
  const ticketDiff = profile.avg_ticket
    ? Math.round(((profile.avg_ticket - peerMedianTicket) / peerMedianTicket) * 100)
    : null;

  const peerCycles = peers.map(p => p.avg_days_between_orders).filter(Boolean);
  const peerMedianCycle = peerCycles.length ? median(peerCycles) : null;
  const cycleDiff = profile.avg_days_between_orders && peerMedianCycle
    ? Math.round(((peerMedianCycle - profile.avg_days_between_orders) / peerMedianCycle) * 100)
    : null;

  const peerAvgSkus = peers.map(p => p.top_skus?.length || 0);
  const peerMedianSkus = median(peerAvgSkus);
  const mySkuCount = profile.top_skus?.length || 0;

  const insights = [];

  if (ticketDiff !== null) {
    if (ticketDiff < -15) {
      insights.push(`Tu ticket promedio es ${Math.abs(ticketDiff)}% menor que negocios similares. Considera aumentar el volumen por pedido para aprovechar mejor el envío.`);
    } else if (ticketDiff > 15) {
      insights.push(`Tu ticket promedio es ${ticketDiff}% mayor que negocios similares. ¡Estás comprando más eficientemente!`);
    }
  }

  if (cycleDiff !== null && cycleDiff > 20) {
    insights.push(`Negocios similares piden cada ${peerMedianCycle} días en promedio, tú cada ${profile.avg_days_between_orders}. Podrías pedir con más frecuencia para evitar desabasto.`);
  }

  if (mySkuCount < peerMedianSkus - 2) {
    insights.push(`Negocios similares manejan en promedio ${Math.round(peerMedianSkus)} SKUs diferentes. Tú tienes ${mySkuCount}. Diversificar puede aumentar tus ventas.`);
  }

  return {
    segment,
    peers_count:        peers.length,
    my_avg_ticket:      profile.avg_ticket,
    peer_median_ticket: Math.round(peerMedianTicket * 100) / 100,
    ticket_vs_peers_pct: ticketDiff,
    my_cycle_days:      profile.avg_days_between_orders,
    peer_median_cycle:  peerMedianCycle,
    cycle_vs_peers_pct: cycleDiff,
    my_sku_count:       mySkuCount,
    peer_median_skus:   Math.round(peerMedianSkus),
    insights,
  };
}

function median(arr) {
  if (!arr.length) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const mid    = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

module.exports = { getBenchmark };
