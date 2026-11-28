import mongoose from 'mongoose';
import { Customer } from '../models';
import { MailMessage } from '../models/MailMessage';
import type { AuthUser } from '../types/express';
import { ApiError } from '../utils/ApiError';
import { isReadOnly, projectScope } from '../utils/access';
import { createCustomerSchema } from '../validators/customer.validator';
import { createCustomer } from './customer.service';

export async function claimPersonalMailCustomer(id: string, actor: AuthUser): Promise<{ id: string; customerId: string }> {
  if (isReadOnly(actor)) throw ApiError.notFound();
  const scope = { _id: id, ...projectScope(actor), mailboxUserId: actor.id, deleted: { $ne: true } };
  const existing = await MailMessage.findOne(scope).select('_id');
  if (!existing) throw ApiError.notFound('邮件不存在或无权访问');
  const hello = await mongoose.connection.db!.admin().command({ hello: 1 });
  if (!hello.setName && hello.msg !== 'isdbgrid') {
    throw ApiError.conflict('当前数据库无法原子建档，请先建立客户，再关联至此邮件');
  }

  try {
    return await mongoose.connection.transaction(async session => {
      const mail = await MailMessage.findOne(scope).select('customerId from fromName sentAt').session(session);
      if (!mail) throw ApiError.notFound('邮件不存在或无权访问');
      if (mail.customerId) {
        if (!await Customer.exists({ _id: mail.customerId, ...projectScope(actor), ownerId: actor.id }).session(session)) {
          throw ApiError.notFound('关联客户不存在或无权访问');
        }
        return { id, customerId: String(mail.customerId) };
      }

      const input = createCustomerSchema.safeParse({
        name: (mail.fromName?.trim() || mail.from).slice(0, 120),
        email: mail.from,
      });
      if (!input.success || !input.data.email) throw ApiError.badRequest('发件人邮箱无效，请手动关联已有客户');
      const customer = await createCustomer(input.data, actor, {
        session, source: 'mail', ownerId: actor.id, lastContactAt: mail.sentAt, status: 'replied',
      });
      const linked = await MailMessage.updateOne({ ...scope, customerId: null }, {
        $set: { customerId: customer.id },
      }, { session });
      if (!linked.modifiedCount) throw ApiError.conflict('来信归属已变化，请刷新后重试');
      return { id, customerId: customer.id };
    });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) throw ApiError.conflict('邮箱已有客户，请选择已有客户进行关联');
    throw error;
  }
}
