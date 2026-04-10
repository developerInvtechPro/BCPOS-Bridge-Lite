const $ = (id) => document.getElementById(id);

const profileSelect = $('profileSelect');
const newProfileName = $('newProfileName');
const refreshConfig = $('refreshConfig');
const setActive = $('setActive');
const createProfile = $('createProfile');
const deleteProfile = $('deleteProfile');
const saveProfile = $('saveProfile');
const sendPayload = $('sendPayload');
const payloadInput = $('payloadInput');
const sendResponse = $('sendResponse');
const processPending = $('processPending');
const processLimit = $('processLimit');
const processResponse = $('processResponse');
const refreshLogs = $('refreshLogs');
const clearLogs = $('clearLogs');
const logsWrap = $('logs');
const healthStatus = $('healthStatus');

const fields = {
  tenantId: $('tenantId'),
  environment: $('environment'),
  companyName: $('companyName'),
  companyId: $('companyId'),
  publisher: $('publisher'),
  apiGroup: $('apiGroup'),
  apiVersion: $('apiVersion'),
  postMode: $('postMode'),
  postCodeunit: $('postCodeunit'),
  postEntitySet: $('postEntitySet'),
  timeoutMs: $('timeoutMs'),
};

let configCache = null;

async function fetchJSON(url, options = {}) {
  const resp = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await resp.json().catch(() => ({}));
  return { ok: resp.ok, status: resp.status, data };
}

function setStatus(text, ok = true) {
  const dot = healthStatus.querySelector('.dot');
  const label = healthStatus.querySelector('span:last-child');
  label.textContent = text;
  dot.style.background = ok ? 'var(--accent)' : 'var(--accent-2)';
}

function renderProfileOptions() {
  profileSelect.innerHTML = '';
  configCache.profiles.forEach((p) => {
    const opt = document.createElement('option');
    opt.value = p.name;
    opt.textContent = p.name;
    if (p.name === configCache.active) opt.selected = true;
    profileSelect.appendChild(opt);
  });
}

function setForm(profile) {
  fields.tenantId.value = profile.tenantId || '';
  fields.environment.value = profile.environment || '';
  fields.companyName.value = profile.companyName || '';
  fields.companyId.value = profile.companyId || '';
  fields.publisher.value = profile.publisher || '';
  fields.apiGroup.value = profile.apiGroup || '';
  fields.apiVersion.value = profile.apiVersion || '';
  fields.postMode.value = profile.postMode || 'odata_company';
  fields.postCodeunit.value = profile.postCodeunit || '';
  fields.postEntitySet.value = profile.postEntitySet || '';
  fields.timeoutMs.value = profile.timeoutMs || 15000;
}

function getFormProfile() {
  return {
    name: profileSelect.value,
    tenantId: fields.tenantId.value.trim(),
    environment: fields.environment.value.trim() || 'production',
    companyName: fields.companyName.value.trim(),
    companyId: fields.companyId.value.trim(),
    publisher: fields.publisher.value.trim() || 'pos',
    apiGroup: fields.apiGroup.value.trim() || 'integration',
    apiVersion: fields.apiVersion.value.trim() || 'v1.0',
    postMode: fields.postMode.value,
    postCodeunit: fields.postCodeunit.value.trim() || 'POSIntegrationAPI_PostPOSTransaction',
    postEntitySet: fields.postEntitySet.value.trim() || 'posSales',
    timeoutMs: Number(fields.timeoutMs.value || 15000),
  };
}

async function loadConfig() {
  const { data } = await fetchJSON('/api/config');
  configCache = data;
  renderProfileOptions();
  const active = configCache.profiles.find((p) => p.name === profileSelect.value) || configCache.profiles[0];
  setForm(active);
}

async function loadHealth() {
  const { data, ok } = await fetchJSON('/api/health');
  if (!ok) {
    setStatus('Estado: error', false);
    return;
  }
  const dbText = data.db === 'connected' ? 'DB OK' : 'DB sin config';
  setStatus(`Estado: ${dbText} | Perfil: ${data.activeProfile}`, true);
}

async function refreshLogsUI() {
  const { data } = await fetchJSON('/api/logs');
  logsWrap.innerHTML = '';
  if (!data.logs?.length) {
    logsWrap.innerHTML = '<p>Sin errores recientes.</p>';
    return;
  }

  data.logs.forEach((log) => {
    const item = document.createElement('div');
    item.className = 'log-item';
    const badgeClass = log.ok ? 'badge' : 'badge error';
    item.innerHTML = `
      <div>
        <span class="${badgeClass}">${log.ok ? 'OK' : 'ERROR'}</span>
        <strong>${log.transactionId || 'manual'}</strong>
        <span>${log.status ? `HTTP ${log.status}` : ''}</span>
      </div>
      <div>${log.message || ''}</div>
      <div>${log.endpoint || ''}</div>
      <div>${log.requestId ? `request-id: ${log.requestId}` : ''}</div>
    `;
    logsWrap.appendChild(item);
  });
}

profileSelect.addEventListener('change', () => {
  const profile = configCache.profiles.find((p) => p.name === profileSelect.value);
  if (profile) setForm(profile);
});

refreshConfig.addEventListener('click', async () => {
  await loadConfig();
  await loadHealth();
});

createProfile.addEventListener('click', () => {
  const name = newProfileName.value.trim();
  if (!name) return;
  if (configCache.profiles.some((p) => p.name === name)) return;
  const current = getFormProfile();
  const next = { ...current, name };
  configCache.profiles.push(next);
  configCache.active = name;
  renderProfileOptions();
  setForm(next);
  newProfileName.value = '';
});

saveProfile.addEventListener('click', async () => {
  const updated = getFormProfile();
  const idx = configCache.profiles.findIndex((p) => p.name === updated.name);
  if (idx >= 0) configCache.profiles[idx] = updated;
  const { data } = await fetchJSON('/api/config', {
    method: 'PUT',
    body: JSON.stringify(configCache),
  });
  configCache = data;
  renderProfileOptions();
  await loadHealth();
});

setActive.addEventListener('click', async () => {
  const name = profileSelect.value;
  await fetchJSON('/api/config/active', {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
  configCache.active = name;
  renderProfileOptions();
  await loadHealth();
});

deleteProfile.addEventListener('click', async () => {
  const name = profileSelect.value;
  if (configCache.profiles.length <= 1) return;
  configCache.profiles = configCache.profiles.filter((p) => p.name !== name);
  if (configCache.active === name) {
    configCache.active = configCache.profiles[0].name;
  }
  const { data } = await fetchJSON('/api/config', {
    method: 'PUT',
    body: JSON.stringify(configCache),
  });
  configCache = data;
  renderProfileOptions();
  const active = configCache.profiles.find((p) => p.name === configCache.active);
  if (active) setForm(active);
  await loadHealth();
});

sendPayload.addEventListener('click', async () => {
  sendResponse.textContent = 'Enviando...';
  try {
    const payload = JSON.parse(payloadInput.value || '{}');
    const { data } = await fetchJSON('/api/send', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    sendResponse.textContent = JSON.stringify(data, null, 2);
    await refreshLogsUI();
  } catch (err) {
    sendResponse.textContent = `JSON inválido: ${err.message}`;
  }
});

processPending.addEventListener('click', async () => {
  processResponse.textContent = 'Procesando...';
  const limit = Number(processLimit.value || 1000);
  const { data } = await fetchJSON('/api/transactions/process', {
    method: 'POST',
    body: JSON.stringify({ limit }),
  });
  processResponse.textContent = JSON.stringify(data, null, 2);
  await refreshLogsUI();
});

refreshLogs.addEventListener('click', refreshLogsUI);
clearLogs.addEventListener('click', async () => {
  await fetchJSON('/api/logs', { method: 'DELETE' });
  await refreshLogsUI();
});

(async () => {
  await loadConfig();
  await loadHealth();
  await refreshLogsUI();
})();
