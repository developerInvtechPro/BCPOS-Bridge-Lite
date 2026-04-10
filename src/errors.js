export function buildBcError(err, { endpoint, method = 'POST', transactionId } = {}) {
  const status = err?.response?.status ?? null;
  const statusText = err?.response?.statusText;
  const headers = err?.response?.headers || {};
  const requestId =
    headers['request-id'] ||
    headers['x-ms-request-id'] ||
    headers['x-ms-correlation-request-id'] ||
    headers['x-request-id'];

  const data = err?.response?.data;
  const { code, message, details } = extractBcError(data);

  const hints = buildHints(status, endpoint);
  const fallbackMessage = message || err?.message || 'Error desconocido';

  return {
    ok: false,
    kind: 'bc_error',
    transactionId,
    endpoint,
    method,
    status,
    statusText,
    errorCode: code,
    message: fallbackMessage,
    details,
    requestId,
    retryable: isRetryable(err),
    raw: formatRawResponse(data),
    hints,
  };
}

export function buildHints(status, endpoint = '') {
  const hints = [];
  if (!status) {
    hints.push('No hubo respuesta del servidor (red/timeout/DNS).');
    return hints;
  }
  if (status === 404) {
    hints.push('Endpoint no encontrado en BC (URL o servicio no publicado).');
    if (endpoint.includes('/ODataV4/Company(')) {
      hints.push('Revisa que el nombre de la compañía sea exacto en la URL.');
    }
    if (endpoint.includes('POSIntegrationAPI_PostPOSTransaction')) {
      hints.push('Confirma que el codeunit esté publicado como Web Service.');
    }
  }
  if (status === 400) {
    hints.push('Payload inválido; revisa campos requeridos y tipos.');
  }
  if (status === 401 || status === 403) {
    hints.push('Token inválido o permisos insuficientes para el servicio.');
  }
  if (status === 429) {
    hints.push('Demasiadas solicitudes; espera y reintenta.');
  }
  if (status >= 500) {
    hints.push('Error interno en BC; reintenta más tarde.');
  }
  return hints;
}

export function extractBcError(data) {
  if (!data) return {};
  if (data?.error) {
    const errObj = data.error;
    const code = errObj.code || errObj.Code;
    const message = normalizeMessage(errObj.message || errObj.Message || errObj);
    const details = Array.isArray(errObj.details)
      ? errObj.details
          .map((d) => ({
            code: d?.code || d?.Code,
            message: normalizeMessage(d?.message || d?.Message || d),
          }))
          .filter((d) => d.code || d.message)
      : undefined;
    return { code, message, details };
  }
  const message = normalizeMessage(data.message || data.Message || data);
  return { message };
}

export function normalizeMessage(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  if (value?.value) return String(value.value);
  if (value?.message) return normalizeMessage(value.message);
  if (value?.Message) return normalizeMessage(value.Message);
  if (value?.errorMessage) return normalizeMessage(value.errorMessage);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function formatRawResponse(data) {
  if (data === undefined) return undefined;
  if (typeof data === 'string') return truncate(data);
  try {
    return truncate(JSON.stringify(data));
  } catch {
    return truncate(String(data));
  }
}

export function truncate(value, max = 2000) {
  if (!value || typeof value !== 'string') return value;
  if (value.length <= max) return value;
  return `${value.slice(0, max)}... [truncated]`;
}

export function isRetryable(err) {
  if (!err) return false;
  if (!err.response) {
    const transientCodes = ['ECONNABORTED', 'ECONNRESET', 'ETIMEDOUT', 'ENETUNREACH', 'EAI_AGAIN'];
    return transientCodes.includes(err.code);
  }
  const status = err.response.status;
  return status >= 500 && status < 600;
}
