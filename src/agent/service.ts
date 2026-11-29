import { Injectable } from '@nestjs/common';
import { GraphQLError } from 'graphql';

// Lo que devuelve el agente (smartstock-mcp) en GET /analyses/:id
type AgentRun = {
  id: string;
  sku: string;
  status: 'PENDING' | 'COMPLETED' | 'FAILED';
  evidence: { name: string; isError: boolean; result: any }[];
  recommendation?: string;
  error?: string;
};

function agenteNoDisponible() {
  return new GraphQLError('UPSTREAM_UNAVAILABLE', { extensions: { code: 'UPSTREAM_UNAVAILABLE' } });
}

// Convierte la respuesta del agente al tipo ReplenishmentAnalysis del GraphQL
export function mapAnalysis(run: AgentRun) {
  const evidence = run.evidence ?? [];
  // Si el agente creó un borrador, sacamos el id de la orden de su respuesta
  const draft = evidence.find((item) => item.name === 'request_purchase_draft' && !item.isError);
  return {
    id: run.id,
    sku: run.sku,
    status: run.status,
    steps: evidence.map((item) => ({ tool: item.name, ok: !item.isError })),
    recommendation: run.recommendation ?? null,
    draftOrderId: draft?.result?.order_id ?? null,
    error: run.error ?? null,
  };
}

@Injectable()
export class AgentService {
  private readonly url = process.env.MCP_URL || 'http://localhost:3100';
  private readonly token = process.env.MCP_INTERNAL_TOKEN || '';

  private headers() {
    return { 'Content-Type': 'application/json', Authorization: `Bearer ${this.token}` };
  }

  async start(sku: string) {
    if (typeof sku !== 'string' || sku.trim().length === 0) {
      throw new GraphQLError('INVALID_ARGUMENT', { extensions: { code: 'INVALID_ARGUMENT' } });
    }
    try {
      const response = await fetch(`${this.url}/analyses`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify({ sku }),
      });
      if (response.status !== 202) throw new Error(`El agente respondió ${response.status}`);
      const body = await response.json();
      return mapAnalysis({ id: body.id, sku, status: body.status, evidence: [] });
    } catch {
      throw agenteNoDisponible();
    }
  }

  async get(id: string) {
    try {
      const response = await fetch(`${this.url}/analyses/${encodeURIComponent(id)}`, { headers: this.headers() });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`El agente respondió ${response.status}`);
      return mapAnalysis(await response.json());
    } catch {
      throw agenteNoDisponible();
    }
  }
}
