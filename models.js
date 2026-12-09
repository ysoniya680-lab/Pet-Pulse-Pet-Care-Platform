const mongoose = require('mongoose');

const productSchema = new mongoose.Schema({
  id: { type: Number },
  name: { type: String, required: true },
  type: { type: String, required: true },
  category: { type: String, default: '' },
  description: { type: String, default: '' },
  price: { type: Number, default: 0 },
  qty: { type: Number, default: 0 },
  img: { type: String, default: null },
  shelter_name: { type: String, default: '' },
  rescue_origin: { type: String, default: '' },
  rescued_through: { type: String, default: '' },
  intake_channel: { type: String, default: '' },
  intake_date: { type: String, default: '' },
  govt_verified: { type: Boolean, default: false },
  govt_authority: { type: String, default: '' },
  govt_reg_no: { type: String, default: '' },
  health_microchip: { type: String, default: '' }
});

const adminSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true },
  password_hash: { type: String, required: true },
  pin_hash: { type: String, default: '' }
});

const userSchema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  phone: { type: String, default: '' },
  address: { type: String, default: '' },
  password_hash: { type: String, required: true },
  created_at: { type: Date, default: Date.now }
});

const adoptionSchema = new mongoose.Schema({
  user_id: { type: String, default: '' },
  pet_id: { type: mongoose.Schema.Types.Mixed, default: null },
  pet_name: { type: String, default: '' },
  name: { type: String, required: true },
  email: { type: String, default: '' },
  phone: { type: String, required: true },
  message: { type: String, default: '' },
  status: { type: String, default: 'pending' },
  pet_source: {
    shelter_name: { type: String, default: '' },
    rescue_origin: { type: String, default: '' },
    rescued_through: { type: String, default: '' },
    intake_channel: { type: String, default: '' },
    intake_date: { type: String, default: '' },
    govt_verified: { type: Boolean, default: false },
    govt_authority: { type: String, default: '' },
    govt_reg_no: { type: String, default: '' },
    health_microchip: { type: String, default: '' }
  },
  notifications: {
    email: { type: String, default: 'not_sent' },
    sms: { type: String, default: 'not_sent' }
  },
  created_at: { type: Date, default: Date.now }
});

const notificationSchema = new mongoose.Schema({
  adoption_id: { type: String, default: '' },
  channel: { type: String, enum: ['email', 'sms'], required: true },
  recipient: { type: String, required: true },
  subject: { type: String, default: '' },
  message: { type: String, required: true },
  status: { type: String, default: 'logged' },
  provider: { type: String, default: 'local-log' },
  error: { type: String, default: '' },
  created_at: { type: Date, default: Date.now }
});

const orderSchema = new mongoose.Schema({
  user_id: { type: String, default: '' },
  order_no: { type: String, required: true },
  customer_name: { type: String, required: true },
  customer_phone: { type: String, required: true },
  customer_address: { type: String, default: '' },
  payment_method: { type: String, default: 'COD' },
  paid: { type: Number, default: 0 },
  status: { type: String, default: 'pending' },
  subtotal: { type: Number, default: 0 },
  shipping: { type: Number, default: 0 },
  total: { type: Number, default: 0 },
  cart: { type: Array, default: [] },
  created_at: { type: Date, default: Date.now }
});

const paymentSchema = new mongoose.Schema({
  order_id: { type: String, required: true },
  provider: { type: String, default: 'UPI' },
  reference: { type: String, default: '' },
  amount: { type: Number, default: 0 },
  status: { type: String, default: 'success' },
  created_at: { type: Date, default: Date.now }
});

const emergencySchema = new mongoose.Schema({
  case_no: { type: String, required: true },
  user_id: { type: String, default: '' },
  reporter_name: { type: String, required: true },
  reporter_phone: { type: String, required: true },
  animal_type: { type: String, default: 'Dog' },
  severity: { type: String, default: 'Injured' },
  location: { type: String, required: true },
  latitude: { type: Number, default: null },
  longitude: { type: Number, default: null },
  map_link: { type: String, default: '' },
  description: { type: String, default: '' },
  photo: { type: String, default: null },
  status: { type: String, default: 'reported' },
  assigned_team: { type: String, default: '' },
  notifications: {
    sms: { type: String, default: 'logged' },
    admin_alert: { type: String, default: 'logged' }
  },
  created_at: { type: Date, default: Date.now }
});

const petTagSchema = new mongoose.Schema({
  tag_code: { type: String, required: true, unique: true, uppercase: true, trim: true },
  user_id: { type: String, required: true },
  pet_name: { type: String, required: true, trim: true },
  species_breed: { type: String, default: '' },
  color_markings: { type: String, default: '' },
  photo: { type: String, default: null },
  owner_name: { type: String, required: true, trim: true },
  owner_phone: { type: String, required: true, trim: true },
  owner_whatsapp: { type: String, default: '' },
  owner_area: { type: String, default: '' },
  allergies: { type: String, default: 'None reported' },
  medical_notes: { type: String, default: '' },
  govt_verified: { type: Boolean, default: false },
  govt_reg_no: { type: String, default: '' },
  microchip_id: { type: String, default: '' },
  is_lost: { type: Boolean, default: false },
  reward_note: { type: String, default: '' },
  scan_count: { type: Number, default: 0 },
  last_scanned_at: { type: Date, default: null },
  finder_alerts: { type: Array, default: [] },
  created_at: { type: Date, default: Date.now }
});

module.exports = {
  Product: mongoose.model('Product', productSchema),
  Admin: mongoose.model('Admin', adminSchema),
  User: mongoose.model('User', userSchema),
  Adoption: mongoose.model('Adoption', adoptionSchema),
  Notification: mongoose.model('Notification', notificationSchema),
  Order: mongoose.model('Order', orderSchema),
  Payment: mongoose.model('Payment', paymentSchema),
  Emergency: mongoose.model('Emergency', emergencySchema),
  PetTag: mongoose.model('PetTag', petTagSchema)
};
