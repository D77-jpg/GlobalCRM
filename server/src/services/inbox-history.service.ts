import { Quotation } from '../models';
import type { AuthUser } from '../types/express';
import { requireProjectId } from '../utils/access';
import { getCustomerByIdOrThrow } from './customer.service';

interface HistoryReference {
  id: string;
  quotationNo: string;
  version: number;
  items: { product: string; qty: number }[];
}

/** Cached evidence is a locator, never authority. Do not silently replace an old
 * accepted quotation with newer specifications or a different customer's data. */
export async function revalidateInboundHistory(references: HistoryReference[], customerId: string, actor: AuthUser): Promise<HistoryReference[]> {
  if (!customerId || !references?.length) return [];
  const customer = await getCustomerByIdOrThrow(customerId, actor);
  if (customer.archivedAt) return [];
  const quoted = await Quotation.find({ _id: { $in: references.map(reference => reference.id) },
    organizationId: actor.organizationId, projectId: requireProjectId(actor), customerId, status: 'accepted',
  }).select('quotationNo version items.productName items.quantity').lean();
  return references.flatMap(reference => {
    const current = quoted.find(row => String(row._id) === reference.id && row.quotationNo === reference.quotationNo &&
      Number(row.version ?? 1) === reference.version);
    if (!current) return [];
    const items = reference.items.filter(item => current.items.some(line => line.productName === item.product && line.quantity === item.qty));
    return items.length ? [{ ...reference, items }] : [];
  });
}
