const header = document.getElementById('site-header');
const desktop = matchMedia('(min-width: 1024px)');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const searchBar = header?.querySelector('.site-header-search-bar');
const searchIcon = header?.querySelector('.site-header-search-icon');
let compact = false;

function syncHeader() {
  if (!header) return;
  compact = desktop.matches && (compact ? scrollY > 32 : scrollY > 70);
  header.dataset.scrolled = String(compact);
  if (searchBar) searchBar.inert = !desktop.matches || compact;
  if (searchIcon) searchIcon.inert = !desktop.matches || !compact;
}
addEventListener('scroll', syncHeader, { passive: true });
desktop.addEventListener('change', syncHeader);
syncHeader();

const search = document.getElementById('search');
const query = search?.querySelector('input');
const results = document.getElementById('results');
const status = search?.querySelector('[data-search-status]');
const saved = document.getElementById('saved');
const storageKey = 'sog-jekyll-saved-v1';
let indexRequest;
let indexByUrl;
let recommendationImages;
const savedPageImages = new Map();
let queryVersion = 0;

const normalize = (text) => String(text ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const words = (text) => normalize(text).match(/[a-z0-9]+/g) || [];
const element = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
};

function internal(url) {
  if (typeof url !== 'string' || !url.trim()) return null;
  try {
    const target = new URL(url, location.origin);
    return target.origin === location.origin ? target.pathname + target.search : null;
  } catch {
    return null;
  }
}

function savedImage(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const image = new URL(value, location.origin);
    if (image.username || image.password) return null;
    if (image.origin === location.origin || ['www.scienceofgifts.com', 'scienceofgifts.com'].includes(image.hostname)) {
      return image.pathname + image.search;
    }
    if (image.protocol === 'https:' && ['images.scienceofgifts.com', 'cdn.fourthwall.com', 'media.fourthwall.com', 'cdn.sanity.io'].includes(image.hostname)) return image.href;
  } catch { /* Invalid saved image. */ }
  return null;
}

function imageFromPage(page) {
  return savedImage(page.querySelector('meta[property="og:image"]')?.content);
}

function olderSavedImage(url) {
  const path = internal(url);
  if (!path) {
    recommendationImages ??= fetch(new URL('saved-recommendation-images.json', new URL(document.body.dataset.searchIndex, location.origin)))
      .then((response) => response.ok ? response.json() : {}).catch(() => ({}));
    return recommendationImages.then((images) => savedImage(images[url]));
  }
  if (!savedPageImages.has(path)) {
    savedPageImages.set(path, fetch(path, { mode: 'same-origin' })
      .then((response) => response.ok ? response.text() : '')
      .then((source) => imageFromPage(new DOMParser().parseFromString(source, 'text/html')))
      .catch(() => null));
  }
  return savedPageImages.get(path);
}

function fillSavedThumbnail(link, entry, indexedImage) {
  link.append(createSavedPlaceholderIcon());
  const candidates = [...new Set([savedImage(entry.image), savedImage(indexedImage)].filter(Boolean))];
  let lookedUp = false;
  const nextImage = async () => {
    if (!candidates.length && !lookedUp) {
      lookedUp = true;
      const image = await olderSavedImage(entry.url);
      if (image) candidates.push(image);
    }
    const src = candidates.shift();
    if (!src) return;
    const img = new Image(64, 64);
    img.alt = '';
    img.decoding = 'async';
    img.addEventListener('error', nextImage, { once: true });
    img.addEventListener('load', () => link.replaceChildren(img), { once: true });
    img.src = src;
  };
  void nextImage();
}

function savedUrl(url) {
  const local = internal(url);
  if (local) return local;
  try {
    const target = new URL(url);
    if (target.protocol === 'https:' && !target.username && !target.password) return target.href;
  } catch { /* Ignore invalid saved links. */ }
  return null;
}

function getSaved() {
  try {
    const rows = JSON.parse(localStorage.getItem(storageKey) || '[]');
    return Array.isArray(rows) ? rows.filter((item) => item && typeof item.title === 'string' && savedUrl(item.url)) : [];
  } catch {
    return [];
  }
}

function putSaved(rows) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(rows));
    return true;
  } catch {
    return false;
  }
}

let savedBodyLock = null;
function lockBodyScroll() {
  if (savedBodyLock !== null) return;
  savedBodyLock = {
    overflow: document.body.style.overflow,
    paddingRight: document.body.style.paddingRight,
  };
  const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
  if (scrollbarWidth > 0) {
    const computed = Number.parseFloat(getComputedStyle(document.body).paddingRight) || 0;
    document.body.style.paddingRight = (computed + scrollbarWidth) + 'px';
  }
  document.body.style.overflow = 'hidden';
}

function unlockBodyScrollIfUnused() {
  if (document.querySelector('dialog[open]')) return;
  if (savedBodyLock === null) return;
  document.body.style.overflow = savedBodyLock.overflow;
  document.body.style.paddingRight = savedBodyLock.paddingRight;
  savedBodyLock = null;
}

const dialogOpeners = new WeakMap();
const dialogCloseTimers = new WeakMap();

function openAnimatedDialog(dialog, opener, focusTarget) {
  if (!dialog || dialog.open) return;
  const timer = dialogCloseTimers.get(dialog);
  if (timer) {
    clearTimeout(timer);
    dialogCloseTimers.delete(dialog);
  }
  if (opener) dialogOpeners.set(dialog, opener);
  dialog.dataset.state = 'open';
  lockBodyScroll();
  dialog.showModal();
  const target = focusTarget || dialog.querySelector('[data-close]') || dialog;
  target?.focus({ preventScroll: true });
}

function closeAnimatedDialog(dialog) {
  if (!dialog || !dialog.open || dialog.dataset.state === 'closing') return;
  const existing = dialogCloseTimers.get(dialog);
  if (existing) {
    clearTimeout(existing);
    dialogCloseTimers.delete(dialog);
  }
  if (reducedMotion.matches || !dialog.classList.contains('drawer')) {
    dialog.close();
    return;
  }
  dialog.dataset.state = 'closing';
  const timer = setTimeout(() => {
    dialogCloseTimers.delete(dialog);
    if (dialog.open) dialog.close();
  }, 220);
  dialogCloseTimers.set(dialog, timer);
}

for (const dialog of document.querySelectorAll('.modal')) {
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeAnimatedDialog(dialog);
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) closeAnimatedDialog(dialog);
  });
  dialog.addEventListener('close', () => {
    const timer = dialogCloseTimers.get(dialog);
    if (timer) {
      clearTimeout(timer);
      dialogCloseTimers.delete(dialog);
    }
    delete dialog.dataset.state;
    unlockBodyScrollIfUnused();
    const opener = dialogOpeners.get(dialog);
    if (opener && opener.isConnected) opener.focus({ preventScroll: true });
  });
  for (const closeBtn of dialog.querySelectorAll('[data-close]')) {
    closeBtn.addEventListener('click', () => closeAnimatedDialog(dialog));
  }
}

window.sogDialog = { lockBodyScroll, unlockBodyScrollIfUnused };

function syncSaveButtons() {
  const entries = getSaved();
  const count = entries.length;
  for (const counter of document.querySelectorAll('[data-saved-count]')) {
    counter.textContent = '(' + count + ')';
    counter.hidden = false;
    counter.dataset.empty = count === 0 ? 'true' : 'false';
  }
  for (const openSavedBtn of document.querySelectorAll('[data-open="saved"]')) {
    openSavedBtn.setAttribute('aria-label', 'Saved gifts (' + count + ')');
    openSavedBtn.dataset.hasItems = count > 0 ? 'true' : 'false';
  }
  for (const guide of document.querySelectorAll('[data-save-guide]')) {
    const urls = new Set([...guide.querySelectorAll('[data-guide-item]')].map((button) => button.dataset.url));
    const guideCount = new Set(entries.filter((item) => urls.has(item.url)).map((item) => item.url)).size;
    for (const counter of guide.querySelectorAll('[data-guide-saved-count]')) counter.textContent = guideCount;
  }
  for (const button of document.querySelectorAll('[data-save]')) {
    const exists = entries.some((item) => item.url === button.dataset.url);
    const labelSpan = button.querySelector('span');
    if (labelSpan && !button.dataset.original) button.dataset.original = labelSpan.textContent;
    const baseLabel = button.dataset.original || 'Save';
    if (labelSpan) labelSpan.textContent = exists ? 'Saved' : baseLabel;
    button.setAttribute('aria-pressed', String(exists));
    button.classList.toggle('is-saved', exists);
    const title = button.dataset.title || '';
    if (title) {
      button.setAttribute('aria-label', exists ? 'Saved: ' + title + ' (click to remove)' : baseLabel + ': ' + title);
    }
  }
}

function createSavedPlaceholderIcon() {
  const wrap = element('div', '', 'saved-thumb-placeholder');
  wrap.setAttribute('aria-hidden', 'true');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '20');
  svg.setAttribute('height', '20');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z');
  svg.append(path);
  wrap.append(svg);
  return wrap;
}

function createTrashIcon() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of ['M3 6h18', 'M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6', 'M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2']) {
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}

let confirmingClearAll = false;

function renderSavedEntries(entries) {
  if (!saved) return;
  const list = saved.querySelector('[data-saved-list]');
  const summary = saved.querySelector('[data-saved-summary]');
  const footerCount = saved.querySelector('[data-saved-footer-count]');
  const clearBtn = saved.querySelector('[data-saved-clear]');
  const count = entries.length;
  const noun = count === 1 ? 'item' : 'items';
  if (summary) summary.textContent = 'Saved in your browser · ' + count + ' ' + noun;
  if (footerCount) footerCount.textContent = count + ' saved ' + noun;
  if (clearBtn) clearBtn.hidden = count === 0;

  list.replaceChildren();
  if (confirmingClearAll && count > 0) {
    const banner = element('div', '', 'saved-confirm-banner');
    banner.setAttribute('role', 'alert');
    banner.append(element('p', 'Clear all ' + count + ' saved ' + noun + ' from this browser?'));
    const row = element('div', '', 'saved-confirm-actions');
    const keep = element('button', 'Keep items', 'saved-confirm-keep');
    keep.type = 'button';
    keep.addEventListener('click', () => {
      confirmingClearAll = false;
      renderSavedEntries(getSaved());
    });
    const yes = element('button', 'Yes, clear all', 'saved-confirm-yes');
    yes.type = 'button';
    yes.addEventListener('click', () => {
      confirmingClearAll = false;
      if (putSaved([])) {
        syncSaveButtons();
        renderSavedEntries([]);
        saved.querySelector('[data-close]')?.focus({ preventScroll: true });
      }
    });
    row.append(keep, yes);
    banner.append(row);
    list.append(banner);
  }

  if (!count) {
    const empty = element('div', '', 'saved-empty-card');
    empty.append(
      element('p', 'No saved gifts yet', 'saved-empty-title'),
      element('p', 'Save gifts, gift guides, or research stories as you browse. Your saved list stays in this browser.', 'saved-empty-copy'),
    );
    const browse = element('a', 'Browse Gift Guides', 'saved-empty-cta');
    browse.href = '/collections/';
    browse.addEventListener('click', () => closeAnimatedDialog(saved));
    empty.append(browse);
    list.append(empty);
    return;
  }

  const ul = element('ul', '', 'saved-cards');
  for (const entry of entries) {
    const key = internal(entry.url);
    const meta = key && indexByUrl ? indexByUrl.get(key) : null;
    const itemKind = entry.kind || meta?.kind || 'Saved item';
    const itemPrice = entry.price || meta?.price;

    const li = element('li', '', 'saved-card');
    const thumbLink = element('a', '', 'saved-card-thumb');
    thumbLink.href = savedUrl(entry.url);
    thumbLink.setAttribute('tabindex', '-1');
    thumbLink.setAttribute('aria-hidden', 'true');
    thumbLink.addEventListener('click', () => closeAnimatedDialog(saved));

    fillSavedThumbnail(thumbLink, entry, meta?.image);

    const info = element('div', '', 'saved-card-info');
    const metaRow = element('div', '', 'saved-card-meta');
    metaRow.append(element('span', itemKind, 'saved-card-kind'));
    if (itemPrice) {
      const sep = element('span', '·');
      sep.setAttribute('aria-hidden', 'true');
      metaRow.append(sep, element('strong', itemPrice, 'saved-card-price'));
    }

    const link = element('a', entry.title, 'saved-card-title');
    link.href = savedUrl(entry.url);
    link.addEventListener('click', () => closeAnimatedDialog(saved));
    info.append(metaRow, link);

    const remove = element('button', '', 'saved-card-remove');
    remove.type = 'button';
    remove.setAttribute('aria-label', 'Remove ' + entry.title);
    remove.append(createTrashIcon());
    remove.addEventListener('click', () => {
      const next = getSaved().filter((item) => item.url !== entry.url);
      if (!putSaved(next)) return;
      confirmingClearAll = false;
      syncSaveButtons();
      renderSavedEntries(next);
      const nextFocus = saved.querySelector('.saved-card-remove') || saved.querySelector('[data-close]');
      nextFocus?.focus({ preventScroll: true });
    });

    li.append(thumbLink, info, remove);
    ul.append(li);
  }
  list.append(ul);
}

function listSaved() {
  confirmingClearAll = false;
  const entries = getSaved();
  renderSavedEntries(entries);
  if (entries.length && !indexByUrl && document.body.dataset.searchIndex) {
    loadIndex().then(() => {
      if (saved?.open) renderSavedEntries(getSaved());
    }).catch(() => {});
  }
}

saved?.querySelector('[data-saved-clear]')?.addEventListener('click', () => {
  confirmingClearAll = !confirmingClearAll;
  renderSavedEntries(getSaved());
});

document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-save]');
  if (!button) return;
  if (!savedUrl(button.dataset.url)) return;
  const entries = getSaved();
  const exists = entries.some((item) => item.url === button.dataset.url);
  const image = savedImage(button.dataset.image) ||
    (internal(button.dataset.url) === location.pathname ? imageFromPage(document) : null);
  const next = exists
    ? entries.filter((item) => item.url !== button.dataset.url)
    : [...entries, { url: button.dataset.url, title: button.dataset.title, ...(image ? { image } : {}) }];
  if (putSaved(next)) syncSaveButtons();
});

window.__sogEditorial = { syncSaveUi: syncSaveButtons };

addEventListener('storage', (event) => {
  if (event.key === storageKey) {
    syncSaveButtons();
    if (saved?.open) renderSavedEntries(getSaved());
  }
});
syncSaveButtons();

function loadIndex() {
  if (!indexRequest) {
    indexRequest = fetch(document.body.dataset.searchIndex).then((response) => {
      if (!response.ok) throw new Error('Search index unavailable');
      return response.json();
    }).then((entries) => {
      const normalized = entries.filter((item) => internal(item.url)).map((item) => ({
        ...item,
        titleWords: words(item.title),
        allWords: words([item.title, item.description, item.kind, ...(item.tags || [])].join(' ')),
      }));
      indexByUrl = new Map(normalized.map((item) => [internal(item.url), item]));
      return normalized;
    }).catch((error) => {
      indexRequest = undefined;
      throw error;
    });
  }
  return indexRequest;
}

async function searchNow(input = query, output = results, announcement = status) {
  if (!input || !output || !announcement) return;
  const version = ++queryVersion;
  const terms = [...new Set(words(input.value))].slice(0, 10);
  output.replaceChildren();
  if (!terms.length) {
    announcement.textContent = '';
    return;
  }
  announcement.textContent = 'Searching…';
  try {
    const index = await loadIndex();
    if (version !== queryVersion) return;
    const matches = index.map((item) => {
      const scores = terms.map((term) => item.titleWords.includes(term) ? 4 :
        item.titleWords.some((word) => word.startsWith(term)) ? 3 :
        item.allWords.includes(term) ? 2 : item.allWords.some((word) => word.startsWith(term)) ? 1 : 0);
      return { item, score: scores.every(Boolean) ? scores.reduce((sum, n) => sum + n, 0) : 0 };
    }).filter(({ score }) => score).sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title));
    announcement.textContent = matches.length ? matches.length + (matches.length === 1 ? ' result' : ' results') : 'No results found.';
    for (const { item } of matches.slice(0, 24)) {
      const link = element('a', '', 'result');
      link.href = internal(item.url);
      link.append(element('strong', item.title), element('small', item.kind), element('small', item.description));
      output.append(link);
    }
  } catch {
    if (version === queryVersion) announcement.textContent = 'Search is temporarily unavailable.';
  }
}

query?.addEventListener('input', () => searchNow());
const pageSearch = document.querySelector('.legacy-search input');
if (pageSearch) {
  pageSearch.value = new URLSearchParams(location.search).get('query') || '';
  searchNow(pageSearch, document.getElementById('search-results'), document.querySelector('[data-page-search-status]'));
}

for (const trigger of document.querySelectorAll('[data-open]')) {
  trigger.addEventListener('click', () => {
    const dialog = document.getElementById(trigger.dataset.open);
    if (!dialog || dialog.open) return;
    if (dialog === saved) listSaved();
    const focusEl = dialog === search ? query : dialog.querySelector('[data-close]');
    openAnimatedDialog(dialog, trigger, focusEl);
  });
}

const content = document.querySelector('[data-editorial]');
const toc = document.querySelector('[data-toc]');
if (content && toc) {
  const headings = [...content.querySelectorAll('h2')].filter((heading) => heading.textContent.trim());
  const ranked = headings.filter((heading) => heading.previousElementSibling?.classList.contains('number'));
  const visible = ranked.length ? ranked : headings;
  for (const [index, heading] of visible.entries()) {
    let title = heading.textContent.trim();
    if (!heading.id) heading.id = 'section-' + (index + 1);
    if (ranked.length) {
      const rank = heading.previousElementSibling;
      title = rank.textContent.trim() + ' ' + title;
      const number = element('span', rank.textContent.trim() + ' ');
      heading.prepend(number);
      heading.classList.add('ranked-heading');
      rank.hidden = true;
    }
    const link = element('a', title);
    link.href = '#' + heading.id;
    const item = element('li');
    item.append(link);
    toc.querySelector('ol').append(item);
  }
  toc.hidden = visible.length < 2;
}

if (content) {
  for (const sup of content.querySelectorAll('sup')) {
    if (sup.querySelector('a')) continue;
    const number = /^\s*\[?(\d+)\]?\s*$/.exec(sup.textContent)?.[1];
    const target = number && document.getElementById('S' + number);
    if (!target) continue;
    const link = element('a', sup.textContent);
    link.href = '#S' + number;
    link.setAttribute('aria-label', 'Source ' + number);
    sup.replaceChildren(link);
  }
}

const sections = document.querySelector('.pilot-guide-sidebar');
if (sections) {
  const anchors = [...sections.querySelectorAll('a[href^="#"]')];
  const targets = [...new Set(anchors.map((anchor) => anchor.hash))].map((hash) => document.getElementById(hash.slice(1))).filter(Boolean);
  for (const anchor of anchors) {
    anchor.addEventListener('click', () => {
      const menu = anchor.closest('details');
      if (menu) menu.open = false;
    });
  }
  function syncGuideSection() {
    const target = targets.filter((section) => section.getBoundingClientRect().top <= 135).at(-1);
    for (const anchor of anchors) {
      if (target && anchor.hash === '#' + target.id) anchor.setAttribute('aria-current', 'location');
      else anchor.removeAttribute('aria-current');
    }
  }
  addEventListener('scroll', syncGuideSection, { passive: true });
  syncGuideSection();
}

if (content) {
  const citations = [...content.querySelectorAll('sup a[href^="#"]')];
  for (const [index, citation] of citations.entries()) {
    const target = document.getElementById(citation.hash.slice(1));
    const returns = target?.querySelector('[data-source-returns]');
    if (!returns) continue;
    if (!citation.id) citation.id = 'citation-return-' + (index + 1);
    const back = element('a', '↩ Return to citation ' + (index + 1), 'editorial-source-return-link');
    back.href = '#' + citation.id;
    returns.append(back);
  }
}

let highlightTimer;
function highlightTarget(el) {
  for (const old of document.querySelectorAll('.is-citation-target')) old.classList.remove('is-citation-target');
  clearTimeout(highlightTimer);
  el.classList.add('is-citation-target');
  highlightTimer = setTimeout(() => el.classList.remove('is-citation-target'), 2400);
}

function getHeaderScrollOffset(targetAbsoluteTop) {
  if (!header) return 24;
  if (desktop.matches) {
    const expectedHeaderHeight = targetAbsoluteTop > 70 ? 68 : 113;
    return expectedHeaderHeight + 20;
  }
  return Math.max(60, header.getBoundingClientRect().height || 60) + 18;
}

document.addEventListener('click', (event) => {
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
  const anchor = event.target instanceof Element ? event.target.closest('a[href*="#"]') : null;
  if (!anchor) return;
  let url;
  try {
    url = new URL(anchor.getAttribute('href'), location.href);
  } catch {
    return;
  }
  if (url.origin !== location.origin || url.pathname !== location.pathname || !url.hash || url.hash === '#') return;
  const targetId = decodeURIComponent(url.hash.slice(1));
  const target = document.getElementById(targetId) || document.getElementsByName(targetId)[0];
  if (!target) return;

  event.preventDefault();
  const detailsParent = anchor.closest('details.guide-mobile-nav, details.toc');
  if (detailsParent) detailsParent.open = false;
  const openDrawer = anchor.closest('dialog[open]');
  if (openDrawer) closeAnimatedDialog(openDrawer);

  const rect = target.getBoundingClientRect();
  const absoluteTop = scrollY + rect.top;
  const offset = getHeaderScrollOffset(absoluteTop);
  const destinationTop = Math.max(0, absoluteTop - offset);

  scrollTo({
    top: destinationTop,
    behavior: reducedMotion.matches ? 'auto' : 'smooth',
  });

  if (location.hash !== url.hash) {
    history.pushState(null, '', url.hash);
  }
  if (!target.hasAttribute('tabindex')) {
    target.setAttribute('tabindex', '-1');
    target.dataset.tempTabindex = 'true';
  }
  target.focus({ preventScroll: true });
  if (target.id.startsWith('S') || target.id.startsWith('citation-return-')) {
    highlightTarget(target);
  }
});

document.addEventListener('click', event => {
  const quickView = event.target.closest('[data-guide-quickview]');
  if (quickView) {
    quickView.nextElementSibling.showModal();
    return;
  }
  const button = event.target.closest('[data-recipient-filter]');
  if (!button) return;
  const group = button.closest('[data-recipient-nav]');
  const recipient = button.dataset.recipientFilter;
  for (const option of group.querySelectorAll('[data-recipient-filter]')) {
    option.setAttribute('aria-pressed', String(option === button));
  }
  for (const pick of group.closest('article').querySelectorAll('[data-guide-recipient-pick]')) {
    pick.hidden = recipient !== 'all' && !pick.dataset.guideRecipientPick.split(',').includes(recipient);
  }
});

const pilotSrc = document.body?.dataset.pilotScript;
if (pilotSrc) {
  let pilotPromise;
  const loadPilot = () => (pilotPromise ||= import(pilotSrc));
  if (document.querySelector('[data-purchase], [data-gallery]')) {
    loadPilot().catch(() => {});
  } else {
    let pilotReady = false;
    document.addEventListener('click', async event => {
      const opener = event.target.closest('[data-cart-open]');
      if (!opener || pilotReady) return;
      event.preventDefault();
      try {
        await loadPilot();
        pilotReady = true;
        opener.click();
      } catch {
        pilotPromise = null;
      }
    });
  }
}
