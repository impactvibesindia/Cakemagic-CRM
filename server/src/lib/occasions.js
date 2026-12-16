import { startOfDay } from './http.js';

const DAY = 24 * 60 * 60 * 1000;

// Birthdays and anniversaries are saved as dates at midnight UTC, so read the UTC month and day.
function nextOccurrence(date, today) {
  if (!date) return null;
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return null;
  let next = new Date(today.getFullYear(), d.getUTCMonth(), d.getUTCDate());
  if (next < today) next = new Date(today.getFullYear() + 1, d.getUTCMonth(), d.getUTCDate());
  return next;
}

// The soonest birthday or anniversary for a customer, with how many days away it is.
export function nextOccasion(customer, now = new Date()) {
  const today = startOfDay(now);
  const options = [];
  const birthday = nextOccurrence(customer.birthday, today);
  if (birthday) options.push({ type: 'birthday', date: birthday });
  const anniversary = nextOccurrence(customer.anniversary, today);
  if (anniversary) options.push({ type: 'anniversary', date: anniversary });
  if (!options.length) return null;
  options.sort((a, b) => a.date - b.date);
  const soonest = options[0];
  return { ...soonest, inDays: Math.round((soonest.date - today) / DAY) };
}
