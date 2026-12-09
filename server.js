require('dotenv').config();

const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const os = require('os');
const session = require('express-session');
const bcrypt = require('bcrypt');
const QRCode = require('qrcode');

const { Product, Admin, User, Adoption, Notification, Order, Payment, Emergency, PetTag } = require('./models');
const { isSmtpConfigured, isTwilioConfigured, sendEmailNotification, notifyAdoptionEvent, notifyEmergencyEvent } = require('./notify');

const app = express();
const PORT = Number(process.env.PORT || 4000);
const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/petpulse';
const TOKEN_SECRET = process.env.SESSION_SECRET || 'petcare_secret';

/* ================= MIDDLEWARE ================= */

app.use(cors({
  origin: true,
  credentials: true,
  allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use(session({
  name: 'petcare_sid',
  secret: TOKEN_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: false,
    sameSite: 'lax'
  }
}));

/* ================= FILE PATHS ================= */

const PUBLIC_DIR = path.join(__dirname, 'public');
const UPLOAD_DIR = path.join(PUBLIC_DIR, 'uploads');
const ADOPT_FILE = path.join(__dirname, 'adoptions.json');
const ORDERS_FILE = path.join(__dirname, 'orders.json');
const PRODUCTS_FILE = path.join(__dirname, 'products.json');

if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

/* ================= UPLOAD ================= */

const storage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, UPLOAD_DIR),
  filename: (_, file, cb) => cb(null, Date.now() + path.extname(file.originalname))
});
const upload = multer({ storage });

/* ================= AUTH ================= */

function signToken(payload) {
  const data = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + 7 * 24 * 60 * 60 * 1000 })).toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [data, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(data).digest('base64url');
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (!payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

function getBearerPayload(req) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  return verifyToken(authHeader.slice(7).trim());
}

function getAdminFromRequest(req) {
  if (req.session && req.session.admin) return req.session.admin;
  const payload = getBearerPayload(req);
  if (payload && payload.role === 'admin') {
    return { id: payload.id, username: payload.username };
  }
  return null;
}

function getUserFromRequest(req) {
  if (req.session && req.session.user) return req.session.user;
  const payload = getBearerPayload(req);
  if (payload && payload.role === 'user') {
    return { id: payload.id, name: payload.name, email: payload.email, phone: payload.phone, address: payload.address };
  }
  return null;
}

function requireAdmin(req, res, next) {
  const admin = getAdminFromRequest(req);
  if (admin) {
    req.adminUser = admin;
    return next();
  }
  return res.status(401).json({ error: 'Unauthorized' });
}

function requireUser(req, res, next) {
  const user = getUserFromRequest(req);
  if (user) {
    req.currentUser = user;
    return next();
  }
  return res.status(401).json({ error: 'Please login first' });
}

/* ================= SEED HELPER ================= */

async function seedCollectionFromFile(Model, filePath) {
  if (!fs.existsSync(filePath)) return;
  if ((await Model.countDocuments()) > 0) return;

  const items = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (Array.isArray(items) && items.length > 0) {
    await Model.insertMany(items);
  }
}

function escapeRegex(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseBoolFlag(val) {
  return val === true || val === 'true' || val === '1' || val === 'yes' || val === 'on';
}

function pickPetSource(doc = {}) {
  return {
    shelter_name: String(doc.shelter_name || '').trim(),
    rescue_origin: String(doc.rescue_origin || '').trim(),
    rescued_through: String(doc.rescued_through || '').trim(),
    intake_channel: String(doc.intake_channel || '').trim(),
    intake_date: String(doc.intake_date || '').trim(),
    govt_verified: Boolean(doc.govt_verified),
    govt_authority: String(doc.govt_authority || '').trim(),
    govt_reg_no: String(doc.govt_reg_no || '').trim(),
    health_microchip: String(doc.health_microchip || '').trim()
  };
}

async function resolvePetProvenance({ pet_id, pet_name }) {
  let pet = null;
  if (pet_id !== undefined && pet_id !== null && String(pet_id).trim() !== '') {
    const query = mongoose.isValidObjectId(pet_id) ? { _id: pet_id } : { id: Number(pet_id) };
    if (mongoose.isValidObjectId(pet_id) || !Number.isNaN(Number(pet_id))) {
      pet = await Product.findOne(query).lean();
    }
  }
  if (!pet && pet_name && String(pet_name).trim()) {
    const clean = String(pet_name).trim();
    pet = await Product.findOne({ type: 'pet', name: new RegExp(`^${escapeRegex(clean)}$`, 'i') }).lean();
    if (!pet) {
      pet = await Product.findOne({ type: 'pet', name: new RegExp(escapeRegex(clean), 'i') }).lean();
    }
  }
  if (pet) {
    return {
      petId: pet.id ?? pet._id.toString(),
      petName: pet.name,
      pet_source: pickPetSource(pet)
    };
  }
  return {
    petId: pet_id ?? null,
    petName: String(pet_name || '').trim(),
    pet_source: {
      shelter_name: 'Community Foster / Custom Inquiry',
      rescue_origin: 'Custom User Request (Unlisted Shelter)',
      rescued_through: 'Direct Applicant Inquiry',
      intake_channel: 'Custom Adoption Request',
      intake_date: new Date().toISOString().slice(0, 10),
      govt_verified: false,
      govt_authority: 'Not Govt Verified (Custom / Unlisted Pet — Verification Pending)',
      govt_reg_no: '',
      health_microchip: 'Vet Check to be completed before handover'
    }
  };
}

async function seedInitialData() {
  await seedCollectionFromFile(Product, PRODUCTS_FILE);
  await seedCollectionFromFile(Adoption, ADOPT_FILE);
  await seedCollectionFromFile(Order, ORDERS_FILE);

  // Sync pet origin, rescuer & govt verification fields onto existing MongoDB pets
  if (fs.existsSync(PRODUCTS_FILE)) {
    const seedItems = JSON.parse(fs.readFileSync(PRODUCTS_FILE, 'utf8'));
    for (const item of seedItems) {
      if (String(item.type || '').toLowerCase() !== 'pet') continue;
      const src = pickPetSource(item);
      await Product.updateOne(
        { id: item.id, type: 'pet', $or: [{ rescue_origin: { $exists: false } }, { rescue_origin: '' }] },
        { $set: src }
      );
    }
  }

  // Backfill pet_name and pet_source on existing MongoDB adoption records
  const missingAdoptions = await Adoption.find({
    $or: [
      { 'pet_source.rescue_origin': { $exists: false } },
      { 'pet_source.rescue_origin': '' }
    ]
  });
  for (const ad of missingAdoptions) {
    const extracted = extractPetName(ad.pet_name, ad.message);
    const resolved = await resolvePetProvenance({ pet_id: ad.pet_id, pet_name: extracted });
    if (!ad.pet_name && resolved.petName) ad.pet_name = resolved.petName;
    if ((ad.pet_id === null || ad.pet_id === undefined) && resolved.petId !== null) ad.pet_id = resolved.petId;
    ad.pet_source = resolved.pet_source;
    await ad.save();
  }

  if ((await Admin.countDocuments()) === 0) {
    const username = process.env.ADMIN_USER || 'admin';
    const password = process.env.ADMIN_PASS || 'admin123';
    const password_hash = await bcrypt.hash(password, 10);
    await Admin.create({ username, password_hash });
    console.log(`Seeded default admin account (${username})`);
  }
}

function serializeProduct(doc) {
  return {
    ...doc,
    id: doc.id ?? doc._id.toString()
  };
}

function extractPetName(petName, message) {
  if (petName && String(petName).trim()) return String(petName).trim();
  const match = String(message || '').match(/^Pet:\s*(.+)$/im);
  return match ? match[1].trim() : '';
}

/* ================= HEALTH ================= */

app.get('/api/health', (_, res) => {
  res.json({
    ok: true,
    database: 'mongodb',
    connected: mongoose.connection.readyState === 1
  });
});

/* ================= PRODUCTS ================= */

app.get('/api/products', async (_, res) => {
  try {
    const rows = await Product.find().lean();
    return res.json(rows.map(serializeProduct));
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Failed to load products' });
  }
});

app.post('/api/products', requireAdmin, upload.single('image'), async (req, res) => {
  try {
    const { name, type, category, description } = req.body;
    if (!name || !type) {
      return res.status(400).json({ error: 'Name and type are required' });
    }
    const price = Number(req.body.price || 0);
    const qty = Number(req.body.qty || 0);
    const img = req.file ? `/public/uploads/${req.file.filename}` : null;

    const created = await Product.create({
      name,
      type,
      category: category || '',
      description: description || '',
      price,
      qty,
      img,
      shelter_name: String(req.body.shelter_name || '').trim(),
      rescue_origin: String(req.body.rescue_origin || '').trim(),
      rescued_through: String(req.body.rescued_through || '').trim(),
      intake_channel: String(req.body.intake_channel || '').trim(),
      intake_date: String(req.body.intake_date || '').trim(),
      govt_verified: parseBoolFlag(req.body.govt_verified),
      govt_authority: String(req.body.govt_authority || '').trim(),
      govt_reg_no: String(req.body.govt_reg_no || '').trim(),
      health_microchip: String(req.body.health_microchip || '').trim()
    });

    return res.json({ ok: true, id: created._id.toString(), product: serializeProduct(created.toObject()) });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Create failed' });
  }
});

app.delete('/api/products/:id', requireAdmin, async (req, res) => {
  const { id } = req.params;

  try {
    const query = mongoose.isValidObjectId(id)
      ? { _id: id }
      : { id: Number(id) };

    const product = await Product.findOne(query);
    if (!product) {
      return res.status(404).json({ error: 'Not found' });
    }

    if (product.img) {
      const filePath = path.join(PUBLIC_DIR, product.img.replace('/public/', ''));
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    }

    await Product.deleteOne({ _id: product._id });
    return res.json({ ok: true });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Delete failed' });
  }
});

/* ================= ADMIN AUTH & DASHBOARD ================= */

const adminAuthFailures = new Map();
const MAX_ADMIN_FAILS = 10;
const ADMIN_LOCK_MS = 5 * 60 * 1000;

function getClientKey(req) {
  return req.ip || req.socket?.remoteAddress || 'local';
}

function isAdminLocked(req) {
  const rec = adminAuthFailures.get(getClientKey(req));
  if (!rec) return false;
  if (Date.now() - rec.lastFail > ADMIN_LOCK_MS) {
    adminAuthFailures.delete(getClientKey(req));
    return false;
  }
  return rec.count >= MAX_ADMIN_FAILS;
}

function recordAdminFail(req) {
  const key = getClientKey(req);
  const prev = adminAuthFailures.get(key) || { count: 0, lastFail: 0 };
  const reset = Date.now() - prev.lastFail > ADMIN_LOCK_MS;
  adminAuthFailures.set(key, {
    count: reset ? 1 : prev.count + 1,
    lastFail: Date.now()
  });
}

function clearAdminFail(req) {
  adminAuthFailures.delete(getClientKey(req));
}

function verifyAdminPin(pinInput) {
  const expected = String(process.env.ADMIN_PIN || '7715').trim();
  const actual = String(pinInput || '').trim();
  if (!/^\d{4}$/.test(actual) || actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(actual), Buffer.from(expected));
}

async function checkAdminPin(adminDoc, pinInput) {
  const actual = String(pinInput || '').trim();
  if (!/^\d{4}$/.test(actual)) return false;
  if (adminDoc && adminDoc.pin_hash) {
    return bcrypt.compare(actual, adminDoc.pin_hash);
  }
  return verifyAdminPin(actual);
}

app.get('/api/admin/setup-status', async (_, res) => {
  return res.json({ ok: true, hasCustomAdmin: false });
});

app.post('/api/admin/register', async (req, res) => {
  try {
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');

    if (!username || password.length < 6) {
      return res.status(400).json({ error: 'Username and password (min 6 chars) are required' });
    }

    const existing = await Admin.findOne({ username });
    if (existing) {
      return res.status(409).json({ error: 'Admin username already exists. Please Sign In.' });
    }

    const password_hash = await bcrypt.hash(password, 10);
    const created = await Admin.create({ username, password_hash });

    const adminInfo = { id: created._id.toString(), username: created.username };
    if (!getAdminFromRequest(req)) {
      req.session.admin = adminInfo;
    }
    const token = signToken({ ...adminInfo, role: 'admin' });
    return res.json({ ok: true, admin: adminInfo, token });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Admin registration failed' });
  }
});

app.post('/api/admin/login', async (req, res) => {
  try {
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');

    const admin = await Admin.findOne({ username });
    if (!admin) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    const passOk = await bcrypt.compare(password, admin.password_hash);
    if (!passOk) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    const adminInfo = { id: admin._id.toString(), username };
    req.session.admin = adminInfo;
    const token = signToken({ ...adminInfo, role: 'admin' });
    return res.json({ ok: true, admin: adminInfo, token });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Login failed' });
  }
});

app.post('/api/admin/change-security', requireAdmin, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    const admin = await Admin.findById(req.adminUser.id);
    if (!admin) return res.status(404).json({ error: 'Admin not found' });

    const passOk = await bcrypt.compare(String(currentPassword || ''), admin.password_hash);
    if (!passOk) return res.status(403).json({ error: 'Current password is incorrect' });

    if (!newPassword || String(newPassword).length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters' });
    }

    admin.password_hash = await bcrypt.hash(String(newPassword), 10);
    await admin.save();
    return res.json({ ok: true, message: 'Admin password updated!' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Could not update password' });
  }
});

app.get('/api/admin/me', (req, res) => {
  const admin = getAdminFromRequest(req);
  if (!admin) return res.status(401).json({ ok: false });
  return res.json({ ok: true, admin });
});

app.post('/api/admin/logout', (req, res) => {
  if (req.session) {
    delete req.session.admin;
  }
  res.json({ ok: true });
});

/* ================= USER AUTH (SIGNUP / LOGIN / LOGOUT) ================= */

app.post('/api/auth/register', async (req, res) => {
  try {
    const { name, email, phone, address, password } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ error: 'Name, email and password are required' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }

    const password_hash = await bcrypt.hash(password, 10);
    const created = await User.create({
      name: String(name).trim(),
      email: normalizedEmail,
      phone: String(phone || '').trim(),
      address: String(address || '').trim(),
      password_hash
    });

    const userInfo = {
      id: created._id.toString(),
      name: created.name,
      email: created.email,
      phone: created.phone,
      address: created.address
    };
    req.session.user = userInfo;
    const token = signToken({ ...userInfo, role: 'user' });
    return res.json({ ok: true, user: userInfo, token });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Registration failed' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail });
    if (!user) return res.status(401).json({ error: 'Invalid email or password' });

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) return res.status(401).json({ error: 'Invalid email or password' });

    const userInfo = {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      phone: user.phone,
      address: user.address
    };
    req.session.user = userInfo;
    const token = signToken({ ...userInfo, role: 'user' });
    return res.json({ ok: true, user: userInfo, token });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Login failed' });
  }
});

app.get('/api/auth/me', (req, res) => {
  const user = getUserFromRequest(req);
  if (!user) return res.status(401).json({ ok: false });
  return res.json({ ok: true, user });
});

app.patch('/api/auth/me', requireUser, async (req, res) => {
  try {
    const { name, phone, address } = req.body;
    const updated = await User.findByIdAndUpdate(
      req.currentUser.id,
      {
        $set: {
          name: String(name || req.currentUser.name).trim(),
          phone: String(phone || '').trim(),
          address: String(address || '').trim()
        }
      },
      { new: true }
    );
    if (!updated) return res.status(404).json({ error: 'User not found' });

    const userInfo = {
      id: updated._id.toString(),
      name: updated.name,
      email: updated.email,
      phone: updated.phone,
      address: updated.address
    };
    if (req.session) req.session.user = userInfo;
    const token = signToken({ ...userInfo, role: 'user' });
    return res.json({ ok: true, user: userInfo, token });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Could not update profile' });
  }
});

app.post('/api/auth/logout', (req, res) => {
  if (req.session) {
    delete req.session.user;
  }
  res.json({ ok: true });
});

app.get('/api/my/adoptions', requireUser, async (req, res) => {
  try {
    const cond = [{ user_id: req.currentUser.id }];
    if (req.currentUser.email) cond.push({ email: req.currentUser.email });
    if (req.currentUser.phone) cond.push({ phone: req.currentUser.phone });
    const rows = await Adoption.find({ $or: cond }).sort({ created_at: -1 }).lean();
    return res.json(rows);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Could not load your adoptions' });
  }
});

app.get('/api/my/orders', requireUser, async (req, res) => {
  try {
    const cond = [{ user_id: req.currentUser.id }];
    if (req.currentUser.phone) cond.push({ customer_phone: req.currentUser.phone });
    const rows = await Order.find({ $or: cond }).sort({ created_at: -1 }).lean();
    return res.json(rows);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Could not load your orders' });
  }
});

app.get('/api/admin/overview', requireAdmin, async (_, res) => {
  try {
    const [products, pets, foods, adoptions, pendingAdoptions, orders, notifications, users, emergencies, activeEmergencies] = await Promise.all([
      Product.countDocuments(),
      Product.countDocuments({ type: 'pet' }),
      Product.countDocuments({ type: { $ne: 'pet' } }),
      Adoption.countDocuments(),
      Adoption.countDocuments({ status: 'pending' }),
      Order.countDocuments(),
      Notification.countDocuments(),
      User.countDocuments(),
      Emergency.countDocuments(),
      Emergency.countDocuments({ status: { $in: ['reported', 'team_dispatched'] } })
    ]);

    return res.json({
      ok: true,
      counts: { products, pets, foods, adoptions, pendingAdoptions, orders, notifications, users, emergencies, activeEmergencies },
      channels: {
        smtpConfigured: isSmtpConfigured(),
        twilioConfigured: isTwilioConfigured()
      }
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Could not load overview' });
  }
});

app.get('/api/admin/users', requireAdmin, async (_, res) => {
  try {
    const users = await User.find({}, { password_hash: 0 }).sort({ created_at: -1 }).lean();
    return res.json(users);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Could not load users' });
  }
});

app.patch('/api/products/:id', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const query = mongoose.isValidObjectId(id) ? { _id: id } : { id: Number(id) };
    const updates = {};
    if (req.body.name !== undefined) updates.name = String(req.body.name).trim();
    if (req.body.category !== undefined) updates.category = String(req.body.category).trim();
    if (req.body.description !== undefined) updates.description = String(req.body.description).trim();
    if (req.body.price !== undefined) updates.price = Number(req.body.price || 0);
    if (req.body.qty !== undefined) updates.qty = Number(req.body.qty || 0);
    if (req.body.shelter_name !== undefined) updates.shelter_name = String(req.body.shelter_name).trim();
    if (req.body.rescue_origin !== undefined) updates.rescue_origin = String(req.body.rescue_origin).trim();
    if (req.body.rescued_through !== undefined) updates.rescued_through = String(req.body.rescued_through).trim();
    if (req.body.intake_channel !== undefined) updates.intake_channel = String(req.body.intake_channel).trim();
    if (req.body.intake_date !== undefined) updates.intake_date = String(req.body.intake_date).trim();
    if (req.body.govt_verified !== undefined) updates.govt_verified = parseBoolFlag(req.body.govt_verified);
    if (req.body.govt_authority !== undefined) updates.govt_authority = String(req.body.govt_authority).trim();
    if (req.body.govt_reg_no !== undefined) updates.govt_reg_no = String(req.body.govt_reg_no).trim();
    if (req.body.health_microchip !== undefined) updates.health_microchip = String(req.body.health_microchip).trim();

    const updated = await Product.findOneAndUpdate(query, { $set: updates }, { new: true });
    if (!updated) return res.status(404).json({ error: 'Product not found' });
    return res.json({ ok: true, product: serializeProduct(updated.toObject()) });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Could not update product' });
  }
});

/* ================= ADOPTIONS & NOTIFICATIONS ================= */

app.post('/api/adopt', async (req, res) => {
  try {
    const { pet_id, pet_name, name, email, phone, message } = req.body;
    if (!name || !phone) return res.status(400).json({ error: 'Name and phone are required' });

    const resolvedPetName = extractPetName(pet_name, message);
    const currentUser = getUserFromRequest(req);
    const resolved = await resolvePetProvenance({ pet_id, pet_name: resolvedPetName });

    const adoption = await Adoption.create({
      user_id: currentUser ? currentUser.id : '',
      pet_id: resolved.petId ?? null,
      pet_name: resolved.petName || resolvedPetName,
      name: String(name).trim(),
      email: String(email || '').trim(),
      phone: String(phone).trim(),
      message: String(message || '').trim(),
      status: 'pending',
      pet_source: resolved.pet_source
    });

    const notifResult = await notifyAdoptionEvent({ adoption, eventType: 'submitted' });
    adoption.notifications = {
      email: notifResult.email.status,
      sms: notifResult.sms.status
    };
    await adoption.save();

    return res.json({
      ok: true,
      id: adoption._id.toString(),
      petName: adoption.pet_name,
      petSource: adoption.pet_source,
      status: adoption.status,
      notifications: {
        email: notifResult.email.status,
        emailError: notifResult.email.error || '',
        sms: notifResult.sms.status,
        smtpConfigured: isSmtpConfigured(),
        twilioConfigured: isTwilioConfigured()
      }
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Could not save adoption inquiry' });
  }
});

app.get('/api/adoptions', requireAdmin, async (_, res) => {
  try {
    const rows = await Adoption.find().sort({ created_at: -1 }).lean();
    return res.json(rows);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Could not load adoptions' });
  }
});

app.patch('/api/adoptions/:id/status', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    if (!['pending', 'approved', 'rejected'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }

    const adoption = await Adoption.findById(id);
    if (!adoption) {
      return res.status(404).json({ error: 'Adoption request not found' });
    }

    adoption.status = status;
    const notifResult = await notifyAdoptionEvent({ adoption, eventType: status });
    adoption.notifications = {
      email: notifResult.email.status,
      sms: notifResult.sms.status
    };
    await adoption.save();

    return res.json({
      ok: true,
      adoption,
      notifications: {
        email: notifResult.email.status,
        sms: notifResult.sms.status
      }
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Could not update adoption status' });
  }
});

app.get('/api/notifications', requireAdmin, async (_, res) => {
  try {
    const rows = await Notification.find().sort({ created_at: -1 }).limit(100).lean();
    return res.json(rows);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Could not load notifications' });
  }
});

function saveEnvVars(updates) {
  const envPath = path.join(__dirname, '.env');
  const existing = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
  const lines = existing.split(/\r?\n/);
  const keys = Object.keys(updates);

  const updatedLines = lines.map((line) => {
    const trimmed = line.trim();
    for (const k of keys) {
      if (trimmed.startsWith(`${k}=`) || trimmed.startsWith(`# ${k}=`)) {
        return `${k}=${updates[k]}`;
      }
    }
    return line;
  });

  for (const k of keys) {
    const found = updatedLines.some(l => l.trim().startsWith(`${k}=`));
    if (!found) updatedLines.push(`${k}=${updates[k]}`);
    process.env[k] = updates[k];
  }

  fs.writeFileSync(envPath, updatedLines.join('\n').replace(/\n+$/, '\n'));
}

app.get('/api/admin/notification-settings', requireAdmin, (_, res) => {
  res.json({
    ok: true,
    settings: {
      smtpHost: process.env.SMTP_HOST || 'smtp.gmail.com',
      smtpPort: process.env.SMTP_PORT || '587',
      smtpUser: process.env.SMTP_USER || '',
      smtpPassSet: Boolean(process.env.SMTP_PASS),
      adminEmail: process.env.ADMIN_EMAIL || '',
      adminPhone: process.env.ADMIN_PHONE || '+917715071734',
      twilioSidSet: Boolean(process.env.TWILIO_ACCOUNT_SID),
      twilioFrom: process.env.TWILIO_FROM || ''
    }
  });
});

app.post('/api/admin/notification-settings', requireAdmin, (req, res) => {
  try {
    const updates = {};
    const fields = {
      smtpHost: 'SMTP_HOST',
      smtpPort: 'SMTP_PORT',
      smtpUser: 'SMTP_USER',
      smtpPass: 'SMTP_PASS',
      adminEmail: 'ADMIN_EMAIL',
      adminPhone: 'ADMIN_PHONE',
      twilioSid: 'TWILIO_ACCOUNT_SID',
      twilioToken: 'TWILIO_AUTH_TOKEN',
      twilioFrom: 'TWILIO_FROM'
    };

    for (const [bodyKey, envKey] of Object.entries(fields)) {
      if (req.body[bodyKey] !== undefined && String(req.body[bodyKey]).trim() !== '') {
        updates[envKey] = String(req.body[bodyKey]).trim().replace(/\s+/g, bodyKey === 'smtpPass' ? '' : ' ');
      }
    }

    if (Object.keys(updates).length > 0) {
      saveEnvVars(updates);
    }

    return res.json({
      ok: true,
      smtpConfigured: isSmtpConfigured(),
      twilioConfigured: isTwilioConfigured()
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Could not save notification settings' });
  }
});

app.post('/api/admin/test-email', requireAdmin, async (req, res) => {
  const to = String(req.body.to || process.env.ADMIN_EMAIL || process.env.SMTP_USER || '').trim();
  if (!to) return res.status(400).json({ error: 'Recipient email is required' });
  if (!isSmtpConfigured()) {
    return res.status(400).json({ error: 'Please save your Gmail & 16-char App Password first.' });
  }
  const result = await sendEmailNotification({
    adoptionId: 'TEST',
    to,
    subject: 'Pet Pulse Test Email — Notifications Active!',
    text: 'Congratulations! Live Gmail/SMTP notifications are now working on your Pet Pulse app.'
  });
  if (result.status === 'sent') {
    return res.json({ ok: true, message: `Test email sent to ${to}!` });
  }
  return res.status(500).json({ error: result.error || 'SMTP send failed' });
});

/* ================= ORDERS ================= */

app.post('/api/orders', async (req, res) => {
  try {
    const {
      customer_name,
      customer_phone,
      customer_address,
      payment_method,
      paid,
      cart,
      subtotal,
      shipping,
      total
    } = req.body;

    if (!customer_name || !customer_phone || !Array.isArray(cart)) {
      return res.status(400).json({ error: 'Invalid order data' });
    }

    const orderCount = await Order.countDocuments();
    const orderNo = 'ORD' + (orderCount + 1);
    const currentUser = getUserFromRequest(req);

    const created = await Order.create({
      user_id: currentUser ? currentUser.id : '',
      order_no: orderNo,
      customer_name,
      customer_phone,
      customer_address: customer_address || '',
      payment_method: payment_method || 'COD',
      paid: Number(paid || 0),
      status: 'pending',
      subtotal: Number(subtotal || 0),
      shipping: Number(shipping || 0),
      total: Number(total || 0),
      cart
    });

    return res.json({
      ok: true,
      orderId: created._id.toString(),
      orderNo: created.order_no,
      status: created.status
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Could not create order' });
  }
});

app.get('/api/orders', requireAdmin, async (_, res) => {
  try {
    const rows = await Order.find().sort({ created_at: -1 }).lean();
    return res.json(rows);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Could not load orders' });
  }
});

app.patch('/api/orders/:id/status', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { status, paid } = req.body;
    const updates = {};
    if (status && ['pending', 'packed', 'shipped', 'delivered', 'paid', 'cancelled'].includes(status)) {
      updates.status = status;
    }
    if (paid !== undefined) {
      updates.paid = Number(paid) ? 1 : 0;
    }
    const updated = await Order.findByIdAndUpdate(id, { $set: updates }, { new: true });
    if (!updated) return res.status(404).json({ error: 'Order not found' });
    return res.json({ ok: true, order: updated });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Could not update order' });
  }
});

/* ================= PAYMENTS ================= */

app.post('/api/payments', async (req, res) => {
  try {
    const { order_id, provider, reference, amount, status } = req.body;
    if (!order_id) {
      return res.status(400).json({ error: 'Invalid payment data' });
    }

    const created = await Payment.create({
      order_id: String(order_id),
      provider: provider || 'UPI',
      reference: reference || '',
      amount: Number(amount || 0),
      status: status || 'success'
    });

    if (mongoose.isValidObjectId(order_id)) {
      await Order.updateOne(
        { _id: order_id },
        { $set: { paid: 1, status: 'paid' } }
      );
    }

    return res.json({ ok: true, id: created._id.toString() });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Could not record payment' });
  }
});

/* ================= EMERGENCY RESCUE ================= */

app.post('/api/emergencies', upload.single('photo'), async (req, res) => {
  try {
    const {
      reporter_name,
      reporter_phone,
      animal_type,
      severity,
      location,
      latitude,
      longitude,
      description
    } = req.body;

    if (!reporter_name || !reporter_phone || !location) {
      return res.status(400).json({ error: 'Name, phone number and exact location are required' });
    }

    const count = await Emergency.countDocuments();
    const caseNo = 'EMG' + (count + 1);
    const lat = latitude !== undefined && latitude !== '' ? Number(latitude) : null;
    const lng = longitude !== undefined && longitude !== '' ? Number(longitude) : null;
    const mapLink = (lat !== null && lng !== null && !Number.isNaN(lat) && !Number.isNaN(lng))
      ? `https://www.google.com/maps?q=${lat},${lng}`
      : '';
    const photo = req.file ? `/public/uploads/${req.file.filename}` : null;
    const currentUser = getUserFromRequest(req);

    const emergency = await Emergency.create({
      case_no: caseNo,
      user_id: currentUser ? currentUser.id : '',
      reporter_name: String(reporter_name).trim(),
      reporter_phone: String(reporter_phone).trim(),
      animal_type: String(animal_type || 'Dog').trim(),
      severity: String(severity || 'Injured').trim(),
      location: String(location).trim(),
      latitude: lat,
      longitude: lng,
      map_link: mapLink,
      description: String(description || '').trim(),
      photo,
      status: 'reported'
    });

    const notif = await notifyEmergencyEvent({ emergency, eventType: 'reported' });
    emergency.notifications = {
      sms: notif.sms.status,
      admin_alert: notif.adminAlert.status
    };
    await emergency.save();

    return res.json({
      ok: true,
      id: emergency._id.toString(),
      caseNo: emergency.case_no,
      status: emergency.status,
      notifications: emergency.notifications
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Could not submit emergency report' });
  }
});

app.get('/api/emergencies', requireAdmin, async (_, res) => {
  try {
    const rows = await Emergency.find().sort({ created_at: -1 }).lean();
    return res.json(rows);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Could not load emergency cases' });
  }
});

app.get('/api/emergencies/public', async (_, res) => {
  try {
    const rows = await Emergency.find({}, {
      case_no: 1,
      animal_type: 1,
      severity: 1,
      location: 1,
      status: 1,
      assigned_team: 1,
      created_at: 1
    }).sort({ created_at: -1 }).limit(15).lean();
    return res.json(rows);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Could not load public rescue feed' });
  }
});

app.patch('/api/emergencies/:id/status', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { status, assigned_team } = req.body;
    const allowed = ['reported', 'team_dispatched', 'rescued', 'treated', 'closed'];
    if (status && !allowed.includes(status)) {
      return res.status(400).json({ error: 'Invalid emergency status' });
    }

    const emergency = await Emergency.findById(id);
    if (!emergency) return res.status(404).json({ error: 'Emergency case not found' });

    if (status) emergency.status = status;
    if (assigned_team !== undefined) emergency.assigned_team = String(assigned_team).trim();

    const notif = await notifyEmergencyEvent({ emergency, eventType: emergency.status });
    emergency.notifications = {
      sms: notif.sms.status,
      admin_alert: notif.adminAlert.status
    };
    await emergency.save();

    return res.json({ ok: true, emergency });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Could not update emergency case' });
  }
});

/* ================= DIGITAL QR PET ID TAGS ================= */

function getLanIp() {
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) return net.address;
    }
  }
  return '';
}

async function generateUniqueTagCode() {
  for (let i = 0; i < 6; i++) {
    const code = `PP-TAG-${Math.floor(100000 + Math.random() * 900000)}`;
    if (!(await PetTag.exists({ tag_code: code }))) return code;
  }
  return `PP-TAG-${Date.now().toString().slice(-6)}`;
}

app.get('/api/network-info', (_, res) => {
  res.json({ ok: true, lanIp: getLanIp() });
});

app.get('/api/pet-tags/qr', async (req, res) => {
  try {
    const text = String(req.query.text || '').trim();
    if (!text) return res.status(400).json({ error: 'QR text/url is required' });
    const format = String(req.query.format || 'png').toLowerCase();
    const download = req.query.download === '1';

    res.setHeader('Cache-Control', 'no-store');
    if (format === 'svg') {
      const svg = await QRCode.toString(text, {
        type: 'svg',
        errorCorrectionLevel: 'M',
        margin: 4,
        width: 340,
        color: { dark: '#000000', light: '#ffffff' }
      });
      res.setHeader('Content-Type', 'image/svg+xml');
      if (download) res.setHeader('Content-Disposition', 'attachment; filename="pet-collar-qr.svg"');
      return res.send(svg);
    }

    const buf = await QRCode.toBuffer(text, {
      errorCorrectionLevel: 'M',
      margin: 4,
      width: 380,
      color: { dark: '#000000', light: '#ffffff' }
    });
    res.setHeader('Content-Type', 'image/png');
    if (download) res.setHeader('Content-Disposition', 'attachment; filename="pet-collar-qr.png"');
    return res.send(buf);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Could not generate QR code' });
  }
});

app.get('/api/my/pet-tags', requireUser, async (req, res) => {
  try {
    const rows = await PetTag.find({ user_id: req.currentUser.id }).sort({ created_at: -1 }).lean();
    return res.json(rows);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Could not load your Pet ID tags' });
  }
});

app.post('/api/pet-tags', requireUser, upload.single('photo'), async (req, res) => {
  try {
    const petName = String(req.body.pet_name || '').trim();
    const ownerName = String(req.body.owner_name || req.currentUser.name || '').trim();
    const ownerPhone = String(req.body.owner_phone || req.currentUser.phone || '').trim();
    if (!petName || !ownerName || !ownerPhone) {
      return res.status(400).json({ error: 'Pet name, owner name, and owner phone are required' });
    }
    const digits = ownerPhone.replace(/[^\d]/g, '');
    if (digits.length < 10) {
      return res.status(400).json({ error: 'Enter a valid 10-digit owner phone number' });
    }

    const cleanPhone = digits.length > 10 && digits.startsWith('91') ? digits.slice(-10) : digits;
    const rawWa = String(req.body.owner_whatsapp || cleanPhone).trim().replace(/[^\d]/g, '');
    const cleanWa = rawWa.length === 10 ? '91' + rawWa : rawWa;
    const photo = req.file
      ? `/public/uploads/${req.file.filename}`
      : (String(req.body.existing_photo || '').trim() || null);

    const tag_code = await generateUniqueTagCode();
    const tag = await PetTag.create({
      tag_code,
      user_id: req.currentUser.id,
      pet_name: petName,
      species_breed: String(req.body.species_breed || '').trim(),
      color_markings: String(req.body.color_markings || '').trim(),
      photo,
      owner_name: ownerName,
      owner_phone: cleanPhone,
      owner_whatsapp: cleanWa || ('91' + cleanPhone),
      owner_area: String(req.body.owner_area || req.currentUser.address || '').trim(),
      allergies: String(req.body.allergies || '').trim() || 'None reported',
      medical_notes: String(req.body.medical_notes || '').trim(),
      govt_verified: parseBoolFlag(req.body.govt_verified),
      govt_reg_no: String(req.body.govt_reg_no || '').trim(),
      microchip_id: String(req.body.microchip_id || '').trim(),
      is_lost: parseBoolFlag(req.body.is_lost),
      reward_note: String(req.body.reward_note || '').trim()
    });

    return res.json({ ok: true, tag });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Could not create Pet QR ID tag' });
  }
});

app.patch('/api/pet-tags/:id', requireUser, async (req, res) => {
  try {
    const tag = await PetTag.findOne({ _id: req.params.id, user_id: req.currentUser.id });
    if (!tag) return res.status(404).json({ error: 'Pet ID tag not found' });

    const strFields = [
      'pet_name', 'species_breed', 'color_markings', 'owner_name',
      'owner_area', 'allergies', 'medical_notes', 'govt_reg_no',
      'microchip_id', 'reward_note'
    ];
    for (const f of strFields) {
      if (req.body[f] !== undefined) tag[f] = String(req.body[f]).trim();
    }
    if (req.body.owner_phone !== undefined) {
      const d = String(req.body.owner_phone).replace(/[^\d]/g, '');
      if (d.length < 10) return res.status(400).json({ error: 'Valid 10-digit phone required' });
      tag.owner_phone = d.length > 10 && d.startsWith('91') ? d.slice(-10) : d;
    }
    if (req.body.owner_whatsapp !== undefined) {
      const w = String(req.body.owner_whatsapp).replace(/[^\d]/g, '');
      tag.owner_whatsapp = w.length === 10 ? '91' + w : w;
    }
    if (req.body.govt_verified !== undefined) tag.govt_verified = parseBoolFlag(req.body.govt_verified);
    if (req.body.is_lost !== undefined) tag.is_lost = parseBoolFlag(req.body.is_lost);

    await tag.save();
    return res.json({ ok: true, tag });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Could not update Pet ID tag' });
  }
});

app.delete('/api/pet-tags/:id', requireUser, async (req, res) => {
  try {
    const tag = await PetTag.findOne({ _id: req.params.id, user_id: req.currentUser.id });
    if (!tag) return res.status(404).json({ error: 'Pet ID tag not found' });

    if (tag.photo && tag.photo.startsWith('/public/uploads/')) {
      const filePath = path.join(PUBLIC_DIR, tag.photo.replace('/public/', ''));
      // Only remove user-uploaded tag files (preserve shared seeded pet photos)
      if (path.basename(filePath).includes('-') && fs.existsSync(filePath)) {
        try { fs.unlinkSync(filePath); } catch {}
      }
    }
    await PetTag.deleteOne({ _id: tag._id });
    return res.json({ ok: true });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Could not delete Pet ID tag' });
  }
});

app.get('/api/pet-tags/public/:code', async (req, res) => {
  try {
    const raw = String(req.params.code || '').trim();
    const query = mongoose.isValidObjectId(raw)
      ? { $or: [{ _id: raw }, { tag_code: raw.toUpperCase() }] }
      : { tag_code: raw.toUpperCase() };

    const tag = await PetTag.findOneAndUpdate(
      query,
      { $inc: { scan_count: 1 }, $set: { last_scanned_at: new Date() } },
      { new: true }
    ).lean();

    if (!tag) return res.status(404).json({ error: 'Pet ID tag not found' });

    return res.json({
      ok: true,
      tag: {
        tag_code: tag.tag_code,
        pet_name: tag.pet_name,
        species_breed: tag.species_breed,
        color_markings: tag.color_markings,
        photo: tag.photo,
        owner_name: tag.owner_name,
        owner_phone: tag.owner_phone,
        owner_whatsapp: tag.owner_whatsapp || ('91' + tag.owner_phone),
        owner_area: tag.owner_area,
        allergies: tag.allergies,
        medical_notes: tag.medical_notes,
        govt_verified: Boolean(tag.govt_verified),
        govt_reg_no: tag.govt_reg_no,
        microchip_id: tag.microchip_id,
        is_lost: Boolean(tag.is_lost),
        reward_note: tag.reward_note,
        scan_count: tag.scan_count,
        created_at: tag.created_at
      }
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Could not load Pet ID card' });
  }
});

app.post('/api/pet-tags/public/:code/found-alert', async (req, res) => {
  try {
    const raw = String(req.params.code || '').trim();
    const tag = await PetTag.findOne({ tag_code: raw.toUpperCase() });
    if (!tag) return res.status(404).json({ error: 'Pet ID tag not found' });

    const finderName = String(req.body.finder_name || 'Kind Finder').trim();
    const finderPhone = String(req.body.finder_phone || '').trim();
    const locationNote = String(req.body.location_note || '').trim();
    const lat = req.body.latitude !== undefined && req.body.latitude !== null && req.body.latitude !== '' ? Number(req.body.latitude) : null;
    const lng = req.body.longitude !== undefined && req.body.longitude !== null && req.body.longitude !== '' ? Number(req.body.longitude) : null;
    const mapLink = (lat !== null && lng !== null && !Number.isNaN(lat) && !Number.isNaN(lng))
      ? `https://www.google.com/maps?q=${lat},${lng}`
      : '';

    if (!finderPhone && !locationNote && !mapLink) {
      return res.status(400).json({ error: 'Please share your phone number, location note, or GPS location' });
    }

    const alertEntry = {
      finder_name: finderName,
      finder_phone: finderPhone,
      location_note: locationNote,
      map_link: mapLink,
      created_at: new Date()
    };
    tag.finder_alerts.unshift(alertEntry);
    if (tag.finder_alerts.length > 20) tag.finder_alerts = tag.finder_alerts.slice(0, 20);
    await tag.save();

    const ownerUser = await User.findById(tag.user_id).lean().catch(() => null);
    if (ownerUser && ownerUser.email) {
      await sendEmailNotification({
        adoptionId: tag.tag_code,
        to: ownerUser.email,
        subject: `Pet Pulse QR Alert: ${tag.pet_name} (${tag.tag_code}) was scanned!`,
        text: `Hi ${tag.owner_name}, someone scanned ${tag.pet_name}'s QR Collar Tag (${tag.tag_code}).\nFinder: ${finderName}${finderPhone ? ' (' + finderPhone + ')' : ''}\nLocation: ${locationNote || 'GPS shared'}${mapLink ? '\nMap: ' + mapLink : ''}`
      });
    }

    return res.json({ ok: true, alert: alertEntry });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Could not send finder alert' });
  }
});

/* ================= STATIC ================= */

app.use('/public', express.static(PUBLIC_DIR));

/* ================= START ================= */

async function start() {
  await mongoose.connect(MONGO_URI);
  console.log(`Connected to MongoDB: ${MONGO_URI}`);
  await seedInitialData();
  app.listen(PORT, () => {
    console.log(`Server running on http://127.0.0.1:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
