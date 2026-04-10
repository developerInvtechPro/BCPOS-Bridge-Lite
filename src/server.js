import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

import { loadConfig, saveConfig, normalizeProfile, getActiveProfile } from './configStore.js';
import { sendToBC } from './bcClient.js';
import { pingDb } from './db.js';
import { processPendingTransactions } from './transactions.js';
import { getLogs, clearLogs } from './logStore.js';
import { normalizeMessage } from './errors.js';

const app = express();
app.use(express.json({ limit: '2mb' }));

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.resolve(__dirname, '..', 'public');
app.use(express.static(publicDir));

app.get('/api/health', async (req, res) => {
  const { profile } = await getActiveProfile();
  try {
    const dbOk = await pingDb();
    res.json({
      status: 'ok',
      db: dbOk ? 'connected' : 'not_configured',
      activeProfile: profile?.name || null,
      sendEnabled: process.env.ENABLE_SEND === 'true',
      serverTime: new Date().toISOString(),
    });
  } catch (err) {
    res.status(500).json({
      status: 'error',
      db: 'error',
      error: normalizeMessage(err?.message || err),
    });
  }
});

app.get('/api/config', async (req, res) => {
  const config = await loadConfig();
  res.json(config);
});

app.put('/api/config', async (req, res) => {
  const payload = req.body || {};
  const profiles = Array.isArray(payload.profiles) ? payload.profiles.map(normalizeProfile) : [];
  const active = payload.active || (profiles[0] ? profiles[0].name : 'default');

  const names = new Set();
  const deduped = [];
  for (const p of profiles) {
    if (!p.name) continue;
    if (names.has(p.name)) continue;
    names.add(p.name);
    deduped.push(p);
  }

  const nextConfig = {
    active: active,
    profiles: deduped.length ? deduped : [normalizeProfile({ name: 'default' })],
  };

  await saveConfig(nextConfig);
  res.json(nextConfig);
});

app.post('/api/config/active', async (req, res) => {
  const name = req.body?.name;
  const config = await loadConfig();
  if (!name || !config.profiles.some((p) => p.name === name)) {
    return res.status(400).json({
      ok: false,
      message: 'Perfil no encontrado',
    });
  }
  config.active = name;
  await saveConfig(config);
  res.json({ ok: true, active: name });
});

app.post('/api/send', async (req, res) => {
  const { profile } = await getActiveProfile();
  const payload = req.body;
  if (!payload || typeof payload !== 'object') {
    return res.status(400).json({ ok: false, message: 'Payload inválido' });
  }

  const result = await sendToBC(payload, profile);
  res.status(result.ok ? 200 : result.status || 500).json(result);
});

let processing = false;
app.post('/api/transactions/process', async (req, res) => {
  if (processing) {
    return res.status(409).json({ ok: false, message: 'Proceso en ejecución' });
  }
  processing = true;
  try {
    const { profile } = await getActiveProfile();
    const limit = Number(req.body?.limit || req.query?.limit || 1000);
    const report = await processPendingTransactions(profile, { limit });
    res.json(report);
  } catch (err) {
    res.status(500).json({
      ok: false,
      message: normalizeMessage(err?.message || err),
    });
  } finally {
    processing = false;
  }
});

app.get('/api/logs', async (req, res) => {
  res.json({ logs: getLogs() });
});

app.delete('/api/logs', async (req, res) => {
  clearLogs();
  res.json({ ok: true });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`BCPOS Bridge Lite en http://localhost:${PORT}`);
});

const ENABLE_SEND = process.env.ENABLE_SEND === 'true';
const SEND_INTERVAL_MS = Number(process.env.SEND_INTERVAL_MS || 10000);

if (ENABLE_SEND) {
  setInterval(async () => {
    if (processing) return;
    processing = true;
    try {
      const { profile } = await getActiveProfile();
      await processPendingTransactions(profile, { limit: 1000 });
    } catch (err) {
      console.error('Error en envío automático:', normalizeMessage(err?.message || err));
    } finally {
      processing = false;
    }
  }, SEND_INTERVAL_MS);
  console.log('Envío automático habilitado');
}
