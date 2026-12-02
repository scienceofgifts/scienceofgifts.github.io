/* ==========================================================================
 * Science of Gifts — Pure Editorial Discovery Utilities
 * Shared between build-time static generation and browser-side filtering.
 * Zero DOM dependencies; unit-tested with node:test.
 * ========================================================================== */

export const AMAZON_AFFILIATE_TAG = 'scienceofgift-20';

export const LOCAL_GUIDE_ROUTES = {
  '/paris-themed-gifts/': '/paris-themed-gifts.html',
  '/gifts-for-mechanics/': '/gifts-for-mechanics.html',
  '/dinosaur-gifts/': '/dinosaur-gifts.html',
};

export const INTEREST_LABELS = {
  'music-audio': 'Music & Audio',
  'books-writing': 'Books & Writing',
  'travel-culture': 'Travel & Culture',
  'food-drink': 'Food & Spirits',
  'art-design-film': 'Art, Design & Film',
  'animals-nature': 'Animals & Nature',
  'games-puzzles': 'Games & Puzzles',
  'outdoor-adventure': 'Outdoors & Adventure',
  'sports-wellness': 'Sport & Wellness',
  'tech-gear': 'Tech & Workshop',
  'lifestyle-curated': 'Everyday Craft',
};

export const APPEAL_LABELS = {
  practical: 'Practical',
  sentimental: 'Sentimental',
  creative: 'Creative',
  humorous: 'Humorous',
  luxury: 'Refined & Luxury',
};

export const GIFT_TYPE_LABELS = {
  'book-media': 'Books & Media',
  'home-desk': 'Home & Desk',
  'wearable-carry': 'Carry & Wearables',
  'original-merch': 'Science of Gifts Original',
  'hobby-gear': 'Hobby & Craft Gear',
  'keepsake-art': 'Art & Keepsakes',
  'food-drink-ware': 'Table & Drinkware',
  'experience-kit': 'Games & Kits',
};

export const BUDGET_LABELS = {
  'under-25': 'Under $25',
  '25-50': '$25 – $50',
  '50-100': '$50 – $100',
  'over-100': '$100+',
  'live-amazon': 'Live Amazon Price',
};

/**
 * Ensures any Amazon URL preserves the Science of Gifts affiliate tag.
 */
export function ensureAmazonAffiliateTag(rawUrl) {
  const value = String(rawUrl || '').trim();
  if (!value) return '';
  try {
    const parsed = new URL(value);
    if (!/(^|\.)amazon\./i.test(parsed.hostname)) {
      return value;
    }
    parsed.searchParams.set('tag', AMAZON_AFFILIATE_TAG);
    return parsed.toString();
  } catch {
    return value;
  }
}

/**
 * Parses the lowest verified USD amount from a price label string.
 * Returns null if no numeric price is present. Never invents Amazon prices.
 */
export function parseLowestUsdPrice(priceLabel) {
  const text = String(priceLabel || '').trim();
  if (!text) return null;
  const matches = [...text.matchAll(/\$\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)/g)];
  if (!matches.length) return null;
  const nums = matches
    .map((m) => Number(m[1].replace(/,/g, '')))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (!nums.length) return null;
  return Math.min(...nums);
}

/**
 * Derives the best verified display price from non-Amazon retailers or
 * original merchandise. Strictly omits static Amazon prices per policy.
 */
export function resolveVerifiedDisplayPrice(product) {
  if (!product) return { label: '', minUsd: null, sourceRetailer: null };

  // Original Science of Gifts merchandise or non-Amazon single-retailer items
  if (product.retailer !== 'amazon' && product.priceLabel) {
    const minUsd = parseLowestUsdPrice(product.priceLabel);
    return {
      label: String(product.priceLabel).trim(),
      minUsd,
      sourceRetailer: formatRetailerDisplayName(product.retailer),
    };
  }

  // Multi-retailer entries: inspect non-Amazon verified retailers
  const retailers = Array.isArray(product.retailers) ? product.retailers : [];
  let best = null;
  for (const r of retailers) {
    if (!r || String(r.retailer || '').toLowerCase() === 'amazon') continue;
    if (!r.priceLabel) continue;
    const usd = parseLowestUsdPrice(r.priceLabel);
    if (!best || (usd !== null && (best.minUsd === null || usd < best.minUsd))) {
      best = {
        label: String(r.priceLabel).trim(),
        minUsd: usd,
        sourceRetailer: r.name || r.retailer || 'Retailer',
      };
    }
  }
  if (best) return best;

  return { label: '', minUsd: null, sourceRetailer: null };
}

/**
 * Resolves a product's `directReviewUrl` to either a local preview HTML route
 * (if the guide exists in this prototype) or the canonical Science of Gifts URL.
 */
export function resolveReviewLink(product) {
  const raw = String(product?.directReviewUrl || product?.sourceGuideUrl || '').trim();
  const guideTitle = String(product?.sourceGuideTitle || 'Gift Guide').trim();
  if (!raw) {
    return { href: '/collections/', isExternal: false, guideTitle };
  }
  const [pathPart, hashPart] = raw.split('#');
  const normalizedPath = pathPart.endsWith('/') ? pathPart : `${pathPart}/`;
  const href = hashPart ? `${normalizedPath}#${hashPart}` : normalizedPath;
  return { href, isExternal: false, guideTitle };
}

/**
 * Builds normalized retailer offers for a discovery catalog item, ensuring:
 * - Amazon URLs always carry `tag=scienceofgift-20` and `nofollow sponsored noopener`
 * - Amazon rows never fabricate a static price
 * - Original merchandise links cleanly as internal/official studio shop CTA
 */
export function buildDiscoveryOffers(product) {
  const isOriginal = product.retailer === 'scienceofgifts';
  const rawRetailers = Array.isArray(product.retailers) && product.retailers.length
    ? product.retailers
    : [
        {
          name: formatRetailerDisplayName(product.retailer),
          retailer: product.retailer,
          url: product.url,
          priceLabel: product.retailer === 'amazon' ? null : product.priceLabel,
          asin: product.asin || null,
        },
      ];

  return rawRetailers
    .filter((r) => r && (r.url || product.url))
    .map((r) => {
      const code = String(r.retailer || product.retailer || 'other').toLowerCase();
      const isAmazon = code === 'amazon';
      const isOrig = code === 'scienceofgifts' || isOriginal;
      const name = r.name || formatRetailerDisplayName(code);
      const url = isAmazon
        ? ensureAmazonAffiliateTag(r.url || product.url)
        : String(r.url || product.url || '').trim();
      const formattedPrice = isAmazon ? '' : String(r.priceLabel || '').trim();

      let ctaLabel;
      if (isOrig) {
        ctaLabel = formattedPrice ? `Shop · ${formattedPrice}` : 'Shop Original';
      } else if (isAmazon) {
        ctaLabel = 'Check Price on Amazon';
      } else if (formattedPrice) {
        ctaLabel = `View on ${name} · ${formattedPrice}`;
      } else {
        ctaLabel = r.label || `View on ${name}`;
      }

      const rel = isOrig ? 'noopener' : 'nofollow sponsored noopener';

      return {
        name,
        code,
        isAmazon,
        isOriginal: isOrig,
        url,
        formattedPrice,
        ctaLabel,
        rel,
      };
    });
}

export function formatRetailerDisplayName(code) {
  const map = {
    amazon: 'Amazon',
    etsy: 'Etsy',
    scienceofgifts: 'Science of Gifts Original',
    redbubble: 'Redbubble',
    spring: 'Spring',
    soccer: 'Soccer.com',
    hachette: 'Hachette',
  };
  const key = String(code || '').toLowerCase().trim();
  if (map[key]) return map[key];
  if (!key) return 'Retailer';
  return key.charAt(0).toUpperCase() + key.slice(1);
}

/**
 * Strips simple inline markdown links `[text](/url)` into clean plain text
 * for editorial card decks and Quick View copy.
 */
export function stripInlineMarkdownLinks(text) {
  return String(text || '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Computes effective budget bucket for filtering, reconciling verified
 * non-Amazon retailer prices when `classification.budgetTier` is `live-amazon`.
 */
export function computeEffectiveBudgetTier(product, verifiedMinUsd) {
  if (typeof verifiedMinUsd === 'number' && Number.isFinite(verifiedMinUsd) && verifiedMinUsd > 0) {
    if (verifiedMinUsd < 25) return 'under-25';
    if (verifiedMinUsd <= 50) return '25-50';
    if (verifiedMinUsd <= 100) return '50-100';
    return 'over-100';
  }
  return product?.classification?.budgetTier || 'live-amazon';
}

/**
 * Normalizes a raw catalog item into a compact, UI-ready discovery record.
 */
export function normalizeDiscoveryItem(raw, idPrefix = 'item') {
  const offers = buildDiscoveryOffers(raw);
  const primaryOffer = offers.find((o) => !o.isAmazon && o.formattedPrice)
    ? offers[0] // keep primary source order, display verified price cleanly
    : offers[0];
  const verifiedPrice = resolveVerifiedDisplayPrice(raw);
  const review = resolveReviewLink(raw);
  const cls = raw.classification || {};
  const effectiveBudget = computeEffectiveBudgetTier(raw, verifiedPrice.minUsd);

  const imageUrl = String(raw.image?.url || '').trim();
  const normalizedImg = imageUrl.startsWith('/') ? imageUrl : `/${imageUrl.replace(/^\.\//, '')}`;

  const rawDesc = String(raw.description || '').trim();
  const firstPara = rawDesc.split(/\n\s*\n/)[0] || '';
  const cleanFirstPara = stripInlineMarkdownLinks(firstPara);
  const cleanConsideration = stripInlineMarkdownLinks(raw.consideration || '');
  const cleanBestFor = stripInlineMarkdownLinks(raw.bestFor || '');

  // Prefer concise editorial rationale; fall back to clean description
  const editorialNote = cleanConsideration || cleanFirstPara;
  const fullParagraphs = rawDesc
    .split(/\n\s*\n/)
    .map((p) => stripInlineMarkdownLinks(p))
    .filter((p) => p && p.toLowerCase() !== String(raw.title || '').trim().toLowerCase());

  const idSlug = `${idPrefix}-${String(raw.recommendationId || raw.canonicalKey || raw.title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')}`;

  return {
    id: idSlug,
    canonicalKey: raw.canonicalKey || idSlug,
    title: String(raw.title || '').trim(),
    subtitle: String(raw.subtitle || '').trim(),
    editorialNote,
    fullParagraphs: fullParagraphs.length ? fullParagraphs : (editorialNote ? [editorialNote] : []),
    consideration: cleanConsideration,
    bestFor: cleanBestFor,
    imageSrc: normalizedImg,
    imageAlt: String(raw.image?.alt || raw.title || '').trim(),
    retailer: String(raw.retailer || 'other').toLowerCase(),
    retailerLabel: formatRetailerDisplayName(raw.retailer),
    isOriginal: raw.retailer === 'scienceofgifts',
    verifiedPriceLabel: verifiedPrice.label,
    verifiedMinUsd: verifiedPrice.minUsd,
    verifiedPriceSource: verifiedPrice.sourceRetailer,
    offers,
    primaryOffer: primaryOffer || null,
    reviewHref: review.href,
    reviewIsExternal: review.isExternal,
    sourceGuideTitle: review.guideTitle,
    sourceGuideCategory: raw.sourceGuideCategory || '',
    specifications: Array.isArray(raw.specifications) ? raw.specifications : [],
    buyingConsiderations: Array.isArray(raw.buyingConsiderations) ? raw.buyingConsiderations : [],
    audience: cls.audience || 'both',
    interests: Array.isArray(cls.interests) ? cls.interests : [],
    appeals: Array.isArray(cls.appeals) ? cls.appeals : [],
    giftType: cls.giftType || 'home-desk',
    budgetTier: effectiveBudget,
    editorialScore: Number(cls.editorialScore) || 100,
    isEditorsPick: Boolean(raw.isEditorsPick),
  };
}

/**
 * Filters a normalized discovery catalog by audience, quick lens, interest,
 * appeal, giftType, budget, and optional search query, then sorts cleanly.
 */
export function filterDiscoveryCatalog(items, filters = {}) {
  const {
    lens = 'all',
    interest = 'all',
    appeal = 'all',
    giftType = 'all',
    budget = 'all',
    query = '',
    sort = 'curated',
  } = filters;

  const q = String(query || '').trim().toLowerCase();
  const tokens = q ? q.split(/\s+/).filter(Boolean) : [];

  const matched = items.filter((item) => {
    // Quick curated lenses
    if (lens === 'practical' && !item.appeals.includes('practical')) return false;
    if (lens === 'unusual' && !(item.appeals.includes('creative') || item.appeals.includes('humorous'))) return false;
    if (lens === 'under-45' && !(typeof item.verifiedMinUsd === 'number' && item.verifiedMinUsd <= 45)) return false;
    if (lens === 'premium' && !(
      (typeof item.verifiedMinUsd === 'number' && item.verifiedMinUsd > 45) ||
      item.appeals.includes('luxury')
    )) return false;
    if (lens === 'original' && !item.isOriginal) return false;

    // Facets
    if (interest && interest !== 'all' && !item.interests.includes(interest)) return false;
    if (appeal && appeal !== 'all' && !item.appeals.includes(appeal)) return false;
    if (giftType && giftType !== 'all' && item.giftType !== giftType) return false;
    if (budget && budget !== 'all') {
      if (budget === 'under-45') {
        if (!(typeof item.verifiedMinUsd === 'number' && item.verifiedMinUsd <= 45)) return false;
      } else if (budget === 'over-45') {
        if (!(typeof item.verifiedMinUsd === 'number' && item.verifiedMinUsd > 45)) return false;
      } else if (item.budgetTier !== budget) {
        return false;
      }
    }

    // Keyword query
    if (tokens.length) {
      const hay = [
        item.title,
        item.subtitle,
        item.editorialNote,
        item.bestFor,
        item.sourceGuideTitle,
        item.retailerLabel,
        ...item.interests.map((k) => INTEREST_LABELS[k] || k),
        ...item.appeals.map((k) => APPEAL_LABELS[k] || k),
      ]
        .join(' ')
        .toLowerCase();
      if (!tokens.every((t) => hay.includes(t))) return false;
    }

    return true;
  });

  const sorted = [...matched];
  if (sort === 'price-asc') {
    sorted.sort((a, b) => {
      const pa = typeof a.verifiedMinUsd === 'number' ? a.verifiedMinUsd : Number.POSITIVE_INFINITY;
      const pb = typeof b.verifiedMinUsd === 'number' ? b.verifiedMinUsd : Number.POSITIVE_INFINITY;
      if (pa !== pb) return pa - pb;
      return b.editorialScore - a.editorialScore;
    });
  } else if (sort === 'price-desc') {
    sorted.sort((a, b) => {
      const pa = typeof a.verifiedMinUsd === 'number' ? a.verifiedMinUsd : -1;
      const pb = typeof b.verifiedMinUsd === 'number' ? b.verifiedMinUsd : -1;
      if (pa !== pb) return pb - pa;
      return b.editorialScore - a.editorialScore;
    });
  } else {
    sorted.sort((a, b) => {
      if (b.editorialScore !== a.editorialScore) return b.editorialScore - a.editorialScore;
      return a.title.localeCompare(b.title);
    });
  }

  return sorted;
}

/**
 * Slices a filtered catalog progressively for calm, non-overwhelming browsing.
 */
export function paginateDiscoveryItems(items, visibleLimit = 9) {
  const safeLimit = Math.max(1, Number(visibleLimit) || 9);
  const visible = items.slice(0, safeLimit);
  const remaining = Math.max(0, items.length - visible.length);
  return {
    visible,
    total: items.length,
    shown: visible.length,
    remaining,
    hasMore: remaining > 0,
  };
}

/**
 * Computes facet option counts across a catalog array for UI select/chip labels.
 */
export function computeFacetCounts(items) {
  const interests = {};
  const appeals = {};
  const giftTypes = {};
  const budgets = {};

  for (const item of items) {
    for (const i of item.interests || []) {
      interests[i] = (interests[i] || 0) + 1;
    }
    for (const a of item.appeals || []) {
      appeals[a] = (appeals[a] || 0) + 1;
    }
    if (item.giftType) {
      giftTypes[item.giftType] = (giftTypes[item.giftType] || 0) + 1;
    }
    if (item.budgetTier) {
      budgets[item.budgetTier] = (budgets[item.budgetTier] || 0) + 1;
    }
  }

  return { interests, appeals, giftTypes, budgets };
}
