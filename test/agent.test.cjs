require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mapAnalysis } = require('../dist/agent/service');

test('el análisis del agente se convierte al formato GraphQL', () => {
  const resultado = mapAnalysis({
    id: 'a1',
    sku: 'SKU-001',
    status: 'COMPLETED',
    recommendation: 'Comprar 10 unidades a supplier-a',
    evidence: [
      { name: 'get_stock', isError: false, result: { stock: 4 } },
      { name: 'list_supplier_offers', isError: false, result: [] },
      { name: 'request_purchase_draft', isError: false, result: { order_id: 'order-1', status: 'DRAFT' } },
    ],
  });
  assert.deepEqual(resultado, {
    id: 'a1',
    sku: 'SKU-001',
    status: 'COMPLETED',
    steps: [
      { tool: 'get_stock', ok: true },
      { tool: 'list_supplier_offers', ok: true },
      { tool: 'request_purchase_draft', ok: true },
    ],
    recommendation: 'Comprar 10 unidades a supplier-a',
    draftOrderId: 'order-1',
    error: null,
  });
});

test('sin borrador o con error, draftOrderId queda en null', () => {
  const resultado = mapAnalysis({
    id: 'a2',
    sku: 'SKU-001',
    status: 'FAILED',
    error: 'MODEL_UNAVAILABLE',
    evidence: [{ name: 'request_purchase_draft', isError: true, result: 'ya tiene un borrador' }],
  });
  assert.equal(resultado.draftOrderId, null);
  assert.equal(resultado.error, 'MODEL_UNAVAILABLE');
  assert.deepEqual(resultado.steps, [{ tool: 'request_purchase_draft', ok: false }]);
});
