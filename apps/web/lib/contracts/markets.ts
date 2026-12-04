// Which contract markets a guest's nationality (ISO alpha-2) may book.
import type { Market } from './schema';

const SOUTH_ASIA = ['IN', 'PK', 'BD', 'LK', 'NP', 'BT', 'MV', 'AF'];
const SEA = ['TH', 'MY', 'SG', 'ID', 'PH', 'VN', 'KH', 'LA', 'MM', 'BN', 'TL'];
const EAST_ASIA = ['CN', 'JP', 'KR', 'TW', 'HK', 'MO', 'MN'];
const GCC = ['AE', 'SA', 'QA', 'OM', 'BH', 'KW'];
const ME = [...GCC, 'JO', 'LB', 'IQ', 'IR', 'YE', 'SY', 'PS', 'IL', 'EG'];
const RU_CIS = ['RU', 'BY', 'KZ', 'UZ', 'KG', 'TJ', 'TM', 'AZ', 'AM', 'GE', 'MD', 'UA'];
const EU = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE'];

export function marketsFor(nationality = 'IN'): Set<Market> {
  const n = nationality.toUpperCase();
  const out = new Set<Market>(['ALL']);
  if (n === 'IN') out.add('IN');
  if (n === 'CN') out.add('CN');
  if (n === 'TR') out.add('TR');
  if (SOUTH_ASIA.includes(n)) { out.add('SOUTH_ASIA'); out.add('ASIA'); }
  if (SEA.includes(n)) { out.add('SEA'); out.add('ASIA'); }
  if (EAST_ASIA.includes(n)) out.add('ASIA');
  if (GCC.includes(n)) out.add('GCC');
  if (ME.includes(n)) out.add('ME');
  if (RU_CIS.includes(n)) out.add('RU_CIS');
  if (EU.includes(n)) out.add('EU');
  return out;
}

/** Can a guest of this nationality book this contract? OTHER never matches automatically. */
export const marketAllows = (contractMarkets: readonly Market[], nationality?: string) => {
  const mine = marketsFor(nationality);
  return contractMarkets.some((m) => mine.has(m));
};
