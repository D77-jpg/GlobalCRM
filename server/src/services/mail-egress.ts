import dns from 'node:dns/promises';
import { isIP } from 'node:net';
import { domainToASCII } from 'node:url';
import { publicIpv4 } from './website/public-web';

type MailProtocol = 'smtp' | 'imap' | 'pop3';
const ports: Record<MailProtocol, ReadonlySet<number>> = {
  smtp: new Set([25, 465, 587]),
  imap: new Set([143, 993]),
  pop3: new Set([110, 995]),
};

export class MailEgressError extends Error {
  get code(): string {
    return this.retryable ? 'MAIL_EGRESS_DNS' : 'MAIL_EGRESS_BLOCKED';
  }

  constructor(message: string, readonly retryable = false) { super(message); }
}

function rejected(): MailEgressError {
  return new MailEgressError('个人邮箱仅支持公网服务与标准邮件端口');
}

function normalizeHost(host: string): string {
  const cleanHost = host.trim().replace(/\.$/, '');
  if (isIP(cleanHost)) return cleanHost;
  const ascii = domainToASCII(cleanHost).toLowerCase();
  if (!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(ascii)
    || /\.(?:local|localhost|internal|test|invalid|example|onion)$/.test(ascii)) throw rejected();
  return ascii;
}

export async function resolveMailEndpoint(
  protocol: MailProtocol, inputHost: string, port: number,
): Promise<{ host: string; servername?: string }> {
  if (!ports[protocol].has(port)) throw rejected();
  const hostname = normalizeHost(inputHost);
  if (isIP(hostname)) {
    if (!publicIpv4(hostname)) throw rejected();
    return { host: hostname };
  }
  let timer: NodeJS.Timeout | undefined;
  try {
    const addresses = await Promise.race([
      dns.lookup(hostname, { family: 4, all: true }),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new MailEgressError('解析邮箱服务超时', true)), 4000); timer.unref(); }),
    ]);
    if (!addresses.length || addresses.some(item => !publicIpv4(item.address))) throw rejected();
    return { host: addresses[0].address, servername: hostname };
  } catch (error) {
    if (error instanceof MailEgressError) throw error;
    throw new MailEgressError('暂时无法解析个人邮箱服务', true);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
