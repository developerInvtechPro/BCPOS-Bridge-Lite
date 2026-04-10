import axios from 'axios';
import { getAccessToken } from './bcAuth.js';
import { buildBcError } from './errors.js';

export function buildPostUrl(profile) {
  const tenantId = profile?.tenantId;
  const environment = profile?.environment || 'production';
  const base = `https://api.businesscentral.dynamics.com/v2.0/${encodeURIComponent(tenantId)}/${encodeURIComponent(environment)}`;

  const postMode = profile?.postMode || 'odata_company';
  const postCodeunit = profile?.postCodeunit || 'POSIntegrationAPI_PostPOSTransaction';
  const companyName = profile?.companyName || '';
  const companyId = profile?.companyId || '';
  const publisher = profile?.publisher || 'pos';
  const apiGroup = profile?.apiGroup || 'integration';
  const apiVersion = profile?.apiVersion || 'v1.0';
  const postEntitySet = profile?.postEntitySet || 'posSales';

  if (!tenantId) return '';

  if (postMode === 'odata_company_query') {
    return `${base}/ODataV4/${postCodeunit}?company=${encodeURIComponent(companyName)}`;
  }

  if (postMode === 'odata_company_id') {
    return `${base}/ODataV4/Company(${companyId})/${postCodeunit}`;
  }

  if (postMode === 'api_page') {
    return `${base}/api/${encodeURIComponent(publisher)}/${encodeURIComponent(apiGroup)}/${encodeURIComponent(apiVersion)}/companies(${companyId})/${postEntitySet}`;
  }

  return `${base}/ODataV4/Company('${encodeCompanyName(companyName)}')/${postCodeunit}`;
}

export function encodeCompanyName(name = '') {
  if (!name) return '';
  return encodeURIComponent(name).replace(/'/g, '%27');
}

export async function sendToBC(payload, profile) {
  const endpoint = buildPostUrl(profile);
  if (!endpoint) {
    return {
      ok: false,
      kind: 'config_error',
      message: 'Falta tenantId o configuración de endpoint',
      endpoint,
    };
  }

  try {
    const token = await getAccessToken(profile.tenantId);
    const timeout = Number(profile?.timeoutMs || 15000);

    const resp = await axios.post(endpoint, payload, {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      timeout,
    });

    return {
      ok: true,
      status: resp.status,
      endpoint,
      data: resp.data,
    };
  } catch (err) {
    return buildBcError(err, { endpoint, method: 'POST' });
  }
}
