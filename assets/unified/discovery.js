/* ==========================================================================
 * Science of Gifts — Interactive Progressive Discovery Explorer
 * Hydrates the broader verified-image catalog, wires faceted filters & lenses,
 * syncs live with editorial.js Save Shortlist and Quick View dialog.
 * ========================================================================== */

import {
  INTEREST_LABELS,
  APPEAL_LABELS,
  GIFT_TYPE_LABELS,
  BUDGET_LABELS,
  filterDiscoveryCatalog,
  paginateDiscoveryItems,
  computeFacetCounts,
} from './discovery-utils.js';

const PAGE_SIZE = 9;

function el(tag, text = '', className = '') {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function createSvg(paths, width = 14, height = 14) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of paths) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

function buildQuickViewPayload(item, editionLabel, pageSlug) {
  const offers = (item.offers || []).map((o) => ({
    name: o.name,
    url: o.url,
    rel: o.rel,
    formattedPrice: o.formattedPrice,
    singleCtaLabel: o.ctaLabel,
    rowCtaLabel: o.isAmazon ? 'Check Price' : (o.formattedPrice ? `View · ${o.formattedPrice}` : 'View'),
    isOriginal: o.isOriginal,
    isUnavailable: false,
    isPlaceholder: false,
  }));

  const primaryOffer = offers[0] || null;
  return {
    anchorId: item.id,
    title: item.title,
    category: item.sourceGuideTitle || editionLabel,
    rank: '',
    imageSrc: item.imageSrc,
    imageAlt: item.imageAlt,
    imageWidth: 0,
    imageHeight: 0,
    imageAspect: 'square',
    paragraphs: item.fullParagraphs || (item.editorialNote ? [item.editorialNote] : []),
    curatorNotes: (item.consideration || item.bestFor)
      ? { why: item.consideration || '', idealFor: item.bestFor || '' }
      : null,
    specifications: item.specifications || [],
    variations: [],
    buyingConsiderations: item.buyingConsiderations || [],
    isMerchandise: item.isOriginal,
    merchandise: item.isOriginal && primaryOffer
      ? {
          originLabel: 'Science of Gifts Original',
          formattedPrice: item.verifiedPriceLabel || '',
          productUrl: primaryOffer.url,
        }
      : null,
    offers: item.isOriginal ? [] : offers,
    saveUrl: item.reviewHref,
    savePrice: item.verifiedPriceLabel || '',
    pageSlug,
    reviewUrl: item.reviewHref,
    reviewIsExternal: item.reviewIsExternal,
    reviewLabel: item.sourceGuideTitle ? `Read full review · ${item.sourceGuideTitle}` : 'Read full review in guide',
  };
}

function renderExplorerCard(item, pageSlug) {
  const card = el('article', '', 'disc-card');
  card.dataset.discoveryCard = item.id;

  const media = el('div', '', 'disc-media disc-media--square');
  const img = document.createElement('img');
  img.src = item.imageSrc;
  img.alt = item.imageAlt ?? item.title;
  img.loading = 'lazy';
  img.decoding = 'async';
  media.append(img);
  card.append(media);

  const body = el('div', '', 'disc-card-body');

  // Unboxed editorial metadata line (attribute verified prices to their true retailer, never Amazon)
  const meta = el('div', '', 'disc-meta-line');
  const originClass = item.isOriginal ? 'disc-meta-origin' : '';
  const displaySource = item.verifiedPriceLabel && item.verifiedPriceSource
    ? item.verifiedPriceSource
    : item.retailerLabel;
  meta.append(el('span', displaySource, originClass));
  if (item.verifiedPriceLabel) {
    const sep = el('span', '·', 'disc-meta-sep');
    sep.setAttribute('aria-hidden', 'true');
    meta.append(sep, el('span', item.verifiedPriceLabel, 'disc-meta-price'));
  }
  if (item.interests?.length) {
    const primaryInterest = INTEREST_LABELS[item.interests[0]];
    if (primaryInterest) {
      const sep = el('span', '·', 'disc-meta-sep');
      sep.setAttribute('aria-hidden', 'true');
      meta.append(sep, el('span', primaryInterest));
    }
  }
  body.append(meta);

  body.append(el('h3', item.title, 'disc-card-title'));

  if (item.editorialNote) {
    body.append(el('p', item.editorialNote, 'disc-card-note'));
  }

  if (item.bestFor) {
    const best = el('p', '', 'disc-card-bestfor');
    best.append(el('strong', 'Best for: '), document.createTextNode(item.bestFor));
    body.append(best);
  }

  const footer = el('div', '', 'disc-card-footer');
  const primaryRow = el('div', '', 'disc-card-primary-row');
  const primaryOffer = item.primaryOffer;

  if (primaryOffer && primaryOffer.url) {
    const cta = el('a', '', 'disc-cta-primary');
    cta.href = primaryOffer.url;
    cta.target = '_blank';
    cta.rel = primaryOffer.rel || 'nofollow sponsored noopener';
    const labelSpan = el('span', primaryOffer.ctaLabel);
    if (primaryOffer.isAmazon && item.asin) {
      labelSpan.dataset.discAmazonCta = item.asin;
    }
    cta.append(
      labelSpan,
      createSvg(['M7 17 17 7', 'M7 7h10v10'], 13, 13),
    );
    primaryRow.append(cta);
  }

  // Secondary verified retailer link if distinct from primary retailer
  const primaryNameLower = String(primaryOffer?.name || '').toLowerCase();
  const altVerified = (item.offers || []).find(
    (o) =>
      !o.isAmazon &&
      o.formattedPrice &&
      o !== primaryOffer &&
      String(o.name || '').toLowerCase() !== primaryNameLower,
  );
  if (altVerified && altVerified.url) {
    const altLink = el('a', `${altVerified.name} · ${altVerified.formattedPrice}`, 'disc-cta-secondary');
    altLink.href = altVerified.url;
    altLink.target = '_blank';
    altLink.rel = altVerified.rel || 'nofollow sponsored noopener';
    primaryRow.append(altLink);
  }

  footer.append(primaryRow);

  const utilRow = el('div', '', 'disc-card-utility-row');
  const reviewLink = el('a', '', 'disc-review-link');
  reviewLink.href = item.reviewHref;
  if (item.reviewIsExternal) {
    reviewLink.target = '_blank';
    reviewLink.rel = 'noopener';
  }
  reviewLink.append(el('span', 'Read More'), createSvg(['M5 12h14', 'm12 5 7 7-7 7'], 13, 13));
  utilRow.append(reviewLink);

  const utilActions = el('div', '', 'disc-utility-actions');

  const qvBtn = el('button', '', 'disc-icon-action');
  qvBtn.type = 'button';
  qvBtn.dataset.quickview = item.id;
  qvBtn.setAttribute('aria-label', `Quick view: ${item.title}`);
  const eyeSvg = createSvg(
    ['M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0'],
    14,
    14,
  );
  const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  circle.setAttribute('cx', '12');
  circle.setAttribute('cy', '12');
  circle.setAttribute('r', '3');
  eyeSvg.append(circle);
  qvBtn.append(eyeSvg, el('span', 'Quick View'));
  utilActions.append(qvBtn);

  const saveBtn = el('button', '', 'disc-icon-action');
  saveBtn.type = 'button';
  saveBtn.dataset.save = '';
  saveBtn.dataset.url = item.reviewHref;
  saveBtn.dataset.title = item.title;
  saveBtn.dataset.image = item.imageSrc;
  saveBtn.dataset.kind = item.isOriginal ? 'Original Gift' : 'Gift Pick';
  saveBtn.dataset.price = item.verifiedPriceLabel || '';
  saveBtn.dataset.pageSlug = pageSlug;
  const saveLabel = el('span', 'Save');
  saveLabel.dataset.saveLabel = '';
  saveBtn.append(createSvg(['m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z'], 14, 14), saveLabel);
  utilActions.append(saveBtn);

  utilRow.append(utilActions);
  footer.append(utilRow);

  body.append(footer);
  card.append(body);
  return card;
}

function populateSelectOptions(selectEl, countsMap, labelMap, allLabel) {
  if (!selectEl) return;
  selectEl.replaceChildren();
  const allOpt = document.createElement('option');
  allOpt.value = 'all';
  allOpt.textContent = allLabel;
  selectEl.append(allOpt);

  const entries = Object.entries(countsMap)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1]);

  for (const [key, count] of entries) {
    const opt = document.createElement('option');
    opt.value = key;
    opt.textContent = `${labelMap[key] || key} (${count})`;
    selectEl.append(opt);
  }
}

async function initDiscoveryExplorer() {
  const root = document.querySelector('[data-discovery-explorer]');
  if (!root) return;

  const catalogUrl = root.dataset.catalogUrl;
  const editionLabel = root.dataset.editionLabel || 'Curated Discovery';
  const pageSlug = document.body.dataset.pageSlug || '';

  const gridEl = root.querySelector('[data-explorer-grid]');
  const countEl = root.querySelector('[data-explorer-count]');
  const resetBtn = root.querySelector('[data-explorer-reset]');
  const loadMoreWrap = root.querySelector('[data-explorer-load-wrap]');
  const loadMoreBtn = root.querySelector('[data-explorer-load-more]');
  const loadMoreNote = root.querySelector('[data-explorer-load-note]');

  const lensButtons = [...root.querySelectorAll('[data-lens]')];
  const interestSelect = root.querySelector('[data-filter-interest]');
  const appealSelect = root.querySelector('[data-filter-appeal]');
  const giftTypeSelect = root.querySelector('[data-filter-gifttype]');
  const budgetSelect = root.querySelector('[data-filter-budget]');
  const sortSelect = root.querySelector('[data-filter-sort]');
  const queryInput = root.querySelector('[data-filter-query]');

  if (!catalogUrl || !gridEl) return;

  let catalog = [];
  try {
    const res = await fetch(catalogUrl);
    if (!res.ok) throw new Error('Unable to fetch discovery catalog');
    catalog = await res.json();
  } catch {
    if (countEl) countEl.textContent = 'Catalog is currently unavailable.';
    return;
  }

  // Register every catalog item into the Quick View map
  const qvMap = {};
  const scriptEl = document.getElementById('quickview-catalog');
  if (scriptEl) {
    try { Object.assign(qvMap, JSON.parse(scriptEl.textContent || '{}')); } catch {}
  }
  for (const item of catalog) {
    qvMap[item.id] = buildQuickViewPayload(item, editionLabel, pageSlug);
  }
  if (window.__sogEditorial?.registerQuickViewItems) {
    window.__sogEditorial.registerQuickViewItems(qvMap);
  }

  const amazonCache = new Map();
  const usdFmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  function hydrateAmazonCtas(scope = document) {
    for (const span of scope.querySelectorAll('[data-disc-amazon-cta]')) {
      const asin = span.dataset.discAmazonCta;
      if (!/^[A-Z0-9]{10}$/.test(asin)) continue;
      if (!amazonCache.has(asin)) {
        amazonCache.set(asin, fetch(`/api/products/${asin}`, { cache: 'no-store', credentials: 'omit' })
          .then(r => (r.ok ? r.json() : null))
          .catch(() => null));
      }
      amazonCache.get(asin).then(data => {
        const item = data?.item;
        const offer = item?.product?.displayOffer;
        const now = Date.now();
        if (data?.marketplace === 'www.amazon.com' && item?.status === 'available'
          && offer?.price?.currency === 'USD' && Number.isFinite(offer.price.amount) && offer.price.amount > 0
          && Date.parse(item.expiresAt) > now) {
          span.textContent = `View on Amazon · ${usdFmt.format(offer.price.amount)}`;
        }
      });
    }
  }

  const qvModal = document.querySelector('[data-discovery-quickview-modal]');
  if (qvModal && !window.__sogEditorial?.openQuickView) {
    let lastQuickViewTrigger = null;
    document.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-quickview]');
      if (!btn) return;
      const entry = qvMap[btn.dataset.quickview];
      if (!entry) return;
      lastQuickViewTrigger = btn;
      const img = qvModal.querySelector('[data-qv-img]');
      const title = qvModal.querySelector('[data-qv-title]');
      const cat = qvModal.querySelector('[data-qv-category]');
      const summary = qvModal.querySelector('[data-qv-summary]');
      const why = qvModal.querySelector('[data-qv-why]');
      const ideal = qvModal.querySelector('[data-qv-ideal]');
      const review = qvModal.querySelector('[data-qv-review]');
      const cta = qvModal.querySelector('[data-qv-cta]');
      const save = qvModal.querySelector('[data-qv-save]');
      if (img) { img.src = entry.imageSrc; img.alt = entry.imageAlt || entry.title; }
      if (title) title.textContent = entry.title;
      if (cat) cat.textContent = entry.category || '';
      if (summary) summary.textContent = (entry.paragraphs && entry.paragraphs[0]) || '';
      if (why) { why.textContent = entry.curatorNotes?.why || ''; why.parentElement.hidden = !entry.curatorNotes?.why; }
      if (ideal) { ideal.textContent = entry.curatorNotes?.idealFor || ''; ideal.parentElement.hidden = !entry.curatorNotes?.idealFor; }
      if (review) { review.href = entry.reviewUrl; review.textContent = entry.reviewLabel || 'Read full review in guide'; }
      const primary = entry.isMerchandise
        ? { url: entry.merchandise?.productUrl, label: entry.merchandise?.formattedPrice ? `Shop · ${entry.merchandise.formattedPrice}` : 'Shop Now' }
        : { url: entry.offers?.[0]?.url, label: entry.offers?.[0]?.singleCtaLabel || 'Check Price' };
      if (cta) { cta.href = primary.url || '#'; cta.textContent = primary.label; cta.hidden = !primary.url; }
      if (save) {
        save.dataset.url = entry.saveUrl;
        save.dataset.title = entry.title;
        save.dataset.image = entry.imageSrc;
      }
      window.__sogEditorial?.syncSaveUi?.();
      if (!qvModal.open) {
        qvModal.showModal();
        window.sogDialog?.lockBodyScroll?.();
        qvModal.querySelector('[data-qv-close]')?.focus({ preventScroll: true });
      }
    });
    qvModal.addEventListener('close', () => {
      window.sogDialog?.unlockBodyScrollIfUnused?.();
      if (lastQuickViewTrigger?.isConnected) lastQuickViewTrigger.focus({ preventScroll: true });
    });
    qvModal.addEventListener('click', (e) => { if (e.target === qvModal) qvModal.close(); });
    qvModal.querySelector('[data-qv-close]')?.addEventListener('click', () => qvModal.close());
  }

  // Hydrate facet counts dynamically from the verified dataset
  const counts = computeFacetCounts(catalog);
  populateSelectOptions(interestSelect, counts.interests, INTEREST_LABELS, 'All interests');
  populateSelectOptions(appealSelect, counts.appeals, APPEAL_LABELS, 'All personalities');
  populateSelectOptions(giftTypeSelect, counts.giftTypes, GIFT_TYPE_LABELS, 'All gift formats');

  const state = {
    lens: 'all',
    interest: 'all',
    appeal: 'all',
    giftType: 'all',
    budget: 'all',
    sort: 'curated',
    query: '',
    limit: PAGE_SIZE,
  };

  function hasActiveFilters() {
    return (
      state.lens !== 'all' ||
      state.interest !== 'all' ||
      state.appeal !== 'all' ||
      state.giftType !== 'all' ||
      state.budget !== 'all' ||
      state.query.trim().length > 0
    );
  }

  function resetAllFilters() {
    state.lens = 'all';
    state.interest = 'all';
    state.appeal = 'all';
    state.giftType = 'all';
    state.budget = 'all';
    state.query = '';
    state.limit = PAGE_SIZE;

    if (interestSelect) interestSelect.value = 'all';
    if (appealSelect) appealSelect.value = 'all';
    if (giftTypeSelect) giftTypeSelect.value = 'all';
    if (budgetSelect) budgetSelect.value = 'all';
    if (queryInput) queryInput.value = '';

    for (const btn of lensButtons) {
      btn.setAttribute('aria-pressed', String(btn.dataset.lens === 'all'));
    }
    render();
  }

  function render() {
    const filtered = filterDiscoveryCatalog(catalog, state);
    const page = paginateDiscoveryItems(filtered, state.limit);

    gridEl.replaceChildren();

    if (countEl) {
      const noun = page.total === 1 ? 'curated gift' : 'curated gifts';
      countEl.textContent = page.total
        ? `Showing ${page.shown} of ${page.total} ${noun}`
        : '0 matching gifts';
    }

    if (resetBtn) {
      resetBtn.hidden = !hasActiveFilters();
    }

    if (page.total === 0) {
      const empty = el('div', '', 'disc-explorer-empty');
      empty.append(
        el('h3', 'No gifts match this exact combination'),
        el('p', 'Try broadening one filter or clearing your search to explore the full curated archive.'),
      );
      const clearCta = el('button', 'Reset all filters', 'disc-cta-primary');
      clearCta.type = 'button';
      clearCta.addEventListener('click', resetAllFilters);
      empty.append(clearCta);
      gridEl.append(empty);
      if (loadMoreWrap) loadMoreWrap.hidden = true;
      return;
    }

    const fragment = document.createDocumentFragment();
    for (const item of page.visible) {
      fragment.append(renderExplorerCard(item, pageSlug));
    }
    gridEl.append(fragment);

    if (loadMoreWrap && loadMoreBtn) {
      loadMoreWrap.hidden = !page.hasMore;
      if (page.hasMore) {
        const nextBatch = Math.min(PAGE_SIZE, page.remaining);
        loadMoreBtn.textContent = `Show ${nextBatch} more discoveries`;
        if (loadMoreNote) {
          loadMoreNote.textContent = `${page.remaining} additional ${page.remaining === 1 ? 'item' : 'items'} in this selection`;
        }
      }
    }

    if (window.__sogEditorial?.syncSaveUi) {
      window.__sogEditorial.syncSaveUi();
    }
    hydrateAmazonCtas(document);
  }

  for (const btn of lensButtons) {
    btn.addEventListener('click', () => {
      state.lens = btn.dataset.lens || 'all';
      state.limit = PAGE_SIZE;
      for (const b of lensButtons) {
        b.setAttribute('aria-pressed', String(b === btn));
      }
      render();
    });
  }

  interestSelect?.addEventListener('change', () => {
    state.interest = interestSelect.value;
    state.limit = PAGE_SIZE;
    render();
  });

  appealSelect?.addEventListener('change', () => {
    state.appeal = appealSelect.value;
    state.limit = PAGE_SIZE;
    render();
  });

  giftTypeSelect?.addEventListener('change', () => {
    state.giftType = giftTypeSelect.value;
    state.limit = PAGE_SIZE;
    render();
  });

  budgetSelect?.addEventListener('change', () => {
    state.budget = budgetSelect.value;
    state.limit = PAGE_SIZE;
    render();
  });

  sortSelect?.addEventListener('change', () => {
    state.sort = sortSelect.value;
    render();
  });

  queryInput?.addEventListener('input', () => {
    state.query = queryInput.value;
    state.limit = PAGE_SIZE;
    render();
  });

  resetBtn?.addEventListener('click', resetAllFilters);

  loadMoreBtn?.addEventListener('click', () => {
    state.limit += PAGE_SIZE;
    render();
  });

  render();
}

// Ensure editorial.js has initialized window.__sogEditorial before first render
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => { void initDiscoveryExplorer(); });
} else {
  void initDiscoveryExplorer();
}
