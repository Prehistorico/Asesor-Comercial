const BASE_URL = 'http://localhost:4000';

const api = {
  async _fetch(method, path, body) {
    const opts = {
      method,
      headers: { 'Content-Type': 'application/json' },
    };
    if (body) opts.body = JSON.stringify(body);
    const res = await fetch(`${BASE_URL}${path}`, opts);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
    return data;
  },

  analyze: (customer_id) =>
    api._fetch('POST', '/advisor/analyze', { customer_id }),

  getProfile: (customer_id) =>
    api._fetch('GET', `/advisor/profile/${customer_id}`),

  generateRecs: (customer_id) =>
    api._fetch('POST', '/advisor/recommendations', { customer_id }),

  getActiveRecs: (customer_id) =>
    api._fetch('GET', `/advisor/recommendations/${customer_id}`),

  sendFeedback: (recommendation_id, event_type, revenue_delta) =>
    api._fetch('POST', '/advisor/feedback', { recommendation_id, event_type, revenue_delta }),

  getInsights: (customer_id) =>
    api._fetch('GET', `/advisor/insights/${customer_id}`),

  getBenchmark: (customer_id) =>
    api._fetch('GET', `/advisor/compare/${customer_id}`),

  getHistory: (customer_id, limit = 10) =>
    api._fetch('GET', `/advisor/history/${customer_id}?limit=${limit}`),

  createGoal: (customer_id, data) =>
    api._fetch('POST', '/advisor/goals', { customer_id, ...data }),

  getGoals: (customer_id) =>
    api._fetch('GET', `/advisor/goals/${customer_id}`),

  updateGoalStatus: (goal_id, status) =>
    api._fetch('PATCH', `/advisor/goals/${goal_id}/status`, { status }),
};
