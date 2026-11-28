import type { OmnichannelType } from '../models/ChannelConversation';

const labels: Record<OmnichannelType, string> = {
  whatsapp: 'WhatsApp', alibaba: 'Alibaba', instagram: 'Instagram',
  trademanager: 'TradeManager', wechat: '微信', web_chat: '在线客服',
};

export function channelFollowUpContent(channel: OmnichannelType, direction: 'inbound' | 'outbound', text: string): string {
  return `[${labels[channel]} ${direction === 'inbound' ? '客户来信' : '我方回复'}] ${text.slice(0, 380)}`;
}
