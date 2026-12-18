import { addDays } from './format.js';

export const EMPTY_ORDER_FILTERS = { status: '', payment: '', from: '', to: '' };

export function orderListParams(search, filters = EMPTY_ORDER_FILTERS) {
  return {
    q: search,
    status: filters.status,
    payment: filters.payment,
    from: filters.from ? new Date(`${filters.from}T00:00`).toISOString() : '',
    // Include the full last day, using local calendar dates rather than 24-hour arithmetic.
    to: filters.to ? addDays(new Date(`${filters.to}T00:00`), 1).toISOString() : '',
  };
}
