// Pembantu antarmuka: tooltip, menu, animasi, dan persetujuan penyimpanan.
(function () {
  const $ = s => document.querySelector(s);
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const SITE = document.body.hasAttribute('data-pages');

  // Transisi tampilan: isi lama dan baru saling menumpuk (crossfade), bukan bergantian.
  function vt(change) {
    if (document.startViewTransition && !reduced()) document.startViewTransition(change);
    else change();
  }

  // Denyut singkat sebagai tanda berhasil.
  function pulse(el) {
    if (!el) return;
    el.classList.remove('pulse');
    void el.offsetWidth;
    el.classList.add('pulse');
    el.addEventListener('animationend', () => el.classList.remove('pulse'), { once: true });
  }

  // ---------- Tooltip: nama ikon muncul saat hover atau fokus keyboard ----------
  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.setAttribute('role', 'tooltip');
  document.body.append(tip);
  let tipTimer;
  function showTip(el, delay) {
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => {
      const text = el.dataset.tip;
      if (!text || el.getAttribute('aria-expanded') === 'true' || el.disabled) return;
      tip.textContent = text;
      const r = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
      let top = r.bottom + 8;
      if (top + h > innerHeight - 8) top = r.top - h - 8;
      tip.style.left = Math.min(Math.max(r.left + r.width / 2 - w / 2, 8), innerWidth - w - 8) + 'px';
      tip.style.top = Math.max(top, 8) + 'px';
      tip.dataset.show = '';
    }, delay);
  }
  function hideTip() { clearTimeout(tipTimer); delete tip.dataset.show; }
  document.addEventListener('pointerover', e => {
    if (e.pointerType !== 'mouse') return;
    const el = e.target.closest('[data-tip]');
    if (el) showTip(el, 350);
  });
  document.addEventListener('pointerout', e => { if (e.target.closest('[data-tip]')) hideTip(); });
  document.addEventListener('pointerdown', hideTip);
  document.addEventListener('focusin', e => { const el = e.target.closest('[data-tip]'); if (el?.matches(':focus-visible')) showTip(el, 0); });
  document.addEventListener('focusout', hideTip);
  document.addEventListener('scroll', hideTip, true);

  // ---------- Menu titik tiga ----------
  const menus = [...document.querySelectorAll('.menu-wrap')].map(wrap => {
    const btn = wrap.querySelector(':scope > button'), menu = wrap.querySelector('.menu');
    const items = () => [...menu.querySelectorAll('[role=menuitem]')].filter(i => !i.disabled && !i.hidden);
    menu.querySelectorAll('[role=menuitem]').forEach((it, i) => it.style.setProperty('--i', i));
    menu.querySelectorAll('[role=menuitem]').forEach(it => it.tabIndex = -1);
    const isOpen = () => menu.hasAttribute('data-open');
    function open(focus) {
      closeMenus();
      hideTip();
      menu.dataset.open = '';
      btn.setAttribute('aria-expanded', 'true');
      if (focus) items()[focus === 'last' ? items().length - 1 : 0]?.focus();
    }
    function close(restore) {
      if (!isOpen()) return;
      const inside = menu.contains(document.activeElement);
      menu.removeAttribute('data-open');
      btn.setAttribute('aria-expanded', 'false');
      if (restore && inside) btn.focus();
    }
    btn.addEventListener('click', e => { e.stopPropagation(); isOpen() ? close(true) : open(e.detail === 0 ? 'first' : false); });
    wrap.addEventListener('keydown', e => { // Esc menutup menu, juga saat fokus masih di tombol pemicu
      if (e.key === 'Escape' && isOpen()) { e.preventDefault(); e.stopPropagation(); close(true); }
    });
    btn.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); open('first'); }
      if (e.key === 'ArrowUp') { e.preventDefault(); open('last'); }
    });
    menu.addEventListener('keydown', e => {
      const list = items(), at = list.indexOf(document.activeElement);
      const go = i => { e.preventDefault(); list[(i + list.length) % list.length]?.focus(); };
      if (e.key === 'ArrowDown') go(at + 1);
      else if (e.key === 'ArrowUp') go(at - 1);
      else if (e.key === 'Home') go(0);
      else if (e.key === 'End') go(list.length - 1);
      else if (e.key === 'Tab') close(false);
    });
    menu.addEventListener('click', () => close(true));
    return { wrap, close, isOpen };
  });
  function closeMenus() { menus.forEach(m => m.close(false)); }
  document.addEventListener('pointerdown', e => menus.forEach(m => { if (m.isOpen() && !m.wrap.contains(e.target)) m.close(false); }));
  window.addEventListener('blur', closeMenus);

  // ---------- Saklar: gagang melar 12% saat bergerak ----------
  document.querySelectorAll('.switch').forEach(sw => sw.addEventListener('change', () => {
    sw.classList.remove('moving');
    void sw.offsetWidth;
    sw.classList.add('moving');
    sw.addEventListener('animationend', () => sw.classList.remove('moving'), { once: true });
  }));

  // ---------- Persetujuan penyimpanan ----------
  const consent = {
    get() { try { return JSON.parse(localStorage.getItem('bk_consent')); } catch { return null; } },
    set(remember) {
      const key = window.BKStore?.readKey(); // baca key dengan aturan lama, sebelum pilihan berubah
      try { localStorage.setItem('bk_consent', JSON.stringify({ v: 1, remember: !!remember, at: new Date().toISOString() })); } catch {}
      if (window.BKStore) BKStore.writeKey(key); // simpan ulang mengikuti pilihan baru
      consent.hide();
    },
    show() {
      const el = $('#consent');
      el.hidden = false;
      requestAnimationFrame(() => requestAnimationFrame(() => el.dataset.open = ''));
    },
    hide() {
      const el = $('#consent');
      if (!el || el.hidden) return;
      el.removeAttribute('data-open');
      setTimeout(() => { if (!el.hasAttribute('data-open')) el.hidden = true; }, 200);
    },
    init(onManage) {
      if (!SITE) return;
      $('#consentNecessary').onclick = () => consent.set(false);
      $('#consentAll').onclick = () => consent.set(true);
      $('#consentManage').onclick = onManage;
      if (!consent.get()) consent.show();
    },
  };

  // ---------- Pembatas panel: geser kiri/kanan untuk mengubah lebar ----------
  const main = $('main');
  const MIN = { chat: 240, outline: 170 }, EDITOR_MIN = 360, SPLIT = 8 * 2;
  const read = () => { try { return JSON.parse(localStorage.getItem('bk_layout')) || {}; } catch { return {}; } };
  const width = name => parseFloat(getComputedStyle(main).getPropertyValue('--w-' + name));
  function setWidth(name, px) {
    const other = name === 'chat' ? 'outline' : 'chat';
    const max = main.clientWidth - SPLIT - EDITOR_MIN - width(other);
    const v = Math.round(Math.max(MIN[name], Math.min(px, Math.max(MIN[name], max))));
    main.style.setProperty('--w-' + name, v + 'px');
    return v;
  }
  function save() { try { localStorage.setItem('bk_layout', JSON.stringify({ chat: width('chat'), outline: width('outline') })); } catch {} }
  document.querySelectorAll('.splitter').forEach(sp => {
    const name = sp.dataset.split, panel = $('#' + name);
    sp.setAttribute('aria-valuemin', MIN[name]);
    const sync = () => sp.setAttribute('aria-valuenow', Math.round(width(name)));
    sp.addEventListener('pointerdown', e => {
      e.preventDefault();
      sp.setPointerCapture(e.pointerId);
      const startX = e.clientX, startW = panel.getBoundingClientRect().width;
      sp.classList.add('drag'); document.body.classList.add('dragging');
      const move = ev => { setWidth(name, startW + ev.clientX - startX); sync(); };
      const end = () => {
        sp.classList.remove('drag'); document.body.classList.remove('dragging');
        sp.removeEventListener('pointermove', move); sp.removeEventListener('pointerup', end); sp.removeEventListener('pointercancel', end);
        save();
      };
      sp.addEventListener('pointermove', move); sp.addEventListener('pointerup', end); sp.addEventListener('pointercancel', end);
    });
    sp.addEventListener('dblclick', () => { main.style.removeProperty('--w-' + name); sync(); save(); }); // kembali ke lebar awal
    sp.addEventListener('keydown', e => {
      const step = e.shiftKey ? 60 : 20;
      if (e.key === 'ArrowLeft') setWidth(name, width(name) - step);
      else if (e.key === 'ArrowRight') setWidth(name, width(name) + step);
      else if (e.key === 'Home') setWidth(name, MIN[name]);
      else return;
      e.preventDefault(); sync(); save();
    });
    sync();
  });
  const saved = read();
  if (saved.chat) setWidth('chat', saved.chat);
  if (saved.outline) setWidth('outline', saved.outline);
  // Kalau jendela dikecilkan, panel tengah dan kiri ikut menyempit supaya editor tetap muat.
  addEventListener('resize', () => { setWidth('chat', width('chat')); setWidth('outline', width('outline')); });
  // Hapus semua data juga menghapus lebar panel yang tersimpan.

  window.UI = { vt, pulse, reduced, closeMenus, hideTip, consent, SITE };
})();
