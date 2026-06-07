const mongoose = require('mongoose');

const orderSchema = new mongoose.Schema({
  id_pedido:       { type: String, required: true, unique: true },
  customer_id:     { type: String, required: true, index: true },
  pais:            String,
  id_businessunit: Number,
  business_unit:   String,
  cedis:           Number,
  fecha_pedido:    { type: Date, required: true },
  fecha_entrega:   Date,
  status_final:    String,
  valor_pedido:    Number,
  subtotal:        Number,
  total:           { type: Number, required: true },
}, { timestamps: true });

const orderDetailSchema = new mongoose.Schema({
  id_linea:       { type: Number, required: true, unique: true },
  id_pedido:      { type: String, required: true, index: true },
  sku_solicitado: String,
  nombre_sku:     String,
  quantity:       Number,
  status:         String,
}, { timestamps: true });

const clientProfileSchema = new mongoose.Schema({
  customer_id: { type: String, required: true, unique: true },

  avg_days_between_orders: Number,
  last_order_date:         Date,
  predicted_next_order:    Date,
  cycle_confidence:        { type: Number, default: 0 },

  top_skus: [{
    sku:          String,
    nombre:       String,
    order_count:  Number,
    avg_quantity: Number,
    last_ordered: Date,
  }],
  top_categories: [{
    category: String,
    spend:    Number,
    count:    Number,
  }],

  preferred_order_hour: Number,
  preferred_order_day:  Number,
  seasonal_peaks:       [Number],

  avg_ticket:          Number,
  avg_items_per_order: Number,
  total_orders:        Number,
  total_spend:         Number,

  recommendation_scores: {
    reorder_weight:     { type: Number, default: 1 },
    promo_weight:       { type: Number, default: 1 },
    new_product_weight: { type: Number, default: 1 },
    diversity_weight:   { type: Number, default: 1 },
  },

  business_segment: String, 
  monthly_growth:   [{ month: String, revenue: Number, growth_pct: Number }],
  last_analyzed:    Date,
}, { timestamps: true });

const clientGoalSchema = new mongoose.Schema({
  customer_id: { type: String, required: true, index: true },
  type: {
    type: String,
    enum: ['increase_sales', 'increase_avg_order', 'increase_frequency', 'custom'],
    required: true,
  },
  description: String,

  target_value:  { type: Number, required: true }, 
  target_unit:   { type: String, default: 'MXN' }, 
  target_period: { type: String, default: 'monthly' },

  baseline_value:   Number, 
  baseline_date:    Date,

  status: {
    type: String,
    enum: ['active', 'achieved', 'paused', 'cancelled'],
    default: 'active',
  },
  achieved_at: Date,
  deadline:    Date,

  progress_snapshots: [{
    date:          Date,
    current_value: Number,
    pct_progress:  Number,
  }],
}, { timestamps: true });

const recommendationSchema = new mongoose.Schema({
  customer_id: { type: String, required: true, index: true },
  type: {
    type: String,
    enum: ['reorder', 'promo', 'new_product', 'diversity', 'timing', 'benchmark', 'goal'],
    required: true,
  },
  title:    String,
  message:  String,
  data:     mongoose.Schema.Types.Mixed,
  goal_id:  { type: mongoose.Schema.Types.ObjectId, ref: 'ClientGoal' }, 

  priority:   { type: Number, default: 5 },
  confidence: { type: Number, default: 0.5 },

  status: {
    type: String,
    enum: ['pending', 'shown', 'accepted', 'ignored', 'purchased', 'dismissed'],
    default: 'pending',
  },
  shown_at:            Date,
  responded_at:        Date,
  generated_score:     Number,
  post_action_revenue: Number,
}, { timestamps: true });

const recoEventSchema = new mongoose.Schema({
  recommendation_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Recommendation' },
  customer_id:       { type: String, index: true },
  rec_type:          String, // desnormalizado para evitar joins en insights
  event_type: {
    type: String,
    enum: ['shown', 'accepted', 'ignored', 'purchased', 'dismissed'],
  },
  context: {
    hour:    Number,
    day:     Number,
    month:   Number,
    channel: String,
  },
  revenue_delta: { type: Number, default: 0 },
}, { timestamps: true });

module.exports = {
  Order:          mongoose.model('Order',          orderSchema),
  OrderDetail:    mongoose.model('OrderDetail',    orderDetailSchema),
  ClientProfile:  mongoose.model('ClientProfile',  clientProfileSchema),
  ClientGoal:     mongoose.model('ClientGoal',     clientGoalSchema),
  Recommendation: mongoose.model('Recommendation', recommendationSchema),
  RecoEvent:      mongoose.model('RecoEvent',      recoEventSchema),
};
