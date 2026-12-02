const guide = document.querySelector('[data-approved-guide]');

if (guide) {
  const groups = ['.rail-links', '.rail-picks-list'].map(selector => [...guide.querySelectorAll(selector + ' a')].map(link => ({
    link,
    section: document.getElementById(link.hash.slice(1)),
  })));
  const rail = guide.querySelector('.editorial-rail');
  const progress = guide.querySelector('[data-approved-progress]');
  const bar = document.querySelector('[data-approved-progress-bar]');
  const lastActive = new Array(groups.length).fill(null);
  let lastProgressText = '';
  let lastTransform = '';
  let pending = false;

  function syncScroll() {
    pending = false;
    // Batch all DOM/layout reads before any DOM writes to avoid forced reflow.
    const distance = Math.max(1, document.documentElement.scrollHeight - innerHeight);
    const ratio = Math.max(0, Math.min(1, scrollY / distance));
    const railVisible = Boolean(rail && rail.offsetParent !== null);
    const nextActives = railVisible ? groups.map(entries => {
      let match = null;
      for (let i = entries.length - 1; i >= 0; i--) {
        const { section } = entries[i];
        if (section && !section.hidden && section.getBoundingClientRect().top <= 160) {
          match = entries[i];
          break;
        }
      }
      return match;
    }) : null;

    // Batch all DOM writes after reads.
    const nextProgressText = Math.round(ratio * 100) + '%';
    if (progress && nextProgressText !== lastProgressText) {
      lastProgressText = nextProgressText;
      progress.textContent = nextProgressText;
    }
    const nextTransform = 'scaleX(' + ratio + ')';
    if (bar && nextTransform !== lastTransform) {
      lastTransform = nextTransform;
      bar.style.transform = nextTransform;
    }
    if (nextActives) {
      groups.forEach((entries, idx) => {
        const next = nextActives[idx];
        const prev = lastActive[idx];
        if (next === prev) return;
        if (prev) prev.link.removeAttribute('aria-current');
        if (next) next.link.setAttribute('aria-current', 'location');
        lastActive[idx] = next;
      });
    }
  }

  function scheduleScrollSync() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(syncScroll);
  }

  guide.addEventListener('click', event => {
    const trigger = event.target.closest('[data-approved-quickview]');
    if (trigger) {
      const dialog = document.getElementById('quickview-' + trigger.dataset.approvedQuickview);
      if (dialog && !dialog.open) {
        if (dialog.closest('.gift-entry').hidden) guide.querySelector('[data-recipient-filter="all"]')?.click();
        for (const img of dialog.querySelectorAll('img[data-qv-src]')) {
          if (img.dataset.qvSrcset) { img.srcset = img.dataset.qvSrcset; img.removeAttribute('data-qv-srcset'); }
          img.src = img.dataset.qvSrc;
          img.removeAttribute('data-qv-src');
        }
        dialog.showModal();
        window.sogDialog?.lockBodyScroll();
      }
    }
    const filter = event.target.closest('[data-recipient-filter]');
    if (filter) {
      const buttons = guide.querySelectorAll('[data-recipient-filter]');
      for (const button of buttons) button.classList.toggle('is-active', button === filter);
      const status = guide.querySelector('[data-recipient-status]');
      const count = filter.querySelector('.recipient-count').textContent;
      status.textContent = 'Showing ' + count + (count === '1' ? ' pick' : ' picks');
      status.hidden = filter.dataset.recipientFilter === 'all';
      scheduleScrollSync();
    }
    const link = event.target.closest('a[href^="#"]');
    if (link) {
      const target = document.getElementById(link.hash.slice(1));
      if (target?.matches('.gift-entry[hidden]')) guide.querySelector('[data-recipient-filter="all"]')?.click();
      if (link.matches('[data-guide-quick-close]')) link.closest('dialog')?.close();
    }
  });

  for (const dialog of guide.querySelectorAll('.quickview-modal')) {
    dialog.addEventListener('close', () => window.sogDialog?.unlockBodyScrollIfUnused());
    dialog.addEventListener('click', event => {
      if (event.target === dialog) dialog.close();
    });
  }

  addEventListener('scroll', scheduleScrollSync, { passive: true });
  addEventListener('resize', scheduleScrollSync);
  scheduleScrollSync();
}
