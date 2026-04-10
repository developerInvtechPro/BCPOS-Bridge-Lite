import { QueryTypes } from 'sequelize';
import { getSequelize, dbEnabled } from './db.js';
import { sendToBC } from './bcClient.js';
import { addLog } from './logStore.js';
import { normalizeMessage } from './errors.js';

const DEFAULT_LIMIT = 1000;
const MAX_PARALLEL = parseInt(process.env.MAX_PARALLEL_SEND, 10) || 4;
const allowedTransactionTypes = (process.env.ALLOWED_TRANSACTION_TYPES || '1,3')
  .split(',')
  .map((v) => v.trim())
  .filter(Boolean)
  .map((v) => Number(v))
  .filter((v) => !Number.isNaN(v));

export async function processPendingTransactions(profile, opts = {}) {
  if (!dbEnabled()) {
    return {
      ok: false,
      message: 'DB no configurada',
      processed: 0,
      okCount: 0,
      errorCount: 0,
      results: [],
    };
  }

  const db = getSequelize();
  const limit = Number(opts.limit || DEFAULT_LIMIT);
  const startedAt = new Date().toISOString();

  const whereTypes = allowedTransactionTypes.length
    ? ` AND [Transaction Type] IN (${allowedTransactionTypes.join(',')})`
    : '';

  const sql = `SELECT TOP ${limit} * FROM [POS Transaction Log] WHERE [Status] = 0${whereTypes} ORDER BY [Transaction DateTime] ASC`;

  const transactions = await db.query(sql, { type: QueryTypes.SELECT });
  if (!transactions.length) {
    return {
      ok: true,
      message: 'No hay transacciones pendientes',
      processed: 0,
      okCount: 0,
      errorCount: 0,
      results: [],
      startedAt,
      finishedAt: new Date().toISOString(),
    };
  }

  const queue = [...transactions];
  const results = [];

  const worker = async () => {
    while (queue.length) {
      const tx = queue.shift();
      if (!tx) continue;
      const result = await processSingleTransaction(db, tx, profile);
      results.push(result);
    }
  };

  const workers = Array.from({ length: Math.min(MAX_PARALLEL, transactions.length) }, () => worker());
  await Promise.all(workers);

  const okCount = results.filter((r) => r.ok).length;
  const errorCount = results.filter((r) => !r.ok).length;

  return {
    ok: errorCount === 0,
    processed: results.length,
    okCount,
    errorCount,
    results,
    startedAt,
    finishedAt: new Date().toISOString(),
  };
}

async function processSingleTransaction(db, tx, profile) {
  const txId = tx['POS Transaction ID'];

  try {
    const salesHeader = await fetchSalesHeader(db, txId);
    if (!salesHeader) {
      const result = {
        ok: false,
        transactionId: txId,
        message: `No se encontró POS Sales Header para ${txId}`,
        errorCode: 'missing_sales_header',
      };
      addLog(result);
      return result;
    }

    const salesLines = await fetchSalesLines(db, txId);
    if (!salesLines.length) {
      const result = {
        ok: false,
        transactionId: txId,
        message: `Transacción ${txId} sin líneas de venta`,
        errorCode: 'missing_sales_lines',
      };
      addLog(result);
      return result;
    }

    const chargeLines = await fetchChargeLines(db, txId);
    const noSeries = salesHeader['Line No_'] ? await fetchNoSeriesLine(db, salesHeader['Line No_']) : null;

    const payload = buildPayload({ tx, salesHeader, salesLines, chargeLines, noSeries });
    const resp = await sendToBC(payload, profile);

    if (resp.ok && resp.status === 200) {
      await markTransactionSent(db, txId);
    }

    const result = {
      ...resp,
      transactionId: txId,
    };

    addLog(result);
    return result;
  } catch (err) {
    const result = {
      ok: false,
      transactionId: txId,
      message: normalizeMessage(err?.message || err),
      errorCode: 'unexpected_error',
    };
    addLog(result);
    return result;
  }
}

function buildPayload({ tx, salesHeader, salesLines, chargeLines, noSeries }) {
  const billingType = Number(salesHeader['Billing Type'] ?? 0);
  const isCredit = billingType === 1;
  const isCreditMemo = Number(tx['Transaction Type'] ?? 0) === 3;
  const documentType = isCreditMemo ? 'NC' : 'ORDER';

  return {
    'POS Sales Doc_ No_': salesHeader['POS Sales Doc_ No_'] || '',
    'Document_Date': formatDate(salesHeader['Sale Date Time']),
    'Posting_Date': formatDate(tx['Shift Date']),
    'Document_Type': documentType,
    'Customer No_': billingType === 0 ? salesHeader['Customer No_'] : 9,
    'NombreDelCliente': billingType === 0 ? salesHeader['Cust_ Name'] : 'Consumdor Final',
    'Charge Method Code': billingType === 0 ? '4011' : '1001',
    'Batch': tx['Shift No_'],
    'codigoCai': noSeries?.CAI || '',
    'numeroInicial': noSeries?.['Starting No_'] || '',
    'numeroFinal': noSeries?.['Ending No_'] || '',
    'fechalimitedeemision': formatDate(noSeries?.['Fecha Vence Rango']),
    'AmountTotal': Number(salesHeader['Amount'] || 0).toFixed(2),
    'VATAmount': Number(salesHeader['Amount'] || 0).toFixed(2),
    'Gas Station Code': salesHeader['Gas Station Code'] || tx['Gas Station Code'] || '',
    'POS Code': salesHeader['POS Code'] || tx['POS Code'] || '',
    'TransactionNumber': tx['POS Transaction ID'] || '',
    'OC': salesHeader.OC || '',
    'NumeroDePlaca': salesHeader.NumeroDePlaca || '',
    'Kilometraje': salesHeader.Kilometraje || '',
    'Chofer': salesHeader.Chofer || '',
    'items': salesLines.map((line) => ({
      'Document_No': line['POS Sales No_'] || salesHeader['POS Sales Doc_ No_'] || '',
      'Quantity': Number(line['Quantity'] || 0),
      'Location_Code': line['Gas Station Code'] || salesHeader['Gas Station Code'] || '',
      'Unit_Price': Number(line['Unit Price Incl_ VAT'] || 0),
      'Pump_No': line['Pump No_'] || '',
      'Pump_Position_No': line['Pump Position No_'] || '',
      'Tank_No': line['Tank No_'] || '',
      'VAT_PROD_POSTING_GROUP': line['VAT Prod_ Posting Group'] || '',
      'VAT_AMOUNT': Number(line['VAT_Amount'] || 0).toFixed(2),
      'AMOUNT_INCLUDING_VAT': Number(line['Amount Including VAT'] || 0).toFixed(2),
    })),
    'paymentDetails': isCredit
      ? chargeLines.map((charge) => ({
          'Journal_Template_Name': 'GENERAL',
          'Journal_Batch_Name': 'PAGOS',
          'Document_Type': 'Payment',
          'Bal_Account_Type': 'G/L Account',
          'Posting_Date': formatDate(tx['Shift Date']),
          'Document_Date': formatDate(salesHeader['Sale Date Time']),
          'Document_No': salesHeader['POS Sales Doc_ No_'] || '',
          'External_Document_No': salesHeader['POS Sales Doc_ No_'] || '',
          'Account_Type': 'Customer',
          'Account_No': billingType === 0 ? salesHeader['Customer No_'] : 9,
          'Message_to_Recipient': 'POS',
          'Description': 'Consumidor Final',
          'Payment_Method_Code': charge['Charge Method Code'] || '',
          'Payment_Reference': tx['POS Transaction ID'] || '',
          'Amount': Number(charge['Amount'] || 0).toFixed(2),
          'AccName': 'Consumidor Final',
        }))
      : [],
  };
}

function formatDate(dateValue) {
  if (!dateValue) return null;
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().split('T')[0];
}

async function fetchSalesHeader(db, txId) {
  const rows = await db.query(
    'SELECT TOP 1 * FROM [POS Sales Header] WHERE [POS Transaction ID] = :txId',
    { replacements: { txId }, type: QueryTypes.SELECT }
  );
  return rows[0] || null;
}

async function fetchSalesLines(db, txId) {
  return db.query(
    'SELECT * FROM [POS Sales Line] WHERE [POS Transaction ID] = :txId',
    { replacements: { txId }, type: QueryTypes.SELECT }
  );
}

async function fetchChargeLines(db, txId) {
  return db.query(
    'SELECT * FROM [POS Sales Charge Line] WHERE [POS Transaction ID] = :txId',
    { replacements: { txId }, type: QueryTypes.SELECT }
  );
}

async function fetchNoSeriesLine(db, lineNo) {
  const rows = await db.query(
    'SELECT TOP 1 * FROM [No_ Series Line] WHERE [Line No_] = :lineNo',
    { replacements: { lineNo }, type: QueryTypes.SELECT }
  );
  return rows[0] || null;
}

async function markTransactionSent(db, txId) {
  await db.query(
    'UPDATE [POS Transaction Log] SET [Status] = 1 WHERE [POS Transaction ID] = :txId',
    { replacements: { txId }, type: QueryTypes.UPDATE }
  );
}
