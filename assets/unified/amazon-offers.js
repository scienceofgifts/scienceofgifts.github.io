const requests = new Map();
const displays = new Map();
const priceFormatter = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

function syncPriceElements(asin, formattedPrice) {
  const show = Boolean(formattedPrice);
  for (const sep of document.querySelectorAll(`[data-amazon-price-sep="${asin}"]`)) {
    sep.hidden = !show;
  }
  for (const meta of document.querySelectorAll(`[data-amazon-price-meta="${asin}"]`)) {
    meta.textContent = formattedPrice || '';
    meta.hidden = !show;
  }
  for (const saveBtn of document.querySelectorAll(`[data-amazon-save-price="${asin}"]`)) {
    if (show) saveBtn.dataset.price = formattedPrice;
    else delete saveBtn.dataset.price;
  }
}

function hideExpired() {
  for (const [element, entry] of displays) {
    if (entry.expiry > Date.now()) continue;
    element.replaceChildren();
    element.hidden = true;
    const cta = element.nextElementSibling?.querySelector('[data-amazon-cta]');
    if (cta) cta.textContent = 'Check Price';
    syncPriceElements(entry.asin, '');
    displays.delete(element);
  }
}

async function showOffer(element) {
  const asin = element.dataset.amazonOffer;
  if (!/^[A-Z0-9]{10}$/.test(asin)) return;
  const endpoint = element.dataset.endpoint + asin;
  if (!requests.has(endpoint)) {
    requests.set(endpoint, fetch(endpoint, { cache: 'no-store', credentials: 'omit' })
      .then(response => response.ok ? response.json() : null)
      .catch(() => null));
  }
  const data = await requests.get(endpoint);
  const item = data?.item;
  const offer = item?.product?.displayOffer;
  const refreshed = Date.parse(item?.refreshedAt);
  const expiry = Date.parse(item?.expiresAt);
  const now = Date.now();
  const notices = data?.notices;
  const maxCacheMs = Math.min(Number(data?.policy?.maxCacheSeconds) || 3600, 86400) * 1000;
  if (data?.marketplace !== 'www.amazon.com' || data.policy?.priceComparisonAllowed !== false ||
      item?.asin !== asin || item.status !== 'available' || offer?.price?.currency !== 'USD' ||
      !['in_stock', 'in_stock_scarce', 'lead_time', 'preorder'].includes(offer.availability) ||
      !Number.isFinite(offer.price.amount) || offer.price.amount <= 0 ||
      !(refreshed <= now && expiry > now && expiry - refreshed <= maxCacheMs) ||
      !['price', 'content', 'affiliate'].every(key => typeof notices?.[key] === 'string' && notices[key].trim())) return;

  const formattedPrice = priceFormatter.format(offer.price.amount);
  const availability = offer.availabilityMessage || offer.availability?.replaceAll('_', ' ');
  const timestamp = document.createElement('time');
  timestamp.dateTime = item.refreshedAt;
  timestamp.textContent = 'Updated ' + new Date(refreshed).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
  const disclosure = document.createElement('small');
  disclosure.textContent = Object.values(notices).filter(value => typeof value === 'string').join(' ');

  if (element.hasAttribute('data-amazon-compact')) {
    const summaryText = data.preview === true
      ? ['Local sample', availability].filter(Boolean).join(' · ')
      : availability;
    if (summaryText) {
      const summary = document.createElement('span');
      summary.className = 'amazon-offer-status';
      summary.textContent = summaryText;
      element.append(summary);
    }
    const metaRow = document.createElement('div');
    metaRow.className = 'amazon-offer-meta';
    const sep = document.createElement('span');
    sep.className = 'meta-sep';
    sep.setAttribute('aria-hidden', 'true');
    sep.textContent = ' · ';
    const terms = document.createElement('details');
    terms.className = 'amazon-price-details';
    const label = document.createElement('summary');
    label.textContent = 'Price Details';
    terms.append(label, disclosure);
    metaRow.append(timestamp, sep, terms);
    element.append(metaRow);
    const cta = element.nextElementSibling?.querySelector('[data-amazon-cta]');
    if (cta) cta.textContent = `View on Amazon · ${formattedPrice}`;
    syncPriceElements(asin, formattedPrice);
  } else {
    const summary = document.createElement('strong');
    summary.textContent = [formattedPrice + ' USD', availability].filter(Boolean).join(' · ');
    element.append(summary, document.createElement('br'), timestamp, document.createElement('br'), disclosure);
  }

  element.hidden = false;
  displays.set(element, { asin, expiry });
  setTimeout(hideExpired, Math.max(0, expiry - Date.now()));
}

for (const element of document.querySelectorAll('[data-amazon-offer]')) void showOffer(element);
document.addEventListener('visibilitychange', hideExpired);
