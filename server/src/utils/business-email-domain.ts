const publicDomains = new Set(['gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.jp', 'hotmail.com', 'outlook.com',
  'qq.com', '163.com', '126.com', 'foxmail.com', 'aol.com', 'icloud.com', 'me.com', 'live.com', 'msn.com',
  'proton.me', 'protonmail.com', 'mail.com', 'gmx.com', 'yandex.com', 'web.de']);

export function businessEmailDomain(email?: string | null): string {
  const domain = email?.trim().toLowerCase().split('@')[1] ?? '';
  return publicDomains.has(domain) ? '' : domain;
}
