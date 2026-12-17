// Labels and colours for the lists the server accepts (server/src/constants.js).

export const SOURCES = {
  instagram: {
    label: 'Instagram',
    color: '#d62976',
    gradient: 'radial-gradient(circle at 30% 107%, #fdf497 0%, #fdf497 5%, #fd5949 45%, #d6249f 60%, #285aeb 90%)',
    handleLabel: 'Instagram username',
    profile: (h) => `https://instagram.com/${encodeURIComponent(h)}`,
  },
  facebook: {
    label: 'Facebook',
    color: '#1877f2',
    gradient: '#1877f2',
    handleLabel: 'Facebook profile name',
    profile: (h) => `https://facebook.com/${encodeURIComponent(h)}`,
  },
  whatsapp: { label: 'WhatsApp', color: '#1fa855', gradient: '#25d366' },
  website: { label: 'Website', color: '#4f46e5', gradient: '#4f46e5' },
  'walk-in': { label: 'Walk-in', color: '#c2410c', gradient: '#ea580c' },
  phone: { label: 'Phone call', color: '#0e7490', gradient: '#0891b2' },
  ivr: { label: 'IVR call', color: '#0f766e', gradient: '#0d9488' },
  google: { label: 'Google', color: '#1a73e8', gradient: '#1a73e8' },
  referral: { label: 'Referral', color: '#7e22ce', gradient: '#9333ea' },
};
export const SOURCE_KEYS = Object.keys(SOURCES);

export const LEAD_STATUSES = [
  { key: 'new', label: 'New', color: '#2563eb' },
  { key: 'contacted', label: 'Contacted', color: '#0891b2' },
  { key: 'tasting', label: 'Tasting / design', color: '#7c3aed' },
  { key: 'quoted', label: 'Quoted', color: '#d97706' },
  { key: 'won', label: 'Won', color: '#16a34a' },
  { key: 'lost', label: 'Lost', color: '#78716c' },
];
export const LEAD_STATUS = Object.fromEntries(LEAD_STATUSES.map((s) => [s.key, s]));
// The finer step a WhatsApp lead is on, with the column it sits in unless the admin changed it.
export const LEAD_STAGES = {
  new: { label: 'New lead', status: 'new' },
  in_progress: { label: 'Enquiry in progress', status: 'contacted' },
  qualified: { label: 'Qualified', status: 'contacted' },
  awaiting_salesperson: { label: 'Needs a salesperson', status: 'contacted' },
  consulting: { label: 'With salesperson', status: 'tasting' },
  quotation_sent: { label: 'Quotation sent', status: 'quoted' },
  follow_up: { label: 'Follow-up needed', status: 'quoted' },
  awaiting_payment: { label: 'Awaiting payment', status: 'quoted' },
  converted: { label: 'Converted', status: 'won' },
  lost: { label: 'Lost', status: 'lost' },
};
export const PRIORITIES = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' };
export const ORDER_TYPES = { catalogue: 'Catalogue cake', custom: 'Customised cake' };
export const LEAD_PAYMENT = {
  awaiting: { label: 'Awaiting', color: '#b45309' },
  pending: { label: 'Asked', color: '#b45309' },
  failed: { label: 'Failed', color: '#c0262d' },
  partial: { label: 'Advance paid', color: '#0891b2' },
  paid: { label: 'Paid', color: '#15803d' },
};
export const QUOTE_STATUS = {
  draft: { label: 'Draft', color: '#78716c' },
  generated: { label: 'Being sent', color: '#0891b2' },
  sent: { label: 'Sent', color: '#2563eb' },
  accepted: { label: 'Accepted', color: '#15803d' },
  changes: { label: 'Changes wanted', color: '#b45309' },
  declined: { label: 'Declined', color: '#c0262d' },
  expired: { label: 'Ran out', color: '#78716c' },
};
export const PAYMENT_PURPOSES = { advance: 'Advance', full: 'Full payment', balance: 'Balance', website: 'Website order' };
export const REQUEST_STATUS = {
  pending: { label: 'Waiting', color: '#b45309' },
  paid: { label: 'Received', color: '#15803d' },
  failed: { label: 'Failed', color: '#c0262d' },
  expired: { label: 'Link ran out', color: '#78716c' },
  cancelled: { label: 'Cancelled', color: '#78716c' },
};
export const RATINGS = {
  excellent: { label: 'Excellent', color: '#15803d' },
  good: { label: 'Good', color: '#0891b2' },
  average: { label: 'Average', color: '#b45309' },
  poor: { label: 'Poor', color: '#c0262d' },
};

// What people do. Someone without a job may do everything a team member could before jobs existed.
export const JOBS = {
  sales: 'Sales',
  'sales-manager': 'Sales manager',
  orders: 'Orders desk',
  chef: 'Chef',
  delivery: 'Delivery',
  'store-manager': 'Store manager',
  support: 'Support',
};
export const canDo = (user, jobs) => user.role === 'admin' || !user.jobs?.length || user.jobs.some((job) => jobs.includes(job));

// Where an order is in the kitchen, at the counter or on the road.
export const ORDER_STAGES = {
  confirmed: { label: 'Confirmed', short: 'Confirmed', color: '#2563eb' },
  chef_assigned: { label: 'Chef assigned', short: 'Chef', color: '#2563eb' },
  in_preparation: { label: 'In preparation', short: 'Preparing', color: '#d97706' },
  decoration: { label: 'Decoration', short: 'Decoration', color: '#d97706' },
  quality_check: { label: 'Quality check', short: 'Quality', color: '#7c3aed' },
  rework: { label: 'Correction', short: 'Correction', color: '#c0262d' },
  packing: { label: 'Packing', short: 'Packing', color: '#0891b2' },
  ready: { label: 'Ready', short: 'Ready', color: '#0891b2' },
  out_for_delivery: { label: 'Out for delivery', short: 'On the way', color: '#0e7490' },
  arrived: { label: 'Arrived', short: 'Arrived', color: '#0e7490' },
  completed: { label: 'Completed', short: 'Done', color: '#15803d' },
};
export const orderStage = (order) => order.status !== 'cancelled' && (order.stage || { accepted: 'confirmed', preparing: 'in_preparation', ready: 'ready', delivered: 'completed' }[order.status]);

export const OPEN_LEAD = ['new', 'contacted', 'tasting', 'quoted'];

// "placed" is a new website order that nobody has accepted yet.
export const ORDER_STATUSES = [
  { key: 'placed', label: 'New', icon: 'bell', color: '#dc2626', next: 'Accept order' },
  { key: 'accepted', label: 'Accepted', icon: 'receipt', color: '#2563eb', next: 'Start preparing' },
  { key: 'preparing', label: 'Preparing', icon: 'oven', color: '#d97706', next: 'Mark ready' },
  { key: 'ready', label: 'Ready', icon: 'box', color: '#0891b2', next: 'Mark delivered' },
  { key: 'delivered', label: 'Delivered', icon: 'checkCircle', color: '#16a34a' },
  { key: 'cancelled', label: 'Cancelled', icon: 'xCircle', color: '#78716c' },
];
export const ORDER_STATUS = Object.fromEntries(ORDER_STATUSES.map((s) => [s.key, s]));
export const ACTIVE_ORDER = ['placed', 'accepted', 'preparing', 'ready'];

export function orderFlow() {
  return ['accepted', 'preparing', 'ready', 'delivered'];
}

// The next step: New -> Accepted -> Preparing -> Ready -> Delivered.
export function nextOrderStatus(order) {
  if (order.status === 'placed') return 'accepted';
  const flow = orderFlow(order);
  const index = flow.indexOf(order.status);
  return index >= 0 && index < flow.length - 1 ? flow[index + 1] : null;
}

export function orderStepLabel(order, statusKey) {
  const pickup = order?.fulfilment === 'pickup';
  if (statusKey === 'ready') return pickup ? 'Ready for pickup' : 'Ready for delivery';
  if (statusKey === 'delivered' && pickup) return 'Picked up';
  return ORDER_STATUS[statusKey]?.label || statusKey;
}

// Button text for moving an order on.
export function nextStepAction(order) {
  if (order.status === 'ready') return order.fulfilment === 'pickup' ? 'Mark picked up' : 'Mark delivered';
  return ORDER_STATUS[order.status]?.next || '';
}

export const OCCASIONS = {
  birthday: 'Birthday',
  wedding: 'Wedding',
  anniversary: 'Anniversary',
  engagement: 'Engagement',
  'baby-shower': 'Baby shower',
  'kids-party': 'Kids party',
  corporate: 'Corporate',
  festival: 'Festival',
  other: 'Other',
};

export const SHAPES = {
  round: 'Round',
  square: 'Square',
  heart: 'Heart',
  rectangle: 'Rectangle',
  tiered: 'Tiered',
  number: 'Number',
  alphabet: 'Alphabet',
  custom: 'Custom shape',
};

export const PAYMENT_METHODS = { upi: 'UPI', cash: 'Cash', card: 'Card', bank: 'Bank transfer', other: 'Other' };

export const PAYMENT_STATUS = {
  unpaid: { label: 'Unpaid', color: '#c0262d' },
  partial: { label: 'Part paid', color: '#b45309' },
  paid: { label: 'Paid', color: '#15803d' },
};

// Product types are managed by admins (Website > Product types) and come from /api/categories.


export const PRICE_UNITS = { kg: 'per kg', piece: 'per piece', box: 'per box' };

export const OFFER_KINDS = {
  percent: { label: '% off', hint: 'A percentage off the cake total' },
  flat: { label: '₹ off', hint: 'A fixed amount off the cake total' },
  'free-delivery': { label: 'Free delivery', hint: 'Removes the delivery fee' },
};
