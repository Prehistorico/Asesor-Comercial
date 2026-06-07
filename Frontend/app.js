const state = {
  customerId: null,
  profile:    null,
  recs:       [],
  pendingFeedbackId: null,
  pendingFeedbackEvent: null,
};

function $(id) { return document.getElementById(id); }

function showToast(msg, type = '') {
  const t = $('toast');
  t.textContent = msg;
  t.className = `toast ${type}`;
  t.classList.remove('hidden');
  setTimeout(() => t.classList.add('hidden'), 3000);
}

function formatDate(dateStr) {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });
}

function formatMXN(n) {
  if (n == null) return '—';
  return '$' + Number(n).toLocaleString('es-MX', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
}

const typeLabels = {
  reorder:     'Reposición',
  new_product: 'Producto nuevo',
  diversity:   'Diversificación',
  timing:      'Momento ideal',
  promo:       'Promoción',
  benchmark:   'Comparación',
  goal:        'Tu meta',
};

const goalTypeLabels = {
  increase_sales:      'Aumentar ventas',
  increase_avg_order:  'Ticket promedio',
  increase_frequency:  'Frecuencia de pedido',
  custom:              'Meta personalizada',
};

$('btn-login').addEventListener('click', async () => {
  const cid = $('input-customer').value.trim().toUpperCase();
  if (!cid) return;

  const btn = $('btn-login');
  btn.innerHTML = '<span class="spinner"></span>';
  btn.disabled = true;
  $('login-error').classList.add('hidden');

  try {
    let profile;
    try {
      profile = await api.getProfile(cid);
    } catch {
      await api.analyze(cid);
      profile = await api.getProfile(cid);
    }

    state.customerId = cid;
    state.profile    = profile;
    localStorage.setItem('tuali_customer_id', cid);

    bootApp();
  } catch (err) {
    $('login-error').textContent = err.message || 'No se pudo conectar al servidor';
    $('login-error').classList.remove('hidden');
  } finally {
    btn.innerHTML = '<span>Entrar</span><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M5 12h14M12 5l7 7-7 7"/></svg>';
    btn.disabled = false;
  }
});

$('input-customer').addEventListener('keydown', e => {
  if (e.key === 'Enter') $('btn-login').click();
});

$('btn-logout').addEventListener('click', () => {
  localStorage.removeItem('tuali_customer_id');
  state.customerId = null; state.profile = null; state.recs = [];
  $('screen-app').classList.remove('active');
  $('screen-login').classList.add('active');
});

async function bootApp() {
  $('screen-login').classList.remove('active');
  $('screen-app').classList.add('active');

  $('topbar-name').textContent = state.customerId;

  await Promise.all([
    renderHome(),
    loadRecs(),
    loadGoals(),
    loadInsights(),
  ]);
}

$('btn-analyze').addEventListener('click', async () => {
  const btn = $('btn-analyze');
  btn.innerHTML = '<span class="spinner" style="border-color:rgba(26,26,46,.2);border-top-color:var(--ink)"></span>';
  btn.disabled = true;
  try {
    await api.analyze(state.customerId);
    state.profile = await api.getProfile(state.customerId);
    await renderHome();
    showToast('Perfil actualizado ✓', 'success');
  } catch (e) {
    showToast(e.message, 'error');
  } finally {
    btn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 4v6h-6M1 20v-6h6"/><path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15"/></svg>';
    btn.disabled = false;
  }
});

async function renderHome() {
  const p = state.profile;
  if (!p) return;

  const nextDate = p.predicted_next_order;
  $('cycle-date').textContent = formatDate(nextDate);

  if (nextDate && p.avg_days_between_orders) {
    const daysLeft = Math.round((new Date(nextDate) - new Date()) / (1000 * 60 * 60 * 24));
    const clampedDays = Math.max(0, Math.min(daysLeft, p.avg_days_between_orders));
    const pct = clampedDays / p.avg_days_between_orders;
    const circumference = 176;
    $('ring-progress').style.strokeDashoffset = circumference - (circumference * pct);
    $('ring-days').textContent = daysLeft <= 0 ? '¡YA!' : `${daysLeft}d`;

    const conf = Math.round((p.cycle_confidence || 0) * 100);
    $('cycle-sub').textContent = daysLeft <= 0
      ? '¡Es hora de pedir!'
      : `Ciclo de ${p.avg_days_between_orders} días · ${conf}% confianza`;
  } else {
    $('cycle-sub').textContent = 'Pocos pedidos para predecir ciclo';
    $('ring-days').textContent = '—';
  }

  renderTopSkus(p.top_skus || []);

  renderGrowthChart(p.monthly_growth || []);

  if (state.recs.length === 0) {
    try { state.recs = (await api.getActiveRecs(state.customerId)).recommendations || []; }
    catch {}
  }
  renderTopRecCard();

  renderBenchmark();
}

function renderTopSkus(skus) {
  const el = $('top-skus');
  if (!skus.length) { el.innerHTML = '<p style="color:var(--ink-3);font-size:13px;padding:8px">Sin datos aún</p>'; return; }
  el.innerHTML = skus.slice(0, 8).map(s => `
    <div class="sku-chip">
      <div class="sku-chip-name">${s.nombre || s.sku}</div>
      <div class="sku-chip-count">${s.order_count} pedidos</div>
      <span class="sku-chip-qty">×${s.avg_quantity} u/pedido</span>
    </div>
  `).join('');
}

function renderGrowthChart(growth) {
  const el = $('growth-chart');
  if (!growth.length) { el.innerHTML = '<p style="color:var(--ink-3);font-size:13px">Sin datos de crecimiento</p>'; return; }

  const last8 = growth.slice(-8);
  const maxRev = Math.max(...last8.map(m => m.revenue || 0), 1);

  const barsHTML = last8.map((m, i) => {
    const h = Math.max(4, ((m.revenue || 0) / maxRev) * 100);
    const isCurrent = i === last8.length - 1;
    const cls = isCurrent ? 'current' : (m.growth_pct >= 0 ? 'positive' : 'negative');
    const gStr = m.growth_pct > 0 ? `+${m.growth_pct}%` : `${m.growth_pct}%`;
    return `
      <div class="chart-bar-wrap">
        <div class="chart-bar ${cls}" style="height:${h}%"></div>
        <div class="chart-label">${m.month?.slice(5)}</div>
        <div class="chart-growth ${m.growth_pct < 0 ? 'neg' : ''}">${i > 0 ? gStr : ''}</div>
      </div>
    `;
  }).join('');

  const lastM = last8[last8.length - 1];
  el.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:baseline">
      <span style="font-size:12px;color:var(--ink-3)">Ventas este mes</span>
      <span style="font-family:var(--font-display);font-size:18px;font-weight:800;color:var(--ink)">${formatMXN(lastM?.revenue)}</span>
    </div>
    <div class="chart-bars">${barsHTML}</div>
  `;
}

function renderTopRecCard() {
  const el = $('top-rec-card');
  const rec = state.recs[0];
  if (!rec) {
    el.innerHTML = `<div class="empty-state"><div class="empty-state-icon">💡</div><p>Genera consejos para tu negocio</p></div>`;
    el.className = '';
    return;
  }
  el.className = `rec-card type-${rec.type}`;
  el.innerHTML = buildRecCardInner(rec, true);
  el.querySelector('.rec-feedback-btn')?.addEventListener('click', e => {
    e.stopPropagation();
    openFeedbackModal(rec._id);
  });
}

async function renderBenchmark() {
  try {
    const bm = await api.getBenchmark(state.customerId);
    $('segment-badge').textContent = `Seg. ${bm.segment || '—'}`;

    const ticketDiff = bm.ticket_vs_peers_pct;
    const cycleDiff  = bm.cycle_vs_peers_pct;

    const ticketCls = ticketDiff > 0 ? 'up' : ticketDiff < 0 ? 'down' : 'neutral';
    const cycleCls  = cycleDiff  > 0 ? 'up' : cycleDiff  < 0 ? 'down' : 'neutral';

    $('benchmark-cards').innerHTML = `
      <div class="bench-card">
        <div class="bench-label">Ticket promedio</div>
        <div class="bench-value">${formatMXN(bm.my_avg_ticket)}</div>
        <div class="bench-compare ${ticketCls}">
          ${ticketDiff != null ? (ticketDiff >= 0 ? `↑ ${ticketDiff}% vs similares` : `↓ ${Math.abs(ticketDiff)}% vs similares`) : 'Sin comparación'}
        </div>
      </div>
      <div class="bench-card">
        <div class="bench-label">Ciclo de pedido</div>
        <div class="bench-value">${bm.my_cycle_days ?? '—'}<span style="font-size:13px;font-weight:400;color:var(--ink-3)">d</span></div>
        <div class="bench-compare ${cycleCls}">
          ${cycleDiff != null ? (cycleDiff >= 0 ? `↑ Más frecuente` : `↓ Menos frecuente`) : 'Sin comparación'}
        </div>
      </div>
      ${bm.insights?.length ? `
        <div class="bench-card" style="grid-column:1/-1;background:var(--amber-light);border:1px solid #F5C87866">
          <div class="bench-label" style="color:var(--amber)">Insight</div>
          <div style="font-size:13px;color:var(--ink-2);line-height:1.5;margin-top:4px">${bm.insights[0]}</div>
        </div>
      ` : ''}
    `;
  } catch {
    $('benchmark-cards').innerHTML = '<p style="color:var(--ink-3);font-size:13px;padding:8px;grid-column:1/-1">Sin suficientes negocios similares aún.</p>';
  }
}

$('btn-go-recs').addEventListener('click', () => switchTab('recs'));

$('btn-generate-recs').addEventListener('click', async () => {
  const btn = $('btn-generate-recs');
  btn.disabled = true; btn.textContent = 'Generando...';
  try {
    const result = await api.generateRecs(state.customerId);
    state.recs = result.recommendations || [];
    renderRecsList();
    renderTopRecCard();
    showToast(`${state.recs.length} consejos generados`, 'success');
  } catch (e) {
    showToast(e.message, 'error');
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg> Generar nuevos';
  }
});

async function loadRecs() {
  try {
    const result = await api.getActiveRecs(state.customerId);
    state.recs = result.recommendations || [];
    renderRecsList();
  } catch {}
}

function buildRecCardInner(rec, compact = false) {
  const dots = Array.from({ length: 10 }, (_, i) =>
    `<span class="prio-dot ${i < rec.priority ? 'on' : ''}"></span>`
  ).join('');

  return `
    <div class="rec-card-type">${typeLabels[rec.type] || rec.type}</div>
    <div class="rec-card-title">${rec.title}</div>
    <div class="rec-card-msg">${rec.message}</div>
    <div class="rec-card-footer">
      <div class="rec-priority">${dots}</div>
      <button class="rec-feedback-btn" data-id="${rec._id}">Registrar acción</button>
    </div>
  `;
}

function renderRecsList() {
  const el = $('recs-list');
  if (!state.recs.length) {
    el.innerHTML = `<div class="empty-state"><div class="empty-state-icon">✨</div><p>Genera consejos personalizados<br>basados en tu historial de pedidos.</p></div>`;
    return;
  }
  el.innerHTML = state.recs.map((rec, i) => `
    <div class="rec-card type-${rec.type} ${['accepted','ignored','purchased','dismissed'].includes(rec.status) ? 'responded' : ''}"
         style="animation-delay:${i * 0.05}s">
      ${buildRecCardInner(rec)}
    </div>
  `).join('');

  el.querySelectorAll('.rec-feedback-btn').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      openFeedbackModal(btn.dataset.id);
    });
  });
}

function openFeedbackModal(recId) {
  state.pendingFeedbackId = recId;
  state.pendingFeedbackEvent = null;
  $('modal-revenue').value = '';
  $('modal-feedback').querySelectorAll('.modal-btn').forEach(b => b.classList.remove('selected'));
  $('modal-revenue-row').style.display = 'none';
  $('modal-feedback').classList.remove('hidden');
}

$('modal-feedback').querySelectorAll('.modal-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    $('modal-feedback').querySelectorAll('.modal-btn').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
    state.pendingFeedbackEvent = btn.dataset.event;
    const showRevenue = ['accepted','purchased'].includes(state.pendingFeedbackEvent);
    $('modal-revenue-row').style.display = showRevenue ? 'block' : 'none';
  });
});

$('btn-confirm-feedback').addEventListener('click', async () => {
  if (!state.pendingFeedbackEvent) { showToast('Selecciona una opción', ''); return; }
  const revenue = parseFloat($('modal-revenue').value) || 0;
  try {
    await api.sendFeedback(state.pendingFeedbackId, state.pendingFeedbackEvent, revenue);
    showToast('Feedback registrado — el asesor aprendió ✓', 'success');
    $('modal-feedback').classList.add('hidden');

    state.recs = state.recs.map(r =>
      r._id === state.pendingFeedbackId ? { ...r, status: state.pendingFeedbackEvent } : r
    );
    renderRecsList();
    renderTopRecCard();

    loadInsights();
  } catch (e) {
    showToast(e.message, 'error');
  }
});

$('btn-cancel-feedback').addEventListener('click', () => $('modal-feedback').classList.add('hidden'));

async function loadGoals() {
  try {
    const result = await api.getGoals(state.customerId);
    renderGoalsList(result.goals || []);
  } catch {}
}

function renderGoalsList(goals) {
  const el = $('goals-list');
  if (!goals.length) {
    el.innerHTML = `<div class="empty-state"><div class="empty-state-icon">🎯</div><p>Define una meta para tu negocio.<br>El asesor te guiará para alcanzarla.</p></div>`;
    return;
  }
  el.innerHTML = goals.map((g, i) => {
    const pct = g.progress_pct ?? 0;
    const achievedCls = g.achieved ? 'achieved' : '';
    return `
      <div class="goal-card" style="animation-delay:${i * 0.05}s">
        <div class="goal-card-header">
          <div class="goal-type-label">${goalTypeLabels[g.type] || g.type}</div>
          <span class="goal-status-pill ${g.status}">${g.status === 'active' ? 'Activa' : g.status === 'achieved' ? '🏆 Lograda' : 'Pausada'}</span>
        </div>
        <div class="goal-narrative">${g.narrative || '—'}</div>
        <div class="goal-progress-bar">
          <div class="goal-progress-fill ${achievedCls}" style="width:${pct}%"></div>
        </div>
        <div class="goal-progress-footer">
          <span>${pct}% de avance</span>
          ${g.days_left != null ? `<span>${g.days_left > 0 ? g.days_left + ' días restantes' : '¡Plazo vencido!'}</span>` : ''}
        </div>
        ${g.status === 'active' ? `
          <div class="goal-actions">
            <button class="goal-action-btn" data-gid="${g._id}" data-action="paused">Pausar</button>
            <button class="goal-action-btn danger" data-gid="${g._id}" data-action="cancelled">Cancelar</button>
          </div>
        ` : ''}
      </div>
    `;
  }).join('');

  el.querySelectorAll('[data-action]').forEach(btn => {
    btn.addEventListener('click', async () => {
      try {
        await api.updateGoalStatus(btn.dataset.gid, btn.dataset.action);
        showToast('Meta actualizada', 'success');
        loadGoals();
      } catch (e) { showToast(e.message, 'error'); }
    });
  });
}

$('btn-new-goal').addEventListener('click', () => $('modal-goal').classList.remove('hidden'));
$('btn-cancel-goal').addEventListener('click', () => $('modal-goal').classList.add('hidden'));

$('btn-confirm-goal').addEventListener('click', async () => {
  const type    = $('goal-type').value;
  const value   = parseFloat($('goal-value').value);
  const desc    = $('goal-desc').value.trim();
  const deadline = $('goal-deadline').value;

  if (!value || value <= 0) { showToast('Ingresa un valor objetivo válido', ''); return; }

  const unit = type === 'increase_frequency' ? 'days' : 'MXN';

  try {
    await api.createGoal(state.customerId, { type, description: desc, target_value: value, target_unit: unit, deadline });
    $('modal-goal').classList.add('hidden');
    showToast('Meta creada ✓', 'success');
    loadGoals();
    setTimeout(async () => {
      try {
        const r = await api.generateRecs(state.customerId);
        state.recs = r.recommendations || [];
        renderRecsList();
      } catch {}
    }, 800);
  } catch (e) { showToast(e.message, 'error'); }
});

async function loadInsights() {
  try {
    const ins = await api.getInsights(state.customerId);
    renderInsights(ins);
  } catch {}
}

function renderInsights(ins) {
  const el = $('insights-content');
  const weights = ins.current_weights || {};

  const weightRows = [
    { label: 'Reposición',       key: 'reorder_weight' },
    { label: 'Producto nuevo',   key: 'new_product_weight' },
    { label: 'Diversificación',  key: 'diversity_weight' },
    { label: 'Promociones',      key: 'promo_weight' },
  ].map(w => {
    const val  = weights[w.key] ?? 1;
    const pct  = ((val - 0.2) / (2 - 0.2)) * 100;
    return `
      <div class="weight-row">
        <span class="weight-label">${w.label}</span>
        <div class="weight-track"><div class="weight-fill" style="width:${pct}%"></div></div>
        <span class="weight-val">${val.toFixed(2)}</span>
      </div>
    `;
  }).join('');

  const byTypeEntries = Object.entries(ins.by_type || {});
  const byTypeRows = byTypeEntries.map(([type, counts]) => {
    const total = Object.values(counts).reduce((s, v) => typeof v === 'number' ? s + v : s, 0);
    const rate  = total > 0 ? Math.round(((counts.accepted || 0) + (counts.purchased || 0)) / total * 100) : 0;
    return `
      <div class="by-type-row">
        <span class="by-type-label">${typeLabels[type] || type}</span>
        <div class="by-type-bar"><div class="by-type-fill" style="width:${rate}%"></div></div>
        <span class="by-type-pct">${rate}%</span>
      </div>
    `;
  }).join('') || '<p style="color:var(--ink-3);font-size:13px">Sin datos aún</p>';

  el.innerHTML = `
    <div class="insight-big-card">
      <div class="insight-label">Tasa de aceptación</div>
      <div class="insight-value">${ins.acceptance_rate ?? 0}<span class="insight-unit">%</span></div>
      <div style="font-size:12px;color:var(--ink-3);margin-top:8px">${ins.total} consejos mostrados · ${ins.accepted + ins.purchased} seguidos</div>
    </div>

    <div class="insight-row">
      <div class="insight-small-card">
        <div class="insight-label">Compras generadas</div>
        <div class="insight-value" style="font-size:28px">${ins.purchased ?? 0}</div>
      </div>
      <div class="insight-small-card">
        <div class="insight-label">Ingreso atribuido</div>
        <div class="insight-value" style="font-size:22px">${formatMXN(ins.total_revenue_attributed)}</div>
      </div>
    </div>

    <div class="insight-big-card">
      <div class="insight-label">Efectividad por tipo</div>
      <div class="by-type-list">${byTypeRows}</div>
    </div>

    <div class="insight-big-card" style="margin-bottom:0">
      <div class="insight-label">Pesos aprendidos del asesor</div>
      <div style="font-size:12px;color:var(--ink-3);margin-top:2px;margin-bottom:12px">Se ajustan con cada feedback que registras</div>
      <div class="weights-list">${weightRows}</div>
    </div>
  `;
}

function switchTab(tabId) {
  document.querySelectorAll('.tab-content').forEach(t => t.classList.add('hidden'));
  document.querySelectorAll('.nav-tab').forEach(t => t.classList.remove('active'));

  $(`tab-${tabId}`).classList.remove('hidden');
  document.querySelector(`[data-tab="${tabId}"]`).classList.add('active');
}

document.querySelectorAll('.nav-tab').forEach(tab => {
  tab.addEventListener('click', () => switchTab(tab.dataset.tab));
});

(async () => {
  const savedId = localStorage.getItem('tuali_customer_id');
  if (!savedId) return;

  $('input-customer').value = savedId;
  try {
    const profile = await api.getProfile(savedId);
    state.customerId = savedId;
    state.profile    = profile;
    bootApp();
  } catch {
  }
})();
