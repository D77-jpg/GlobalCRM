import { Customer, CustomerWorkbenchItem, Project } from '../models';
import { TradeShipment } from '../models/TradeShipment';
import { runWithTenant } from '../models/tenant-context';

export async function runTradeShipmentJobs(now = new Date()) {
  const due = await TradeShipment.find({ restockDueAt: { $lte: now }, restockTaskId: { $exists: false } })
    .sort({ restockDueAt: 1, _id: 1 }).select('organizationId projectId').limit(25).lean();
  for (const row of due) {
    const scope = { organizationId: row.organizationId, projectId: row.projectId };
    await runWithTenant({ organizationId: String(scope.organizationId), source: 'shipment-restock' }, () =>
      TradeShipment.db.transaction(async session => {
        const order = await TradeShipment.findOne({ ...scope, _id: row._id,
          restockDueAt: { $lte: now }, restockTaskId: { $exists: false },
        }).session(session);
        if (!order) return;
        const project = await Project.exists({ _id: scope.projectId, organizationId: scope.organizationId, status: 'active' }).session(session);
        const customer = await Customer.exists({ ...scope, _id: order.accountId }).session(session);
        if (!project || !customer) {
          order.restockDueAt = undefined;
          await order.save({ session });
          return;
        }
        const [item] = await CustomerWorkbenchItem.create([{
          ...scope, customerId: order.accountId, kind: 'internal_task', status: 'open', ownerRole: 'Sales',
          title: '联系客户核对补货计划', dueAt: order.restockDueAt, sourceAnalysisId: 'shipment-restock:' + order.id,
          resultNote: '预计补货日期 ' + order.restockExpectedAt?.toISOString().slice(0, 10),
        }], { session });
        order.restockTaskId = item._id;
        await order.save({ session });
      }),
    );
  }
}
