async function fetchJson(url) {
  const res = await fetch(url);
  return res.json();
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function renderKpis(summary) {
  const cards = [
    ['Total Queries', summary.totalQueries],
    ['Net Cloud Tokens Saved', summary.netTokensSaved.toLocaleString()],
    ['Avg Savings', `${summary.avgSavingsPct.toFixed(1)}%`],
    ['Cache Hit Rate', `${summary.cacheHitPct.toFixed(1)}%`],
    ['Citation Validity', `${summary.citationValidPct.toFixed(1)}%`],
    ['Re-Read Miss Rate', `${summary.rereadMissPct.toFixed(1)}%`]
  ];
  document.getElementById('kpiGrid').innerHTML = cards.map(([label, val]) => `
    <div class="kpi-card">
      <div class="kpi-label">${escapeHtml(label)}</div>
      <div class="kpi-value">${escapeHtml(val)}</div>
    </div>
  `).join('');
}

function renderCpChart(dist) {
  const map = new Map(dist.map(d => [d.cp, d.count]));
  const max = Math.max(1, ...dist.map(d => d.count));
  const bars = [];
  for (let cp = 1; cp <= 10; cp++) {
    const count = map.get(cp) || 0;
    const heightPct = Math.max(6, Math.round((count / max) * 100));
    bars.push(`
      <div class="cp-bar-wrap" title="CP ${cp}: ${count}">
        <div class="cp-bar" style="height:${heightPct}%"></div>
        <div class="cp-label">CP${cp} (${count})</div>
      </div>
    `);
  }
  document.getElementById('cpChart').innerHTML = bars.join('');
}

async function loadSessionDetail(sessionId) {
  document.getElementById('detailHeading').textContent = `Session: ${sessionId}`;
  const data = await fetchJson(`/api/session?id=${encodeURIComponent(sessionId)}`);
  const tbody = document.querySelector('#detailTable tbody');
  tbody.innerHTML = data.events.map(ev => `
    <tr>
      <td>${escapeHtml(ev.intent)}</td>
      <td>CP${ev.cp}</td>
      <td>${escapeHtml(ev.model)}</td>
      <td>${escapeHtml(ev.query)}</td>
      <td>${ev.savingsPct}%</td>
      <td>${ev.latencyMs}ms</td>
    </tr>
  `).join('');
}

function renderSessions(sessions) {
  const tbody = document.querySelector('#sessionsTable tbody');
  tbody.innerHTML = sessions.map(s => `
    <tr class="clickable" data-session="${escapeHtml(s.sessionId)}">
      <td>${escapeHtml(s.sessionId)}</td>
      <td>${s.queries}</td>
      <td>${Number(s.tokensSaved).toLocaleString()}</td>
      <td>${s.avgSavingsPct}%</td>
      <td>${s.cacheHitPct}%</td>
      <td>${s.rereadMissPct}%</td>
    </tr>
  `).join('');
  tbody.querySelectorAll('tr[data-session]').forEach(row => {
    row.addEventListener('click', () => loadSessionDetail(row.dataset.session));
  });
  if (sessions.length > 0) loadSessionDetail(sessions[0].sessionId);
}

function renderEvals(evals) {
  const tbody = document.querySelector('#evalTable tbody');
  tbody.innerHTML = evals.map(e => `
    <tr>
      <td>${escapeHtml(e.runId)}</td>
      <td>${escapeHtml(e.model)}</td>
      <td class="${e.passed ? 'badge-pass' : 'badge-fail'}">${e.passed ? 'PASS' : 'FAIL'}</td>
      <td>${e.recallPct}%</td>
      <td>${e.contractRecallPct}%</td>
      <td>${e.citationHonestyPct}%</td>
      <td>${e.negativePassPct}%</td>
      <td>${e.avgSavingsPct}%</td>
      <td>${e.p50Ms}ms</td>
      <td>${e.p95Ms}ms</td>
    </tr>
  `).join('');
}

async function refreshAll() {
  const [summary, sessionsData, evalsData] = await Promise.all([
    fetchJson('/api/summary'),
    fetchJson('/api/sessions'),
    fetchJson('/api/evals')
  ]);
  renderKpis(summary);
  renderCpChart(summary.cpDistribution || []);
  renderSessions(sessionsData.sessions || []);
  renderEvals(evalsData.evals || []);
}

document.getElementById('refreshBtn').addEventListener('click', refreshAll);
refreshAll();
