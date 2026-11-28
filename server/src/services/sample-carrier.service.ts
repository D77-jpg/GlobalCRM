import { z } from 'zod';
import type { SampleShipment } from '../models/SampleOrder';

const carrierCodes = { dhl: 100001, fedex: 100003, ups: 100002 };
const baseUrl = 'https://api.17track.net/track/v2.4/';
const providerEvent = z.object({
  time_utc: z.iso.datetime().nullish(),
  sub_status: z.string().nullish(),
});
const carrierResponse = z.object({
  code: z.number(),
  data: z.object({
    accepted: z.array(z.object({
      number: z.string(), carrier: z.coerce.number(),
      track_info: z.object({
        latest_status: z.object({ status: z.string() }).nullish(),
        latest_event: providerEvent.nullish(),
        tracking: z.object({
          providers: z.array(z.object({ events: z.array(providerEvent).nullish() })).nullish(),
        }).nullish(),
      }).nullish(),
    })),
    rejected: z.array(z.object({ number: z.string(), error: z.object({ code: z.number() }) })),
  }),
});

const inTransit = new Set(['InTransit', 'OutForDelivery', 'AvailableForPickup']);
const exception = new Set(['DeliveryFailure', 'Exception', 'Expired']);

export function createSampleCarrierLookup(token: string, http: typeof fetch = fetch) {
  return async ({ carrier, trackingNumber }: Pick<SampleShipment, 'carrier' | 'trackingNumber'>) => {
    const code = carrierCodes[carrier];
    const request = async (operation: 'gettrackinfo' | 'register') => {
      const response = await http(baseUrl + operation, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(6000),
        headers: { 'content-type': 'application/json', '17token': token },
        body: JSON.stringify([{ number: trackingNumber, carrier: code }]),
      });
      if (!response.ok) throw new Error('Sample carrier HTTP request failed');
      const value = carrierResponse.safeParse(await response.json());
      if (!value.success || value.data.code !== 0) throw new Error('Sample carrier rejected request');
      return value.data.data;
    };
    const matches = (row: { number: string; carrier: number }) => row.number === trackingNumber && row.carrier === code;
    const data = await request('gettrackinfo');
    const tracked = data.accepted.find(matches);
    if (!tracked) {
      const rejection = data.rejected.find(row => row.number === trackingNumber)?.error.code;
      if (rejection !== -18019902) throw new Error('Sample carrier did not return the requested parcel');
      const registered = await request('register');
      if (!registered.accepted.some(matches) &&
          !registered.rejected.some(row => row.number === trackingNumber && row.error.code === -18019901)) {
        throw new Error('Sample carrier registration failed');
      }
      return null;
    }
    const info = tracked.track_info;
    const latest = info?.latest_status?.status;
    if (!latest) return null;
    const status: Exclude<SampleShipment['status'], 'shipped'> | null = latest === 'Delivered' ? 'delivered'
      : inTransit.has(latest) ? 'in_transit'
      : exception.has(latest) ? 'exception'
      : null;
    if (!status) return null;
    const deliveredAt = info?.tracking?.providers?.flatMap(provider => provider.events ?? [])
      .filter(event => event.sub_status === 'Delivered_Other' && event.time_utc)
      .map(event => event.time_utc!).sort()[0];
    const eventAt = status === 'delivered' ? deliveredAt : info?.latest_event?.time_utc;
    return eventAt ? { trackingNumber, status, eventAt } : null;
  };
}
