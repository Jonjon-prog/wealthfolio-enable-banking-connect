import { searching } from './search';

export function filterAspsps<T extends { name: string }>(aspsps: T[], query: string): T[] {
  const matches = searching(query);
  return aspsps.filter((a) => matches(a.name));
}
