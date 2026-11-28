import type { ProductCarton } from '../models/Product';

const containerVolumes = [
  { code: '20GP', usableCbm: 28 },
  { code: '40GP', usableCbm: 58 },
  { code: '40HQ', usableCbm: 68 },
] as const;

function rounded(value: number) {
  return Math.round(value * 1_000_000) / 1_000_000;
}

export function estimateCartonLoading(carton: ProductCarton, quantity: number) {
  const { lengthCm, widthCm, heightCm, pcsPerCarton, grossKg, netKg } = carton;
  const count = Math.ceil(quantity / pcsPerCarton);
  const cbmPerCarton = lengthCm * widthCm * heightCm / 1_000_000;
  const totalNetKg = quantity / pcsPerCarton * netKg;
  const totalGrossKg = totalNetKg + count * (grossKg - netKg);
  return {
    quantity,
    cartons: count,
    partialCartonPieces: quantity % pcsPerCarton,
    cbm: rounded(count * cbmPerCarton),
    grossKg: rounded(totalGrossKg),
    netKg: rounded(totalNetKg),
    containers: containerVolumes.map(({ code, usableCbm }) => {
      const cartonsByVolume = Math.floor(usableCbm / cbmPerCarton + 1e-9);
      return {
        code, usableCbm, cartonsByVolume,
        remainingCartons: Math.max(0, cartonsByVolume - count),
        excessCartons: Math.max(0, count - cartonsByVolume),
      };
    }),
  };
}
