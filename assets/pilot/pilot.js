const api = '/api/store-a';
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const money = (cents) => usd.format(cents / 100);

for (const gallery of document.querySelectorAll('[data-gallery]')) {
  const thumbs = [...gallery.querySelectorAll('[data-slide]')];
  const main = gallery.querySelector('[data-gallery-main] img');
  const source = thumbs.length ? thumbs.map((thumb) => thumb.querySelector('img')) : [main];
  const lightbox = gallery.querySelector('[data-lightbox]');
  let index = 0;

  function show(value) {
    index = (value + source.length) % source.length;
    const image = source[index];
    for (const target of [main, lightbox.querySelector('[data-lightbox-image]')]) {
      target.src = image.src;
      target.alt = image.alt;
      if (target !== main) target.sizes = '90vw';
      if (image.srcset) target.srcset = image.srcset;
      else target.removeAttribute('srcset');
    }
    thumbs.forEach((thumb, i) => thumb.setAttribute('aria-pressed', String(i === index)));
    gallery.querySelector('[data-gallery-caption]').textContent = image.dataset.caption || image.alt;
    gallery.querySelector('[data-gallery-count]').textContent = (index + 1) + ' / ' + source.length;
    const lbCount = lightbox.querySelector('[data-lightbox-count]');
    if (lbCount) lbCount.textContent = (index + 1) + ' / ' + source.length;
    lightbox.querySelector('[data-lightbox-caption]').textContent = image.dataset.caption || image.alt;
  }

  for (const thumb of thumbs) thumb.addEventListener('click', () => show(Number(thumb.dataset.slide)));
  for (const button of gallery.querySelectorAll('[data-gallery-prev]')) button.addEventListener('click', () => show(index - 1));
  for (const button of gallery.querySelectorAll('[data-gallery-next]')) button.addEventListener('click', () => show(index + 1));
  gallery.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      show(index + (event.key === 'ArrowRight' ? 1 : -1));
    }
  });
  for (const trigger of gallery.querySelectorAll('[data-gallery-expand]')) {
    trigger.addEventListener('click', () => {
      show(index);
      lightbox.showModal();
      lightbox.querySelector('[data-lightbox-close]').focus();
    });
  }
  lightbox.addEventListener('keydown', (event) => {
    if (source.length > 1 && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault();
      show(index + (event.key === 'ArrowRight' ? 1 : -1));
    }
  });
  lightbox.querySelector('[data-lightbox-close]').addEventListener('click', () => lightbox.close());
  lightbox.addEventListener('click', (event) => { if (event.target === lightbox) lightbox.close(); });
}

const cartDialog = document.querySelector('[data-cart]');
const cartLines = cartDialog?.querySelector('[data-cart-lines]');
const cartStatus = cartDialog?.querySelector('[data-cart-status]');
const cartLoading = cartDialog?.querySelector('[data-cart-loading]');
const cartSubtitle = cartDialog?.querySelector('[data-cart-subtitle]');
const checkout = cartDialog?.querySelector('[data-checkout]');
const purchases = document.querySelectorAll('[data-purchase]');
const reducedMotionCart = matchMedia('(prefers-reduced-motion: reduce)');
let currentCart;
let lastCartControl;
let active = false;
let initialCart;
let cartCloseTimer;

async function request(path, body) {
  const options = { cache: 'no-store', credentials: 'same-origin' };
  if (body) Object.assign(options, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SOG-Cart': '1' },
    body: JSON.stringify(body),
  });
  const response = await fetch(api + path, options);
  const payload = await response.json().catch(() => ({}));
  if (payload.cart) { currentCart = payload.cart; renderCart(); }
  if (!response.ok) throw new Error(payload.code || 'provider');
  return payload;
}

function message(error) {
  return ({
    stale: 'The cart changed. Check the latest cart and try again.',
    conflict: 'The cart changed. Check the latest cart and try again.',
    expired: 'This cart expired. Add your item again.',
    unavailable: 'That quantity is no longer available.',
    price_changed: 'A price changed. Review the updated cart before checking out.',
    uncertain: 'The shop could not confirm the change. Review the cart before trying again.',
    busy: 'The shop is busy. Try again in a moment.',
    disabled: 'Checkout is currently unavailable.',
  })[error.message] || 'The shop could not complete this request. Please try again.';
}

function setBusy(value) {
  active = value;
  if (!cartDialog) return;
  cartDialog.toggleAttribute('aria-busy', value);
  if (cartLoading) cartLoading.hidden = !value;
  for (const control of cartDialog.querySelectorAll('[data-cart-lines] button, [data-cart-continue]')) control.disabled = value;
  if (checkout) checkout.disabled = value || !currentCart?.checkoutEnabled;
  for (const purchase of purchases) purchase.dispatchEvent(new Event('pilot-cart-busy'));
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function createCartSvg(paths, size = 15) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of paths) {
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}

function renderCart() {
  if (!cartDialog || !cartLines || !currentCart) return;
  const lines = currentCart.lines;
  const totalCount = lines.reduce((sum, line) => sum + line.quantity, 0);
  const focused = cartLines.contains(document.activeElement) ? document.activeElement.dataset.focus : undefined;
  for (const badge of document.querySelectorAll('[data-cart-count]')) {
    badge.textContent = totalCount;
    badge.dataset.empty = totalCount === 0 ? 'true' : 'false';
  }
  for (const openBtn of document.querySelectorAll('[data-cart-open]')) {
    openBtn.setAttribute('aria-label', 'Open cart (' + totalCount + ')');
  }
  if (cartSubtitle) {
    cartSubtitle.textContent = totalCount
      ? totalCount + ' ' + (totalCount === 1 ? 'item' : 'items') + ' in bag'
      : 'Shopping bag';
  }
  cartDialog.querySelector('[data-cart-empty]').hidden = lines.length > 0;
  cartDialog.querySelector('[data-cart-totals]').hidden = !lines.length;
  cartDialog.querySelector('[data-cart-subtotal]').textContent = money(currentCart.subtotalCents) + ' USD';
  cartLines.replaceChildren();
  for (const line of lines) {
    const item = element('li', '', 'pilot-cart-line');
    const imageWrap = element('div', '', 'pilot-cart-thumb');
    imageWrap.setAttribute('aria-hidden', 'true');
    const fallback = () => imageWrap.replaceChildren(createCartSvg(['M6 7h12l2 14H4L6 7Z', 'M9 9V6a3 3 0 0 1 6 0v3'], 20));
    const images = [...new Set([line.imageUrl, line.fallbackImageUrl].filter(Boolean))];
    if (images.length) {
      const image = element('img');
      image.alt = '';
      image.width = 64;
      image.height = 64;
      image.loading = 'lazy';
      image.addEventListener('error', () => {
        if (images.length) image.src = images.shift();
        else fallback();
      });
      image.src = images.shift();
      imageWrap.append(image);
    } else {
      fallback();
    }

    const info = element('div', '', 'pilot-cart-info');
    const topRow = element('div', '', 'pilot-cart-line-top');
    topRow.append(
      element('strong', line.title, 'pilot-cart-line-title'),
      element('strong', money(line.quantity * line.unitCents), 'pilot-cart-line-price'),
    );
    info.append(topRow);
    if (line.variantLabel) info.append(element('small', line.variantLabel, 'pilot-cart-line-variant'));

    const controls = element('div', '', 'pilot-cart-line-controls');
    const stepper = element('div', '', 'pilot-cart-stepper');
    const minusBtn = element('button', '', 'pilot-cart-step-btn');
    minusBtn.type = 'button';
    minusBtn.disabled = active || line.quantity <= 1;
    minusBtn.dataset.focus = 'minus-' + line.variantId;
    minusBtn.setAttribute('aria-label', 'Decrease quantity of ' + line.title + ' ' + line.variantLabel);
    minusBtn.append(createCartSvg(['M5 12h14'], 14));
    minusBtn.addEventListener('click', () => {
      void changeCart({ action: 'change', variantId: line.variantId, quantity: Math.max(1, line.quantity - 1) }).catch(() => {});
    });

    const qtyReadout = element('span', String(line.quantity), 'pilot-cart-qty');
    const plusBtn = element('button', '', 'pilot-cart-step-btn');
    plusBtn.type = 'button';
    plusBtn.disabled = active || line.quantity >= 10;
    plusBtn.dataset.focus = 'plus-' + line.variantId;
    plusBtn.setAttribute('aria-label', 'Increase quantity of ' + line.title + ' ' + line.variantLabel);
    plusBtn.append(createCartSvg(['M5 12h14', 'M12 5v14'], 14));
    plusBtn.addEventListener('click', () => {
      void changeCart({ action: 'change', variantId: line.variantId, quantity: Math.min(10, line.quantity + 1) }).catch(() => {});
    });

    stepper.append(minusBtn, qtyReadout, plusBtn);

    const remove = element('button', 'Remove', 'pilot-cart-remove');
    remove.type = 'button';
    remove.disabled = active;
    remove.dataset.focus = 'remove-' + line.variantId;
    remove.setAttribute('aria-label', 'Remove ' + line.title + ' ' + line.variantLabel);
    remove.addEventListener('click', () => {
      void changeCart({ action: 'remove', variantId: line.variantId }).catch(() => {});
    });
    controls.append(stepper, remove);
    info.append(controls);
    item.append(imageWrap, info);
    cartLines.append(item);
  }
  if (checkout) checkout.disabled = active || !currentCart.checkoutEnabled;
  if (focused) {
    const target = [...cartLines.querySelectorAll('[data-focus]')].find((node) => node.dataset.focus === focused);
    (target || cartDialog.querySelector('[data-cart-close]')).focus({ preventScroll: true });
  }
}

async function loadCart() {
  if (!initialCart) initialCart = request('/cart').finally(() => { initialCart = undefined; });
  return initialCart;
}

async function changeCart(intent) {
  if (active) return;
  setBusy(true);
  if (cartStatus) cartStatus.textContent = '';
  try {
    if (!currentCart) await loadCart();
    await request('/cart', { ...intent, revision: currentCart.revision, operationId: crypto.randomUUID() });
  } catch (error) {
    if (cartStatus) cartStatus.textContent = message(error);
    throw error;
  } finally {
    setBusy(false);
  }
}

function openCart(control) {
  if (!cartDialog) return;
  if (cartCloseTimer) {
    clearTimeout(cartCloseTimer);
    cartCloseTimer = undefined;
  }
  cartDialog.dataset.state = 'open';
  if (!cartDialog.open) {
    lastCartControl = control;
    window.sogDialog?.lockBodyScroll();
    cartDialog.showModal();
    cartDialog.querySelector('[data-cart-close]')?.focus({ preventScroll: true });
  }
}

function closeCart() {
  if (!cartDialog || !cartDialog.open || cartDialog.dataset.state === 'closing') return;
  if (cartCloseTimer) {
    clearTimeout(cartCloseTimer);
    cartCloseTimer = undefined;
  }
  if (reducedMotionCart.matches) {
    cartDialog.close();
    return;
  }
  cartDialog.dataset.state = 'closing';
  cartCloseTimer = setTimeout(() => {
    cartCloseTimer = undefined;
    if (cartDialog.open) cartDialog.close();
  }, 220);
}

if (cartDialog) {
  for (const opener of document.querySelectorAll('[data-cart-open]')) {
    opener.addEventListener('click', async (event) => {
      openCart(event.currentTarget);
      if (!active) await loadCart().catch((error) => { if (cartStatus) cartStatus.textContent = message(error); });
    });
  }
  cartDialog.querySelector('[data-cart-close]')?.addEventListener('click', closeCart);
  cartDialog.querySelector('[data-cart-continue]')?.addEventListener('click', closeCart);
  cartDialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeCart();
  });
  cartDialog.addEventListener('click', (event) => { if (event.target === cartDialog) closeCart(); });
  cartDialog.addEventListener('close', () => {
    if (cartCloseTimer) {
      clearTimeout(cartCloseTimer);
      cartCloseTimer = undefined;
    }
    delete cartDialog.dataset.state;
    window.sogDialog?.unlockBodyScrollIfUnused();
    if (lastCartControl?.isConnected) lastCartControl.focus({ preventScroll: true });
  });
  loadCart().catch(() => {});

  checkout?.addEventListener('click', async () => {
    if (active || !currentCart?.checkoutEnabled) return;
    setBusy(true);
    if (cartStatus) cartStatus.textContent = '';
    try {
      const reply = await request('/checkout', { revision: currentCart.revision,
        operationId: crypto.randomUUID(), expectedSubtotalCents: currentCart.subtotalCents });
      const target = new URL(reply.checkoutUrl, location.origin);
      const localPreview = location.hostname === 'localhost' && target.origin === location.origin && target.pathname === '/pilot-checkout/';
      const fourthwall = target.origin === 'https://shop.scienceofgifts.com' && target.pathname === '/cart/checkout' &&
        /^[A-Za-z0-9_-]{1,128}$/.test(target.searchParams.get('cartId') || '') && target.searchParams.get('currency') === 'USD' &&
        [...target.searchParams.keys()].length === 2 && !target.username && !target.password && !target.hash;
      if (!localPreview && !fourthwall) throw new Error('invalid');
      location.assign(target.href);
    } catch (error) {
      if (cartStatus) cartStatus.textContent = message(error);
      setBusy(false);
    }
  });
}

for (const purchase of purchases) {
  const button = purchase.querySelector('[data-add]');
  const price = purchase.querySelector('[data-price]');
  const availability = purchase.querySelector('[data-availability]');
  const quantity = purchase.querySelector('[data-quantity]');
  const status = purchase.querySelector('[data-purchase-status]');
  const inputs = [...purchase.querySelectorAll('input[type="radio"]')];
  const selection = (name) => inputs.find((input) => input.dataset.storeOption === name && input.checked)?.value;
  let data;
  let selected;
  let productError = false;

  function update() {
    const color = selection('color');
    const size = selection('size');
    const colorLabel = purchase.querySelector('[data-option-label="color"]');
    if (colorLabel) colorLabel.textContent = color ? ': ' + color : ' (Select)';
    const sizeLabel = purchase.querySelector('[data-option-label="size"]');
    if (sizeLabel) sizeLabel.textContent = size ? ': ' + size : ' (Select)';
    selected = data?.variants.find((variant) => variant.size === size && variant.color === color);
    price.textContent = selected ? money(selected.unitCents) + ' USD' : price.dataset.initial;
    availability.textContent = selected ? (selected.quantity ? 'Available' : 'Out of stock') :
      data ? 'Select your options to see the price.' : productError ? 'Live pricing and stock are temporarily unavailable.' : 'Checking live availability…';
    quantity.max = Math.max(1, selected?.quantity || 10);
    quantity.value = Math.min(Number(quantity.max), Math.max(1, Math.floor(Number(quantity.value) || 1)));
    button.disabled = active || !selected?.quantity;
  }

  price.dataset.initial = price.textContent;
  const preset = purchase.id === 'purchase' ? new URLSearchParams(location.search).get('variant') : null;
  const options = JSON.parse(purchase.querySelector('[data-variant-options]').textContent);
  const presetVariant = options.find((variant) => variant.key === preset);
  if (presetVariant) {
    for (const input of inputs) input.checked = input.value === presetVariant[input.dataset.storeOption];
  }
  for (const input of inputs) input.addEventListener('change', update);
  quantity.addEventListener('change', update);
  purchase.querySelector('[data-quantity-minus]').addEventListener('click', () => { quantity.stepDown(); update(); });
  purchase.querySelector('[data-quantity-plus]').addEventListener('click', () => { quantity.stepUp(); update(); });
  purchase.addEventListener('pilot-cart-busy', update);
  update();
  request('/products/' + encodeURIComponent(purchase.dataset.slug)).then((product) => {
    if (!Array.isArray(product.variants)) throw new Error('provider');
    data = product;
    update();
  }).catch(() => { productError = true; update(); });
  button.addEventListener('click', async () => {
    if (button.disabled) return;
    status.textContent = '';
    try {
      await changeCart({ action: 'add', offerId: data.offerId, variantId: selected.id, quantity: Number(quantity.value) });
      status.textContent = 'Added to cart.';
      openCart(button);
    } catch (error) { status.textContent = message(error); }
  });
}
