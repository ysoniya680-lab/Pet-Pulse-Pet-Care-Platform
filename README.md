# Pet Pulse 🐾

Pet Pulse is a full-stack Pet Care, Adoption, Rescue & Store web application.

## Tech Stack
- **Frontend:** HTML, CSS, JavaScript (`index.html`, `pets.html`, `adopt.html`, `petfood.html`, `accessories.html`, `emergency.html`, `profile.html`, `pet-id.html`, `admin.html`, `login.html`, `cart.html`, `checkout.html`)
- **Backend:** Node.js, Express 5, MongoDB (`mongoose`), Multer, Bcrypt, Nodemailer, QRCode

## Features
- **Available Pets & Provenance (`pets.html`):** 15 pets with shelter origin, rescuer details, and Government Verification (`AWBI` / Municipal) status & filters.
- **Adoption & Alerts (`adopt.html`):** Adoption inquiry form with live pet provenance preview, MongoDB persistence, WhatsApp alert (`7715071734`), and Email/SMS notification logs.
- **Pet Food & Accessories Shop (`petfood.html`, `accessories.html`, `cart.html`, `checkout.html`):** Catalog with real images, favorites, cart, and COD / UPI QR checkout.
- **24x7 Emergency Animal Rescue (`emergency.html`):** GPS-enabled accident/rescue reporting and WhatsApp helpline alert.
- **User Account & Digital Collar QR Pet ID (`profile.html`, `pet-id.html`):** Top navbar `My Adoptions & Orders`, offline-ready Universal Phone QR + Web ID Card + printable Wallet/Collar Tag + LOST alert & GPS finder alerts.
- **Admin Dashboard (`admin.html`):** Manage adoptions, pets/products/accessories, orders, emergencies, and notification settings.

## Quick Start (Windows)
1. Ensure **MongoDB** is running locally on `mongodb://127.0.0.1:27017/petpulse`.
2. Double-click **`START_PET_PULSE.bat`** (or run `node backend/server.js` and `node frontend-server.js` in two terminals).
3. Open **http://localhost:3000/index.html**.
