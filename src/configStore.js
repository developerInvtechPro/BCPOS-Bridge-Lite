import fs from 'fs/promises';
import path from 'path';

const CONFIG_PATH = path.resolve('config', 'profiles.json');

const defaultConfig = () => ({
  active: 'default',
  profiles: [
    {
      name: 'default',
      tenantId: '',
      environment: 'production',
      companyName: '',
      companyId: '',
      publisher: 'pos',
      apiGroup: 'integration',
      apiVersion: 'v1.0',
      postMode: 'odata_company',
      postCodeunit: 'POSIntegrationAPI_PostPOSTransaction',
      postEntitySet: 'posSales',
      timeoutMs: 15000,
    },
  ],
});

export async function loadConfig() {
  try {
    const raw = await fs.readFile(CONFIG_PATH, 'utf8');
    const data = JSON.parse(raw);
    if (!data?.profiles?.length) return defaultConfig();
    return data;
  } catch (err) {
    if (err?.code === 'ENOENT') {
      const def = defaultConfig();
      await saveConfig(def);
      return def;
    }
    throw err;
  }
}

export async function saveConfig(config) {
  await fs.writeFile(CONFIG_PATH, JSON.stringify(config, null, 2));
}

export async function getActiveProfile() {
  const config = await loadConfig();
  const activeName = config.active;
  const profile = config.profiles.find((p) => p.name === activeName) || config.profiles[0];
  return { config, profile };
}

export function normalizeProfile(input = {}) {
  return {
    name: input.name || 'default',
    tenantId: input.tenantId || '',
    environment: input.environment || 'production',
    companyName: input.companyName || '',
    companyId: input.companyId || '',
    publisher: input.publisher || 'pos',
    apiGroup: input.apiGroup || 'integration',
    apiVersion: input.apiVersion || 'v1.0',
    postMode: input.postMode || 'odata_company',
    postCodeunit: input.postCodeunit || 'POSIntegrationAPI_PostPOSTransaction',
    postEntitySet: input.postEntitySet || 'posSales',
    timeoutMs: Number(input.timeoutMs) || 15000,
  };
}
