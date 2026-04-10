import axios from 'axios';

let cached = {
  token: null,
  expiresAt: 0,
};

export async function getAccessToken(tenantId) {
  const now = Date.now();
  if (cached.token && cached.expiresAt > now + 60 * 1000) {
    return cached.token;
  }

  const clientId = process.env.BC_CLIENT_ID;
  const clientSecret = process.env.BC_CLIENT_SECRET;
  const scope = process.env.BC_SCOPE || 'https://api.businesscentral.dynamics.com/.default';
  const authTenant = process.env.BC_AUTH_TENANT || tenantId;

  if (!clientId || !clientSecret || !authTenant) {
    throw new Error('Faltan BC_CLIENT_ID, BC_CLIENT_SECRET o BC_AUTH_TENANT/tenantId');
  }

  const tokenUrl = `https://login.microsoftonline.com/${encodeURIComponent(authTenant)}/oauth2/v2.0/token`;
  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: clientId,
    client_secret: clientSecret,
    scope,
  });

  const resp = await axios.post(tokenUrl, body.toString(), {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  });

  const accessToken = resp.data?.access_token;
  const expiresIn = Number(resp.data?.expires_in || 3600);
  cached = {
    token: accessToken,
    expiresAt: now + expiresIn * 1000,
  };

  return accessToken;
}

export function clearTokenCache() {
  cached = { token: null, expiresAt: 0 };
}
