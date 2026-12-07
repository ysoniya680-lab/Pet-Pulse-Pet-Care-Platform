(() => {
  const API_BASE = `http://${window.location.hostname}:4000`;

  function getStoredUser() {
    try {
      return JSON.parse(localStorage.getItem('petpulse_user') || 'null');
    } catch {
      return null;
    }
  }

  function getToken() {
    return localStorage.getItem('petpulse_user_token') || '';
  }

  async function authFetch(path, opts = {}) {
    const token = getToken();
    const headers = new Headers(opts.headers || {});
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    return fetch(API_BASE + path, {
      credentials: 'include',
      ...opts,
      headers
    });
  }

  window.PetPulseAuth = {
    API_BASE,
    getUser: getStoredUser,
    getToken,
    authFetch
  };

  async function syncAuthState() {
    const token = getToken();
    try {
      const res = await authFetch('/api/auth/me');
      if (res.ok) {
        const data = await res.json();
        if (data && data.ok && data.user) {
          localStorage.setItem('petpulse_user', JSON.stringify(data.user));
          return data.user;
        }
      }
    } catch {}
    return token ? getStoredUser() : null;
  }

  function prefillForms(user) {
    if (!user) return;
    const setIfEmpty = (id, val) => {
      const el = document.getElementById(id);
      if (el && !el.value && val) el.value = val;
    };
    setIfEmpty('name', user.name);
    setIfEmpty('email', user.email);
    setIfEmpty('phone', user.phone);
    setIfEmpty('address', user.address);
  }

  function renderNavAuth(user) {
    const navList = document.querySelector('.nav-links');
    const navEl = navList || document.querySelector('header nav') || document.querySelector('body > nav');
    if (!navEl) return;

    const existing = document.getElementById('petpulseAuthNav');
    if (existing) existing.remove();

    const holder = document.createElement(navList ? 'li' : 'span');
    holder.id = 'petpulseAuthNav';
    holder.style.display = 'inline-flex';
    holder.style.alignItems = 'center';
    holder.style.gap = '8px';

    if (user && user.name) {
      const profileLink = document.createElement('a');
      profileLink.href = 'profile.html';
      profileLink.textContent = `👤 ${user.name}`;
      profileLink.title = 'My Profile, Adoptions & Orders';
      profileLink.style = 'color:#fff;font-weight:700;font-size:14px;background:rgba(0,0,0,0.2);padding:6px 12px;border-radius:8px;text-decoration:none;';

      const logoutBtn = document.createElement('button');
      logoutBtn.type = 'button';
      logoutBtn.textContent = 'Logout';
      logoutBtn.id = 'navLogoutBtn';
      logoutBtn.style = 'background:#fff;color:#d9480f;border:none;padding:6px 12px;border-radius:8px;font-weight:700;cursor:pointer;';
      logoutBtn.addEventListener('click', async () => {
        try {
          await fetch(API_BASE + '/api/auth/logout', { method: 'POST', credentials: 'include' });
        } catch {}
        localStorage.removeItem('petpulse_user_token');
        localStorage.removeItem('petpulse_user');
        renderNavAuth(null);
        if (window.location.pathname.toLowerCase().includes('profile.html')) {
          window.location.href = 'login.html';
        }
      });

      holder.appendChild(profileLink);
      holder.appendChild(logoutBtn);
    } else {
      const loginLink = document.createElement('a');
      loginLink.href = 'login.html';
      loginLink.textContent = 'Login';
      loginLink.style = 'background:rgba(255,255,255,0.2);color:#fff;padding:6px 12px;border-radius:8px;font-weight:700;text-decoration:none;';
      holder.appendChild(loginLink);
    }

    navEl.appendChild(holder);
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const cached = getStoredUser();
    renderNavAuth(cached);
    prefillForms(cached);

    const freshUser = await syncAuthState();
    renderNavAuth(freshUser);
    prefillForms(freshUser);
  });
})();
