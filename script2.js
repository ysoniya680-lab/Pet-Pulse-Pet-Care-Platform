(() => {
  //const API_BASE = 'http://localhost:4000';
  const API_BASE = `http://${window.location.hostname}:4000`;


  /* ======================
     CART HELPERS
     ====================== */
  function getCart() { return JSON.parse(localStorage.getItem('cart') || '[]'); }
  function saveCart(cart) { localStorage.setItem('cart', JSON.stringify(cart)); updateCartCount(); if (typeof loadCart === 'function') loadCart(); }
  function updateCartCount() {
    const el = document.getElementById('cartCount');
    if (!el) return;
    const qty = getCart().reduce((s, i) => s + (i.qty || 1), 0);
    el.textContent = qty;
  }

  function addToCart(item) {
    // item = { id, name, price, qty, img }
    const cart = getCart();
    const idx = cart.findIndex(x => String(x.id) === String(item.id));
    if (idx !== -1) cart[idx].qty = (cart[idx].qty || 1) + (item.qty || 1);
    else cart.push({ id: item.id, name: item.name, price: Number(item.price || 0), qty: item.qty || 1, img: item.img || null });
    saveCart(cart);
  }

  // expose for other scripts
  window.addToCart = addToCart;
  window.updateCartCount = updateCartCount;

  // minimal cart UI loader (if you include a #cart-container and #total-price)
  function loadCart() {
    const container = document.getElementById('cart-container');
    const totalEl = document.getElementById('total-price');
    if (!container) return;
    const cart = getCart();
    container.innerHTML = '';
    if (cart.length === 0) {
      container.innerHTML = '<p>Your cart is empty 🛒</p>';
      if (totalEl) totalEl.textContent = '';
      return;
    }
    let total = 0;
    cart.forEach(it => {
      total += (Number(it.price || 0) * (it.qty || 1));
      const div = document.createElement('div');
      div.className = 'cart-item';
      div.innerHTML = `<h3>${escapeHtml(it.name)}</h3><p>Price: ₹${Number(it.price||0)}</p><p>Qty: ${it.qty||1}</p>`;
      container.appendChild(div);
    });
    if (totalEl) totalEl.textContent = `Total: ₹${Number(total).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
  }

  window.loadCart = loadCart;

  /* ======================
     DARK MODE
     ====================== */
  function initDarkMode() {
    const btn = document.getElementById('darkModeToggle');
    if (!btn) return;
    const body = document.body;
    if (localStorage.getItem('theme') === 'dark') { body.classList.add('dark-mode'); btn.textContent = '☀️ Light Mode'; }
    btn.addEventListener('click', () => {
      body.classList.toggle('dark-mode');
      if (body.classList.contains('dark-mode')) { localStorage.setItem('theme', 'dark'); btn.textContent = '☀️ Light Mode'; }
      else { localStorage.setItem('theme', 'light'); btn.textContent = '🌙 Dark Mode'; }
    });
  }

  /* ======================
     SIMPLE UTILS
     ====================== */
  function escapeHtml(s){ return String(s||'').replace(/[&<>\"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','\\':'\\\\','"':'&quot;',"'":"&#39;"})[m]); }
  function fmtRupee(n){ return '₹' + Number(n||0).toLocaleString('en-IN', { maximumFractionDigits: 0 }); }

  function showToast(msg) {
    let el = document.getElementById('petpulse-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'petpulse-toast';
      el.style = 'position:fixed;bottom:20px;right:20px;background:#222;color:#fff;padding:10px 16px;border-radius:8px;box-shadow:0 8px 20px rgba(0,0,0,0.2);z-index:10000;font-weight:600;transition:opacity 0.25s;';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.style.opacity = '1';
    clearTimeout(el.__t);
    el.__t = setTimeout(() => { el.style.opacity = '0'; }, 2200);
  }

  function openProductModal(p) {
    const existing = document.getElementById('productViewModal');
    if (existing) existing.remove();
    const imgSrc = p.img ? (p.img.startsWith('http') ? p.img : (API_BASE + p.img)) : '';
    const backdrop = document.createElement('div');
    backdrop.id = 'productViewModal';
    backdrop.style = 'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.45);z-index:9999;padding:20px;';
    backdrop.innerHTML = `
      <div style="background:#fff;color:#222;border-radius:12px;max-width:460px;width:100%;padding:20px;box-shadow:0 16px 36px rgba(0,0,0,0.25);">
        ${imgSrc ? `<img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(p.name)}" style="width:100%;height:240px;object-fit:cover;border-radius:10px;margin-bottom:12px;">` : ''}
        <h3 style="margin:0 0 6px">${escapeHtml(p.name)}</h3>
        <div style="color:#666;font-size:14px;margin-bottom:8px">${escapeHtml(p.category || p.type || '')}</div>
        <p style="margin:0 0 12px;line-height:1.45">${escapeHtml(p.description || 'Quality pet care item from Pet Pulse.')}</p>
        <div style="font-size:18px;font-weight:900;margin-bottom:14px">${fmtRupee(p.price)}</div>
        <div style="display:flex;gap:10px;justify-content:flex-end;">
          <button type="button" id="pvClose" style="padding:8px 14px;border-radius:8px;background:#eee;color:#222;border:none;cursor:pointer;font-weight:600">Close</button>
          <button type="button" id="pvAdd" style="padding:8px 14px;border-radius:8px;background:#ff8d57;color:#fff;border:none;cursor:pointer;font-weight:700">Add to cart</button>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) backdrop.remove(); });
    backdrop.querySelector('#pvClose').addEventListener('click', () => backdrop.remove());
    backdrop.querySelector('#pvAdd').addEventListener('click', () => {
      addToCart({ id: p.id, name: p.name, price: Number(p.price || 0), qty: 1, img: imgSrc || null });
      showToast(`${p.name} added to cart`);
      backdrop.remove();
    });
  }

  /* ======================
     PET POPUP / ENQUIRY MODAL
     ====================== */
  function createEnquiryModalIfNeeded() {
    if (document.getElementById('inquiryModal')) return document.getElementById('inquiryModal');
    const modal = document.createElement('div');
    modal.id = 'inquiryModal';
    modal.style = 'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.35);z-index:9999;padding:20px';
    modal.innerHTML = `
      <div style="background:#fff;padding:18px;border-radius:10px;max-width:520px;width:100%;">
        <h3 style="margin:0 0 8px">Enquiry about <span id="inqProductName" style="font-weight:700"></span></h3>
        <form id="inqForm">
          <input id="inqName" placeholder="Your name" required style="width:100%;padding:8px;margin:6px 0;border:1px solid #eee;border-radius:8px" />
          <input id="inqPhone" placeholder="Phone" required style="width:100%;padding:8px;margin:6px 0;border:1px solid #eee;border-radius:8px" />
          <textarea id="inqMsg" placeholder="Message" style="width:100%;padding:8px;margin:6px 0;border:1px solid #eee;border-radius:8px"></textarea>
          <div style="text-align:right;margin-top:8px">
            <button type="submit" style="padding:8px 12px;border-radius:8px;background:#ff8d57;color:#fff;border:none">Send</button>
            <button type="button" id="inqClose" style="margin-left:8px;padding:8px 12px;border-radius:8px;background:#fff;border:1px solid #eee;color:#333">Close</button>
          </div>
        </form>
      </div>
    `;
    document.body.appendChild(modal);
    modal.querySelector('#inqClose').addEventListener('click', () => modal.remove());
    modal.querySelector('#inqForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = {
        pet_id: modal.__currentProductId || null,
        name: document.getElementById('inqName').value.trim(),
        phone: document.getElementById('inqPhone').value.trim(),
        message: document.getElementById('inqMsg').value.trim()
      };
      try {
        await fetch(API_BASE + '/api/adopt', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        alert('Inquiry sent. We will contact you soon.');
      } catch (err) {
        console.error(err);
        const local = JSON.parse(localStorage.getItem('inquiries') || '[]');
        local.push({ ...payload, created_at: new Date().toISOString() });
        localStorage.setItem('inquiries', JSON.stringify(local));
        alert('Could not reach server — saved locally.');
      }
      modal.remove();
    });
    return modal;
  }

  function openEnquiryModal(product){
    const modal = createEnquiryModalIfNeeded();
    document.getElementById('inqProductName').textContent = product.name || 'Item';
    modal.__currentProductId = product.id || null;
    modal.style.display = 'flex';
    setTimeout(()=> document.getElementById('inqName').focus(), 50);
  }

  /* ======================
     PET CARD LISTENERS
     Attach to .pet-box and .pet-card elements (for keyboard + click)
     ====================== */
  function attachPetListeners(){
    const petBoxes = document.querySelectorAll('.pet-box, .pet-card');
    petBoxes.forEach(box => {
      if (box.dataset.popupBound === 'true') return;
      box.dataset.popupBound = 'true';
      box.setAttribute('tabindex', '0');
      box.style.cursor = 'pointer';
      box.addEventListener('click', (e) => {
        if (e.target.closest('a, button')) return;
        const img = box.querySelector('img');
        const src = (img && (img.getAttribute('src') || img.src) || '');
        const alt = (img && (img.getAttribute('alt') || '') || '').trim();
        const boxText = (box.querySelector('p') ? box.querySelector('p').textContent : '').trim();

        const map = [
          { match: 'kindness-pet', title: 'Puppy & Kitten Companions', petQuery: 'Buddy (Golden Retriever)', quote: boxText || 'They do not ask for much, just kindness.' },
          { match: 'rescue-dog', title: 'Rescue Dog Ready for Home', petQuery: 'Bruno (Rescue Dog)', quote: boxText || 'Rescue is the best breed.' },
          { match: 'rescue-cat', title: 'Rescue Kitten Ready for Home', petQuery: 'Luna (Rescue Kitten)', quote: boxText || 'A small act of love changes a life forever.' },
          { match: 'doggy', title: 'Puppy Love — Adopt a Puppy', petQuery: 'Charlie (Puppy)', quote: boxText || 'Someone is waiting for a home and a hug.' },
          { match: 'dog', title: 'Adopt a Friend: Dog', petQuery: 'Buddy (Golden Retriever)', quote: boxText || 'When you adopt a dog, you gain a loyal friend.' },
          { match: 'cat', title: 'Adopt a Friend: Cat', petQuery: 'Mittens (Tabby Cat)', quote: boxText || 'Cats choose soft laps — adopt and share your home.' },
          { match: 'bird', title: 'Adopt a Friend: Bird', petQuery: 'Coco (Budgie)', quote: boxText || 'A small chirp can fill your home with sunshine.' }
        ];

        const lowerSrc = src.toLowerCase();
        const lowerAlt = alt.toLowerCase();
        let chosen = map.find(m => lowerSrc.includes(m.match) || lowerAlt.includes(m.match)) || {
          title: alt ? `Adopt a Friend: ${alt}` : 'Adopt a Friend',
          petQuery: alt || '',
          quote: boxText || 'Give a loving pet a forever home today!'
        };

        openPetPopup({
          title: chosen.title,
          petQuery: chosen.petQuery,
          quote: chosen.quote,
          img: src
        });
      });
      box.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); box.click(); } });
    });
  }

  function openPetPopup(data){
    const existing = document.querySelector('.pet-popup-backdrop');
    if (existing) existing.remove();
    const backdrop = document.createElement('div');
    backdrop.className = 'pet-popup-backdrop';
    backdrop.style = 'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.45);z-index:9999;padding:20px';
    const popup = document.createElement('div');
    popup.className = 'pet-popup';
    popup.style = 'background:#fff;color:#222;border-radius:14px;max-width:760px;width:100%;display:flex;flex-wrap:wrap;gap:16px;padding:16px;overflow:auto;box-shadow:0 20px 44px rgba(0,0,0,0.3)';
    popup.innerHTML = `
      <div style="flex:0 0 280px;max-width:100%;">
        <img src="${escapeHtml(data.img||'')}" alt="${escapeHtml(data.title||'pet')}" style="width:100%;height:260px;border-radius:10px;object-fit:cover;display:block;" />
      </div>
      <div style="flex:1;min-width:220px;display:flex;flex-direction:column;justify-content:space-between;padding:4px 8px;">
        <div>
          <h3 style="margin:0 0 8px;color:#d9480f;">${escapeHtml(data.title||'Adopt')}</h3>
          <p style="color:#555;line-height:1.5;font-size:15px;">${escapeHtml(data.quote||'')}</p>
          <p style="color:#777;font-size:13px;margin-top:8px;">Vaccinated, vet-checked, and ready to meet their loving family on Pet Pulse.</p>
        </div>
        <div style="margin-top:16px;display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;">
          <a href="pets.html" style="padding:9px 14px;border-radius:8px;background:#fff4ec;color:#d9480f;border:1px solid #ffd5be;text-decoration:none;font-weight:700;">Browse All Pets</a>
          <button id="ppAdopt" style="padding:9px 14px;border-radius:8px;background:#ff7f50;color:#fff;border:none;font-weight:700;cursor:pointer;">Start Adoption</button>
          <button id="ppClose" style="padding:9px 14px;border-radius:8px;background:#eee;color:#333;border:none;font-weight:700;cursor:pointer;">Close</button>
        </div>
      </div>
    `;
    backdrop.appendChild(popup);
    document.body.appendChild(backdrop);
    document.body.style.overflow = 'hidden';
    const close = () => { backdrop.remove(); document.body.style.overflow = ''; document.removeEventListener('keydown', onEsc); };
    const onEsc = (ev) => { if (ev.key === 'Escape') close(); };
    document.addEventListener('keydown', onEsc);
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
    popup.querySelector('#ppClose').addEventListener('click', close);
    popup.querySelector('#ppAdopt').addEventListener('click', () => {
      close();
      const q = data.petQuery ? `?pet=${encodeURIComponent(data.petQuery)}` : '';
      window.location.href = 'adopt.html' + q;
    });
  }

  /* ======================
     PRODUCTS LOADER
     - pets.html shows type==='pet'
     - petfood.html shows type!=='pet'
     ====================== */
  function getFavs() {
    try { return JSON.parse(localStorage.getItem('petpulse_favs') || '[]'); } catch { return []; }
  }
  function isFav(id) {
    return getFavs().some(f => String(f.id) === String(id));
  }
  function toggleFav(item) {
    const favs = getFavs();
    const key = String(item.id);
    const idx = favs.findIndex(f => String(f.id) === key);
    if (idx >= 0) favs.splice(idx, 1);
    else favs.push({ id: key, name: item.name, type: item.type, category: item.category, img: item.img, price: item.price });
    localStorage.setItem('petpulse_favs', JSON.stringify(favs));
    return idx < 0;
  }

  function loadProducts() {
    const container = document.getElementById('productsList');
    if (!container) return;
    container.innerHTML = '<div style="padding:16px;color:#666">Loading products…</div>';

    let allItems = [];
    let activeFilter = 'all';

    function renderList() {
      const searchEl = document.getElementById('foodSearch');
      const sortEl = document.getElementById('foodSort');
      const q = searchEl ? searchEl.value.trim().toLowerCase() : '';
      const sortVal = sortEl ? sortEl.value : 'default';

      let filtered = allItems.filter(p => {
        const text = `${p.name} ${p.category} ${p.description}`.toLowerCase();
        if (q && !text.includes(q)) return false;
        if (activeFilter === 'fav') return isFav(p.id);
        if (activeFilter === 'dog') return text.includes('dog') || text.includes('puppy');
        if (activeFilter === 'cat') return text.includes('cat') || text.includes('kitten') || text.includes('catnip');
        if (activeFilter === 'bird') return text.includes('bird') || text.includes('parrot') || text.includes('seed');
        if (activeFilter === 'small') return text.includes('rabbit') || text.includes('hamster') || text.includes('turtle') || text.includes('fish') || text.includes('aquatic');
        if (activeFilter === 'clothes') return text.includes('clothes') || text.includes('sweater') || text.includes('jacket') || text.includes('hoodie');
        if (activeFilter === 'belts') return text.includes('belt') || text.includes('collar') || text.includes('leash') || text.includes('harness');
        if (activeFilter === 'tools') return text.includes('tool') || text.includes('brush') || text.includes('grooming') || text.includes('trimmer') || text.includes('scissors');
        if (activeFilter === 'toys') return text.includes('toy') || text.includes('bed') || text.includes('bowl') || text.includes('ball');
        if (activeFilter !== 'all') return text.includes(activeFilter);
        return true;
      });

      if (sortVal === 'asc') filtered = [...filtered].sort((a, b) => Number(a.price || 0) - Number(b.price || 0));
      if (sortVal === 'desc') filtered = [...filtered].sort((a, b) => Number(b.price || 0) - Number(a.price || 0));

      if (filtered.length === 0) {
        container.innerHTML = '<div style="padding:20px;color:#666;font-weight:600;">No products match your filter.</div>';
        return;
      }

      container.innerHTML = '';
      const grid = document.createElement('div');
      grid.style.width = '100%';
      grid.style.display = 'grid';
      grid.style.gridTemplateColumns = 'repeat(auto-fit,minmax(230px,1fr))';
      grid.style.gap = '18px';

      filtered.forEach(p => {
        const isPet = String(p.type || '').toLowerCase() === 'pet';
        const card = document.createElement('div');
        card.className = isPet ? 'pet-card' : 'product-card';
        card.style = 'background:#fff;border-radius:14px;padding:14px;box-shadow:0 6px 18px rgba(0,0,0,0.08);display:flex;flex-direction:column;gap:8px;';

        const imgDiv = document.createElement('div');
        imgDiv.style = 'position:relative;height:180px;border-radius:10px;overflow:hidden;background:#fff8f6;display:flex;align-items:center;justify-content:center';
        if (p.img) {
          const img = document.createElement('img');
          img.src = (p.img.startsWith('http') ? p.img : (API_BASE + p.img));
          img.alt = p.name || 'product';
          img.style = 'width:100%;height:100%;object-fit:cover';
          imgDiv.appendChild(img);
        } else {
          imgDiv.textContent = 'No Image'; imgDiv.style.color = '#b84b18'; imgDiv.style.fontWeight = '700';
        }

        const favBtn = document.createElement('button');
        favBtn.type = 'button';
        favBtn.className = 'fav-btn';
        favBtn.title = 'Save to Favorites';
        favBtn.textContent = isFav(p.id) ? '❤️' : '🤍';
        favBtn.addEventListener('click', () => {
          const added = toggleFav(p);
          favBtn.textContent = added ? '❤️' : '🤍';
          showToast(added ? `${p.name} saved to Favorites` : `${p.name} removed from Favorites`);
          if (activeFilter === 'fav') renderList();
        });
        imgDiv.appendChild(favBtn);

        const title = document.createElement('div'); title.textContent = p.name || 'Unnamed'; title.style = 'font-weight:700;font-size:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
        const cat = document.createElement('div'); cat.textContent = p.category || p.type || ''; cat.className = 'muted'; cat.style = 'color:#666;font-size:13px';
        const price = document.createElement('div'); price.textContent = fmtRupee(p.price); price.style = 'font-weight:900;font-size:17px;color:#d9480f';

        const btnRow = document.createElement('div'); btnRow.style = 'margin-top:auto;display:flex;gap:8px';

        if (isPet && (window.location.pathname.toLowerCase().includes('pets.html') || document.body.classList.contains('pets-page'))) {
          const enquireBtn = document.createElement('button'); enquireBtn.textContent = 'Enquire'; enquireBtn.className = 'enquire-btn';
          enquireBtn.style = 'flex:1;padding:8px 10px;border-radius:8px;background:#ff8d57;color:#fff;border:none;cursor:pointer;font-weight:700';
          enquireBtn.addEventListener('click', ()=> openEnquiryModal(p));
          btnRow.appendChild(enquireBtn);
          card.classList.add('pet-card');
        } else {
          const addBtn = document.createElement('button'); addBtn.textContent = 'Add to cart'; addBtn.className = 'add-to-cart';
          addBtn.style = 'flex:1;margin-top:0;padding:9px 10px;border-radius:8px;background:#ff8d57;color:#fff;border:none;cursor:pointer;font-weight:700';
          addBtn.addEventListener('click', ()=>{ addToCart({ id: p.id, name: p.name, price: Number(p.price||0), qty:1, img: (p.img? (API_BASE + p.img) : null) }); showToast(`${p.name} added to cart`); });
          btnRow.appendChild(addBtn);
        }

        const view = document.createElement('button'); view.type='button'; view.textContent='View'; view.style = 'display:inline-block;padding:9px 12px;border-radius:8px;background:#fff;color:#ff8d57;border:1px solid #ff8d57;cursor:pointer;font-weight:700';
        view.addEventListener('click', () => openProductModal(p));
        btnRow.appendChild(view);

        card.appendChild(imgDiv); card.appendChild(title); card.appendChild(cat); card.appendChild(price); card.appendChild(btnRow);
        grid.appendChild(card);
      });

      container.appendChild(grid);
      if (typeof attachPetListeners === 'function') attachPetListeners();
      updateCartCount();
    }

    const searchEl = document.getElementById('foodSearch');
    const sortEl = document.getElementById('foodSort');
    if (searchEl) searchEl.addEventListener('input', renderList);
    if (sortEl) sortEl.addEventListener('change', renderList);
    document.querySelectorAll('#foodFilters .pill-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#foodFilters .pill-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        activeFilter = btn.dataset.filter;
        renderList();
      });
    });

    fetch(API_BASE + '/api/products')
      .then(r => { if(!r.ok) throw new Error('Fetch failed'); return r.json(); })
      .then(list => {
        const path = window.location.pathname.toLowerCase();
        const onPetsPage = path.includes('pets.html') || document.body.classList.contains('pets-page');
        const onAccessoriesPage = path.includes('accessories.html') || document.body.classList.contains('accessories-page');
        const onProductPage = path.includes('petfood.html') || document.body.classList.contains('product-page') || path.includes('food');

        allItems = (Array.isArray(list) ? list : []).filter(p => {
          const t = String(p.type || '').toLowerCase();
          if (onPetsPage) return t === 'pet';
          if (onAccessoriesPage) return t === 'accessory';
          if (onProductPage) return t === 'food' || (t !== 'pet' && t !== 'accessory');
          return true;
        });
        renderList();
      })
      .catch(err => { console.error(err); container.innerHTML = '<div style="padding:16px;color:#b84b18">Could not load products. Check backend.</div>'; });
  }

  /* ======================
     INIT
     ====================== */
  document.addEventListener('DOMContentLoaded', ()=>{
    initDarkMode();
    loadCart();
    updateCartCount();
    loadProducts();
    // re-run attach after slight delay for pages that add static cards later
    setTimeout(()=> { if(typeof attachPetListeners === 'function') attachPetListeners(); }, 400);
  });

})();
