// Move the existing links, keeping their handlers and the active filters intact.
(() => {
  const bar = document.querySelector('.topbar .wrap');
  const nav = bar?.querySelector('.nav');
  if (!nav) return;
  const media = matchMedia('(max-width: 960px)');
  const toggle = document.createElement('button');
  const panel = document.createElement('div');
  toggle.type = 'button';
  toggle.className = 'menu-toggle';
  panel.id = 'top-panel';
  toggle.setAttribute('aria-controls', panel.id);
  toggle.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 6h18M3 12h18M3 18h18"/><path d="M5 5l14 14M5 19 19 5"/></svg>';
  function show(open) {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? '关闭菜单' : '打开菜单');
    if (open) {
      panel.scrollTop = 0;
      // Mark the section being read, including when the page was scrolled by hand.
      const links = [...nav.querySelectorAll('a[href^="#"]')];
      let current;
      for (const link of links) {
        link.removeAttribute('aria-current');
        const section = document.getElementById(link.hash.slice(1));
        if (section && section.getBoundingClientRect().top <= 160) current = link;
      }
      if (current) current.setAttribute('aria-current', 'location');
      for (const picker of bar.querySelectorAll('.picker[open]')) picker.open = false;
    }
  }
  function layout() {
    show(false);
    if (media.matches) {
      const actions = bar.querySelectorAll(':scope > .btn, :scope > .seg, :scope > .skill-links');
      panel.append(nav, ...actions);
      bar.append(toggle, panel);
      bar.classList.add('compact-bar');
    } else if (panel.isConnected) {
      for (const link of nav.querySelectorAll('[aria-current="location"]')) link.removeAttribute('aria-current');
      bar.querySelector('.brand').after(nav);
      bar.append(...panel.children);
      toggle.remove();
      panel.remove();
      bar.classList.remove('compact-bar');
    }
  }
  toggle.addEventListener('click', () => show(panel.hidden));
  function dismiss(e) {
    if (!panel.hidden && !panel.contains(e.target) && !toggle.contains(e.target)) show(false);
  }
  document.addEventListener('click', dismiss);
  document.addEventListener('focusin', dismiss);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !panel.hidden) {
      show(false);
      toggle.focus({preventScroll:true});
    }
  });
  panel.addEventListener('click', e => {
    if (!e.target.closest('a,button')) return;
    show(false);
    toggle.focus({preventScroll:true});
  });
  if (media.addEventListener) media.addEventListener('change', layout);
  else media.addListener(layout);
  layout();
})();
