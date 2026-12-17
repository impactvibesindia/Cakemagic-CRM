// Shared lists. The client keeps a copy with labels and colours in client/src/lib/constants.js.

export const LEAD_SOURCES = ['instagram', 'facebook', 'whatsapp', 'website', 'walk-in', 'phone', 'ivr', 'google', 'referral'];

export const LEAD_STATUSES = ['new', 'contacted', 'tasting', 'quoted', 'won', 'lost'];
export const OPEN_LEAD_STATUSES = ['new', 'contacted', 'tasting', 'quoted'];

export const OCCASIONS = [
  'birthday',
  'wedding',
  'anniversary',
  'engagement',
  'baby-shower',
  'kids-party',
  'corporate',
  'festival',
  'other',
];
export const OCCASION_LABELS = { birthday: 'Birthday', wedding: 'Wedding', anniversary: 'Anniversary', engagement: 'Engagement', 'baby-shower': 'Baby Shower', 'kids-party': 'Kids Party', corporate: 'Corporate Event', festival: 'Festival', other: 'Other Occasion' };

// placed = new website order waiting for the bakery to accept it.
export const ORDER_STATUSES = ['placed', 'accepted', 'preparing', 'ready', 'delivered', 'cancelled'];

// Older status names and what they became, for orders saved before the change.
export const OLD_ORDER_STATUSES = {
  confirmed: 'accepted',
  baking: 'preparing',
  decorating: 'preparing',
  'out-for-delivery': 'ready',
};

export const CAKE_SHAPES = ['round', 'square', 'heart', 'rectangle', 'tiered', 'number', 'alphabet', 'custom'];

export const PAYMENT_METHODS = ['cash', 'upi', 'card', 'bank', 'other'];

// Starter product types. Admins add, rename and remove types on the Website page;
// these names are only used to label older menu items that have no type record yet.
export const DEFAULT_CATEGORY_NAMES = {
  birthday: 'Birthday',
  wedding: 'Wedding',
  anniversary: 'Anniversary',
  kids: 'Kids',
  cupcakes: 'Cupcakes',
  cheesecake: 'Cheesecake',
  pastry: 'Pastry',
  'jar-cake': 'Jar cake',
  'dessert-box': 'Dessert box',
  custom: 'Custom',
};

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const OFFER_KINDS = ['percent', 'flat', 'free-delivery'];

export const PRICE_UNITS = ['kg', 'piece', 'box'];

export const TOPPERS = ['cherry', 'strawberry', 'candles', 'flower', 'sprinkles', 'none'];

export const ROLES = ['admin', 'staff'];

// ---------------------------------------------------------------------------
// WhatsApp bot (Vera), quotations, production and delivery
// ---------------------------------------------------------------------------

// What staff do. An empty list keeps the access everyone had before jobs existed.
export const JOBS = ['sales', 'sales-manager', 'orders', 'chef', 'delivery', 'store-manager', 'support'];

// Teams a customer can ask for on WhatsApp, and the jobs that look after each.
export const DEPARTMENTS = {
  sales: { label: 'Sales and Pricing', jobs: ['sales'] },
  orders: { label: 'Order Modification', jobs: ['orders', 'store-manager'] },
  delivery: { label: 'Delivery Enquiry', jobs: ['delivery', 'orders'] },
  complaints: { label: 'Complaints and Feedback', jobs: ['store-manager'] },
  bulk: { label: 'Bulk and Corporate Orders', jobs: ['sales-manager', 'sales'] },
  other: { label: 'Other Assistance', jobs: ['support', 'orders'] },
};

export const PRIORITIES = ['low', 'normal', 'high', 'urgent'];
export const ORDER_TYPES = { catalogue: 'Catalogue Cake', custom: 'Customised Cake' };

// The finer step a WhatsApp lead is on, and the pipeline column it sits in. The columns are the
// CRM's own; an admin can change which column a step uses (Settings > WhatsApp bot).
export const LEAD_STAGES = {
  new: { label: 'New Lead', status: 'new' },
  in_progress: { label: 'Enquiry In Progress', status: 'contacted' },
  qualified: { label: 'Qualified Lead', status: 'contacted' },
  awaiting_salesperson: { label: 'Awaiting Salesperson', status: 'contacted' },
  consulting: { label: 'With Salesperson', status: 'tasting' },
  quotation_sent: { label: 'Quotation Sent', status: 'quoted' },
  follow_up: { label: 'Follow-up Required', status: 'quoted' },
  awaiting_payment: { label: 'Awaiting Payment', status: 'quoted' },
  converted: { label: 'Converted', status: 'won' },
  lost: { label: 'Lost Lead', status: 'lost' },
};

// Where an order is in the kitchen, at the counter or on the road, with the board column it sits in.
export const ORDER_STAGES = {
  confirmed: { label: 'Confirmed', status: 'accepted' },
  chef_assigned: { label: 'Chef assigned', status: 'accepted' },
  in_preparation: { label: 'In preparation', status: 'preparing' },
  decoration: { label: 'Decoration', status: 'preparing' },
  quality_check: { label: 'Quality check', status: 'preparing' },
  rework: { label: 'Correction', status: 'preparing' },
  packing: { label: 'Packing', status: 'preparing' },
  ready: { label: 'Ready', status: 'ready' },
  out_for_delivery: { label: 'Out for delivery', status: 'ready' },
  arrived: { label: 'Customer or address reached', status: 'ready' },
  completed: { label: 'Completed', status: 'delivered' },
};

export const PAYMENT_PURPOSES = { advance: 'Advance', full: 'Full payment', balance: 'Balance', website: 'Website order' };
export const RATINGS = { excellent: 'Excellent', good: 'Good', average: 'Average', poor: 'Poor' };
