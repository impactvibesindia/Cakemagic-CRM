// npm run seed        -> first admin account + starter cake menu (safe to run again)
// npm run demo        -> the above, plus sample leads, customers and orders to explore with
// npm run demo:clear  -> removes only the sample leads, customers and orders
import mongoose from 'mongoose';
import { config } from '../src/config.js';
import { hashPassword } from '../src/lib/security.js';
import { nextOrderNo } from '../src/models/Counter.js';
import { Customer } from '../src/models/Customer.js';
import { Lead } from '../src/models/Lead.js';
import { Order } from '../src/models/Order.js';
import { Category, ensureCategories } from '../src/models/Category.js';
import { Offer } from '../src/models/Offer.js';
import { Product } from '../src/models/Product.js';
import { CATEGORIES, PRODUCTS } from './catalogue.js';
import { ensureSettings } from '../src/models/Setting.js';
import { User } from '../src/models/User.js';

const args = new Set(process.argv.slice(2));

// Coupons the old website advertised. Added switched off: turn them on under Website > Offers.
const OFFERS = [
  { code: 'BERRY20', title: '20% off berry cakes', kind: 'percent', value: 20, maxDiscount: 400, active: false },
  { code: 'BDAYMAGIC', title: '15% off birthday cakes', kind: 'percent', value: 15, maxDiscount: 300, active: false },
  { code: 'DUO300', title: 'Flat ₹300 off', description: 'On orders of ₹1,500 or more', kind: 'flat', value: 300, minOrder: 1500, active: false },
  { code: 'FESTIVE', title: 'Free delivery', kind: 'free-delivery', value: 0, active: false },
];

function at(dayOffset, hour = 12, minute = 0) {
  const d = new Date();
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hour, minute, 0, 0);
  return d;
}

// Date-only fields (birthdays) are stored at midnight UTC.
function birthdayIn(daysFromNow, year) {
  const d = new Date();
  d.setDate(d.getDate() + daysFromNow);
  return new Date(Date.UTC(year, d.getMonth(), d.getDate()));
}

const phone = (n) => `+91 90000 ${String(n).padStart(5, '0')}`;

async function seedBasics() {
  await ensureSettings();

  if ((await User.countDocuments()) === 0) {
    const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    const password = process.env.ADMIN_PASSWORD || '';
    if (!email || password.length < 8 || password === 'change-me') {
      throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (8+ characters) in server/.env, then run the seed again.');
    }
    await User.create({
      name: process.env.ADMIN_NAME || 'Admin',
      email,
      role: 'admin',
      passwordHash: await hashPassword(password),
    });
    console.log(`Created admin login: ${email}`);
  } else {
    console.log('Users already exist - admin not changed.');
  }

  if ((await Product.countDocuments()) === 0) {
    for (const category of CATEGORIES) await Category.updateOne({ key: category.key }, { $setOnInsert: category }, { upsert: true });
    // insertMany skips the hook that sets the price from the sizes, so create one by one.
    for (const product of PRODUCTS) await Product.create(product);
    console.log(`Added ${PRODUCTS.length} cakes in ${CATEGORIES.length} product types to the menu.`);
  } else {
    console.log('Menu already has items - left as it is.');
  }
  await ensureCategories();

  if ((await Offer.countDocuments()) === 0) {
    await Offer.insertMany(OFFERS);
    console.log(`Added ${OFFERS.length} coupons (switched off - turn them on under Website > Offers).`);
  }
}

async function seedDemo() {
  if (await Lead.exists({ isDemo: true })) {
    console.log('Sample data is already there. Run `npm run demo:clear` first to start over.');
    return;
  }
  const admin = await User.findOne({ role: 'admin' });
  const products = await Product.find().lean();
  const byName = (name) => products.find((p) => p.name === name);
  const year = new Date().getFullYear();

  const customerRows = [
    { name: 'Priya Sharma', phone: phone(11), address: '14 Rose Avenue, Bandra West, Mumbai', birthday: birthdayIn(3, 1994), favouriteFlavour: 'Red Velvet', tags: ['VIP'], source: 'instagram' },
    { name: 'Rohan Mehta', phone: phone(12), address: '7 Lake View Road, Pune', anniversary: birthdayIn(9, 2018), favouriteFlavour: 'Chocolate Truffle', source: 'whatsapp' },
    { name: 'Ananya Iyer', phone: phone(13), address: '22 Palm Street, Chennai', eggless: true, favouriteFlavour: 'Rasmalai', tags: ['Eggless'], source: 'facebook', birthday: birthdayIn(40, 1990) },
    { name: 'Kabir Singh', phone: phone(14), address: '3 Green Park, New Delhi', favouriteFlavour: 'Black Forest', source: 'walk-in', birthday: birthdayIn(12, 1988) },
    { name: 'Sneha Patel', phone: phone(15), address: '91 SG Highway, Ahmedabad', eggless: true, tags: ['Eggless', 'Corporate'], source: 'referral' },
    { name: 'Arjun Nair', phone: phone(16), address: '5 MG Road, Bengaluru', favouriteFlavour: 'Butterscotch', source: 'instagram', anniversary: birthdayIn(1, 2015) },
    { name: 'Meera Kapoor', phone: phone(17), address: '18 Hill Road, Mumbai', favouriteFlavour: 'Strawberry', source: 'website' },
    { name: 'Vikram Rao', phone: phone(18), address: '40 Jubilee Hills, Hyderabad', source: 'phone', birthday: birthdayIn(0, 1985) },
  ];
  const customers = await Customer.insertMany(customerRows.map((c) => ({ ...c, isDemo: true })));
  const customer = (name) => customers.find((c) => c.name === name);

  const leadRows = [
    { name: 'Isha Gupta', handle: 'isha.bakes.love', source: 'instagram', status: 'new', occasion: 'birthday', eventDate: at(6), cake: { flavour: 'Red Velvet', weightKg: 1.5, eggless: false, theme: 'Pastel floral, gold "Happy 25th"' }, budget: 2000, message: 'Hi! Saw your red velvet reel 😍 Can I get a 1.5kg one for my sister on Saturday?', followUpAt: at(0, 10) },
    { name: 'Aditya Joshi', phone: phone(21), source: 'whatsapp', status: 'new', occasion: 'anniversary', eventDate: at(4), cake: { flavour: 'Chocolate Truffle', weightKg: 1, eggless: true }, budget: 1200, message: 'Need an eggless truffle cake, heart shape, for our 5th anniversary.', followUpAt: at(0, 12) },
    { name: 'Neha Reddy', phone: phone(22), source: 'facebook', status: 'contacted', occasion: 'baby-shower', eventDate: at(10), cake: { flavour: 'Vanilla', weightKg: 3, tiers: 2, theme: 'Teddy bear, blue and white' }, budget: 5500, message: 'Looking for a 2-tier baby shower cake around 3kg.', followUpAt: at(-1, 16) },
    { name: 'Siddharth Das', handle: 'sid.das', source: 'instagram', status: 'contacted', occasion: 'kids-party', eventDate: at(8), cake: { flavour: 'Chocolate', weightKg: 2, theme: 'Spider-hero theme for a 7 year old' }, budget: 3000, message: 'DM: superhero cake for my son, 2kg?', followUpAt: at(1, 11) },
    { name: 'Pooja Verma', phone: phone(23), source: 'whatsapp', status: 'tasting', occasion: 'wedding', eventDate: at(45), cake: { flavour: 'Red Velvet', weightKg: 8, tiers: 3, theme: 'Ivory and blush roses' }, budget: 18000, message: 'Wedding cake for 150 guests. Can we come for a tasting?', followUpAt: at(2, 17) },
    { name: 'Rahul Khanna', phone: phone(24), source: 'website', status: 'quoted', occasion: 'corporate', eventDate: at(5), cake: { flavour: 'Butterscotch', weightKg: 4, theme: 'Company logo, 10 years celebration' }, budget: 6000, message: 'Corporate anniversary cake with our logo printed.', followUpAt: at(0, 15) },
    { name: 'Tanvi Shah', handle: 'tanvi.shah', source: 'instagram', status: 'quoted', occasion: 'engagement', eventDate: at(14), cake: { flavour: 'Rasmalai', weightKg: 2, eggless: true, theme: 'Rings on top, white and gold' }, budget: 3500, message: 'Do you make eggless rasmalai cake? Engagement on the 15th.', followUpAt: at(3) },
    { name: 'Karthik Menon', phone: phone(25), source: 'facebook', status: 'new', occasion: 'birthday', eventDate: at(2), cake: { flavour: 'Black Forest', weightKg: 1 }, budget: 900, message: 'Black forest 1kg for day after tomorrow, delivery to Indiranagar.' },
    { name: 'Ritu Agarwal', phone: phone(26), source: 'phone', status: 'contacted', occasion: 'festival', eventDate: at(20), cake: { flavour: 'Pistachio', weightKg: 5, eggless: true, theme: 'Diwali hampers with jar cakes' }, budget: 8000, message: 'Called asking for 25 jar cakes for Diwali gifting.' },
    { name: 'Farhan Ali', phone: phone(27), source: 'walk-in', status: 'lost', occasion: 'birthday', cake: { flavour: 'Chocolate Truffle', weightKg: 1 }, budget: 600, lostReason: 'Budget too low' },
    { name: 'Megha Bose', handle: 'meghabose', source: 'instagram', status: 'tasting', occasion: 'birthday', eventDate: at(7), cake: { flavour: 'Strawberry', weightKg: 2, theme: 'Barbie pink with drip' }, budget: 2800, message: 'Love your drip cakes! Can you do a pink barbie one?' },
    { name: 'Varun Malhotra', phone: phone(28), source: 'whatsapp', status: 'new', occasion: 'birthday', eventDate: at(1), cake: { flavour: 'Pineapple', weightKg: 1 }, budget: 800, message: 'Pineapple cake 1kg tomorrow evening? Pickup.', followUpAt: at(0, 9) },
    { name: 'Divya Krishnan', phone: phone(29), source: 'referral', status: 'contacted', occasion: 'anniversary', eventDate: at(11), cake: { flavour: 'Red Velvet', weightKg: 1.5 }, budget: 2000, message: 'Referred by Priya Sharma.' },
    { name: 'Amit Saxena', phone: phone(30), source: 'facebook', status: 'lost', occasion: 'corporate', cake: { flavour: 'Vanilla', weightKg: 6 }, budget: 4000, lostReason: 'Went with another bakery' },
  ];
  const leads = [];
  for (const row of leadRows) {
    const lead = new Lead({ ...row, assignedTo: admin?._id, createdBy: admin?._id, isDemo: true });
    lead.activity.push({ kind: 'system', text: `Lead arrived from ${row.source}`, byName: row.source, at: at(-2, 10) });
    if (row.message) lead.activity.push({ kind: 'message', text: row.message, byName: row.source, at: at(-2, 10, 1) });
    if (row.status !== 'new') lead.activity.push({ kind: 'note', text: 'Shared menu and price list.', by: admin?._id, byName: admin?.name, at: at(-1, 15) });
    leads.push(await lead.save());
  }

  const item = (productName, extra = {}) => {
    const p = byName(productName);
    const weightKg = extra.weightKg ?? (p?.unit === 'kg' ? 1 : undefined);
    const perUnit = p ? (p.unit === 'kg' ? p.price * (weightKg || 1) : p.price) : 0;
    const eggExtra = extra.eggless && p?.unit === 'kg' ? (p.egglessExtra || 0) * (weightKg || 1) : 0;
    return {
      product: p?._id,
      name: p?.name || productName,
      flavour: p?.flavours?.[0],
      weightKg,
      shape: 'round',
      tiers: p?.look?.tiers || 1,
      quantity: 1,
      unitPrice: perUnit + eggExtra,
      ...extra,
    };
  };

  const orderRows = [
    { customer: 'Vikram Rao', items: [item('Chocolate Truffle Cake', { weightKg: 1.5, messageOnCake: 'Happy Birthday Vikram!' })], dueAt: at(0, 18), fulfilment: 'delivery', status: 'preparing', occasion: 'birthday', advance: 600 },
    { customer: 'Priya Sharma', items: [item('Red Velvet Dream', { weightKg: 1, shape: 'heart', messageOnCake: 'Love you Mom' }), item('Red Velvet Cupcakes (6)')], dueAt: at(0, 16, 30), fulfilment: 'pickup', status: 'ready', occasion: 'birthday', advance: 1580 },
    { customer: 'Arjun Nair', items: [item('Butterscotch Crunch', { weightKg: 2, messageOnCake: 'Happy Anniversary' })], dueAt: at(1, 19), fulfilment: 'delivery', deliveryCharge: 100, status: 'preparing', occasion: 'anniversary', advance: 800 },
    { customer: 'Ananya Iyer', items: [item('Rasmalai Fusion', { weightKg: 1, eggless: true, messageOnCake: 'Congratulations Ammu' })], dueAt: at(1, 11), fulfilment: 'pickup', status: 'accepted', occasion: 'other' },
    { customer: 'Sneha Patel', items: [item('Nutella Jar Cake', { quantity: 20, eggless: true })], dueAt: at(2, 10), fulfilment: 'delivery', deliveryCharge: 150, status: 'accepted', occasion: 'corporate', advance: 2000, designNotes: 'Office party - add tags with company logo.' },
    { customer: 'Kabir Singh', items: [item('Black Forest', { weightKg: 1 })], dueAt: at(3, 20), fulfilment: 'delivery', deliveryCharge: 80, status: 'accepted', occasion: 'birthday' },
    { customer: 'Meera Kapoor', items: [item('Unicorn Kids Party', { weightKg: 2, tiers: 2, messageOnCake: 'Happy 5th Birthday Aanya' })], dueAt: at(4, 15), fulfilment: 'delivery', deliveryCharge: 100, status: 'accepted', occasion: 'kids-party', advance: 1500, designNotes: 'Gold horn, pastel mane, name on a fondant plaque.' },
    { customer: 'Rohan Mehta', items: [item('Chocolate Truffle Cake', { weightKg: 1 })], dueAt: at(-1, 19), fulfilment: 'delivery', status: 'delivered', occasion: 'birthday', advance: 900 },
    { customer: 'Priya Sharma', items: [item('Strawberry Bliss', { weightKg: 1 })], dueAt: at(-3, 17), fulfilment: 'pickup', status: 'delivered', occasion: 'other', advance: 850 },
    { customer: 'Kabir Singh', items: [item('Pineapple Delight', { weightKg: 2 })], dueAt: at(-6, 18), fulfilment: 'delivery', status: 'delivered', occasion: 'birthday', advance: 1300 },
    { customer: 'Arjun Nair', items: [item('Blueberry Cheesecake', { weightKg: 1 })], dueAt: at(-9, 13), fulfilment: 'pickup', status: 'delivered', occasion: 'other', advance: 1600 },
    { customer: 'Rohan Mehta', items: [item('Black Forest', { weightKg: 1 })], dueAt: at(-2, 12), fulfilment: 'pickup', status: 'cancelled', occasion: 'birthday' },
  ];

  for (const row of orderRows) {
    const c = customer(row.customer);
    const order = new Order({
      orderNo: await nextOrderNo(),
      customer: c._id,
      customerName: c.name,
      phone: c.phone,
      items: row.items,
      dueAt: row.dueAt,
      fulfilment: row.fulfilment,
      address: row.fulfilment === 'delivery' ? c.address : undefined,
      deliveryCharge: row.deliveryCharge || 0,
      occasion: row.occasion,
      designNotes: row.designNotes,
      status: row.status,
      source: c.source,
      createdBy: admin?._id,
      statusHistory: [{ status: 'accepted', by: admin?._id, byName: admin?.name, at: at(-4, 11) }],
      isDemo: true,
    });
    if (row.status !== 'accepted') order.statusHistory.push({ status: row.status, by: admin?._id, byName: admin?.name });
    if (row.advance) order.payments.push({ amount: row.advance, method: 'upi', note: 'Advance', by: admin?._id, byName: admin?.name });
    await order.save();
  }

  // Link two won leads to their customers so conversion shows up.
  const wonLead = new Lead({
    name: 'Priya Sharma', phone: phone(11), source: 'instagram', status: 'won', occasion: 'birthday',
    cake: { flavour: 'Red Velvet', weightKg: 1 }, customer: customer('Priya Sharma')._id, isDemo: true,
    assignedTo: admin?._id, createdBy: admin?._id,
  });
  wonLead.activity.push({ kind: 'status', text: 'Won - Priya Sharma is now a customer', byName: admin?.name });
  await wonLead.save();

  console.log(`Added sample data: ${customers.length} customers, ${leads.length + 1} leads, ${orderRows.length} orders.`);
}

async function clearDemo() {
  const [leads, customers, orders] = await Promise.all([
    Lead.deleteMany({ isDemo: true }),
    Customer.deleteMany({ isDemo: true }),
    Order.deleteMany({ isDemo: true }),
  ]);
  console.log(`Removed sample data: ${leads.deletedCount} leads, ${customers.deletedCount} customers, ${orders.deletedCount} orders.`);
}

try {
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 8000 });
  if (args.has('--clear-demo')) await clearDemo();
  else {
    await seedBasics();
    if (args.has('--demo')) await seedDemo();
  }
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
