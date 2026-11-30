import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import { GraphQLError } from 'graphql';
import { Gateway } from './gateway';
import { PurchasesService, type PurchaseOrder } from './purchases/service';
import { AgentService } from './agent/service';

function graphError(code: string) {
  return new GraphQLError(code, { extensions: { code } });
}

const validId = (value: unknown) => typeof value === 'string' && value.trim().length > 0 && value.length <= 256;

// Convierte la orden de Compras al tipo PurchaseOrder del GraphQL
function mapOrder(order: PurchaseOrder) {
  return {
    orderId: order.order_id,
    sku: order.offer.sku,
    supplierId: order.offer.supplier_id,
    quantity: order.quantity,
    unitPrice: order.offer.unit_price,
    currency: order.offer.currency,
    leadTimeDays: order.offer.lead_time_days,
    status: order.status,
    revision: order.revision,
    decidedBy: order.decided_by,
  };
}

// Traduce los errores de Compras a códigos que entiende el frontend
function orderError(error: unknown) {
  if (error instanceof NotFoundException) return graphError('ORDER_NOT_FOUND');
  if (error instanceof ConflictException) return graphError('ORDER_ALREADY_DECIDED');
  if (error instanceof ForbiddenException) return graphError('DECISIONS_DISABLED');
  return graphError('UPSTREAM_UNAVAILABLE');
}

@Resolver()
export class GatewayResolver {
  constructor(
    private readonly gateway: Gateway,
    private readonly purchases: PurchasesService,
    private readonly agent: AgentService,
  ) {}

  @Query()
  product(@Args('sku') sku: string) {
    return this.gateway.product(sku);
  }

  @Query()
  sale(@Args('id') id: string) {
    return this.gateway.sale(id);
  }

  @Query()
  inventoryOverview() {
    return this.gateway.inventoryOverview();
  }

  @Query()
  products() {
    return this.gateway.products();
  }

  @Query()
  salesOverview() {
    return this.gateway.salesOverview();
  }

  @Query()
  async purchasesOverview() {
    try {
      const { pending_count, open_order_count, needs } = await this.purchases.overview();
      return {
        pendingCount: pending_count,
        openOrderCount: open_order_count,
        needs: needs.map(({ event_id, sku, occurred_at, status }) => ({
          eventId: event_id, sku, occurredAt: occurred_at, status,
        })),
      };
    } catch {
      throw new GraphQLError('UPSTREAM_UNAVAILABLE', { extensions: { code: 'UPSTREAM_UNAVAILABLE' } });
    }
  }

  @Mutation()
  createSale(@Args('input') input: { saleId: string; sku: string; quantity: number }) {
    return this.gateway.createSale(input);
  }

  // Agente de IA: inicia un análisis de reposición en smartstock-mcp
  @Mutation()
  startReplenishmentAnalysis(@Args('sku') sku: string) {
    return this.agent.start(sku);
  }

  // Agente de IA: consulta el estado y resultado de un análisis
  @Query()
  replenishmentAnalysis(@Args('id') id: string) {
    return this.agent.get(id);
  }

  // Compras: consulta una orden de compra (por ejemplo, el borrador que dejó el agente)
  @Query()
  async purchaseOrder(@Args('id') id: string) {
    if (!validId(id)) throw graphError('INVALID_ARGUMENT');
    try {
      const order = await this.purchases.order(id);
      return order ? mapOrder(order) : null;
    } catch (error) {
      throw orderError(error);
    }
  }

  // Compras: decisión humana sobre un borrador (aprobar o rechazar).
  // El agente de IA nunca llama esta mutación: solo crea borradores.
  @Mutation()
  async decidePurchaseOrder(
    @Args('orderId') orderId: string,
    @Args('decision') decision: 'APPROVE' | 'REJECT',
  ) {
    if (!validId(orderId) || (decision !== 'APPROVE' && decision !== 'REJECT')) {
      throw graphError('INVALID_ARGUMENT');
    }
    try {
      return mapOrder(await this.purchases.decide(orderId, decision));
    } catch (error) {
      throw orderError(error);
    }
  }
}
