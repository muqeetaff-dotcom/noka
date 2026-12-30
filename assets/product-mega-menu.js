import { Component } from '@theme/component';
import { lockScroll, onAnimationEnd, unlockScroll } from '@theme/utilities';

/**
 * @typedef {object} Refs
 * @property {HTMLElement} surface
 * @property {HTMLElement} backdrop
 * @property {HTMLElement} categories
 * @property {HTMLElement} products
 * @property {HTMLElement} mount
 * @property {HTMLElement} scroll
 * @property {HTMLButtonElement} closeButton
 * @property {HTMLButtonElement} backButton
 * @property {HTMLAnchorElement} original
 * @property {HTMLTemplateElement[]} [templates]
 * @extends {Component<Refs>}
 */
class ProductMegaMenu extends Component {
  requiredRefs = ['surface', 'backdrop', 'categories', 'products', 'mount', 'scroll', 'closeButton', 'backButton', 'original'];

  #listeners;
  #header;
  #returnFocus;
  #trigger;
  #active;
  #opening;
  #closing = false;
  #open = false;
  #context;
  #placementObserver;
  #drawerObserver;
  #cards = new WeakMap();
  #collections = new Map();
  #motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  #mobile = window.matchMedia('(max-width: 749px)');

  connectedCallback() {
    super.connectedCallback();
    this.#connect();
  }

  updatedCallback() {
    super.updatedCallback();
    if (this.isConnected) {
      this.#finishClose(false);
      this.#connect();
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.#listeners?.abort();
    this.#finishClose(false);
  }

  #connect() {
    this.#listeners?.abort();
    this.#listeners = new AbortController();
    const { signal } = this.#listeners;
    this.#header = this.closest('header-component');
    if (!this.#header) return;

    this.#updateTriggers();
    this.#header.addEventListener('click', this.#onHeaderClick, { signal });
    this.#header.addEventListener('keydown', this.#onTriggerKeydown, { signal });
    this.addEventListener('click', this.#onMenuClick, { signal });
    this.addEventListener('pointerover', this.#onPointerOver, { signal });
    this.addEventListener('pointerout', this.#onPointerOut, { signal });
    document.addEventListener('keydown', this.#onKeydown, { signal });
    document.addEventListener('focusin', this.#onFocus, { signal });
    document.addEventListener('theme-drawer:open', this.#closeForDrawer, { signal });
    document.addEventListener('dialog:open', this.#closeForDrawer, { signal });
    document.addEventListener('open', this.#onAccountOpen, { capture: true, signal });
    document.addEventListener('shopify:section:unload', this.#onSectionUnload, { signal });
    this.#mobile.addEventListener('change', this.#onBreakpoint, { signal });
    this.#motion.addEventListener('change', this.#onMotionChange, { signal });
  }

  #getTrigger(target) {
    if (!(target instanceof Element)) return;
    const trigger = target.closest('[data-product-mega-trigger]');
    if (trigger instanceof HTMLAnchorElement && trigger.dataset.productMegaTrigger === this.id) return trigger;
  }

  #updateTriggers() {
    for (const candidate of this.#header?.querySelectorAll('[data-product-mega-trigger]') ?? []) {
      const trigger = this.#getTrigger(candidate);
      if (!trigger) continue;
      trigger.setAttribute('role', 'button');
      trigger.setAttribute('aria-controls', this.id);
      trigger.dataset.pmMotion = this.dataset.motion;
      trigger.setAttribute('aria-expanded', String(trigger === this.#trigger && !this.#closing));
    }
  }

  #onTriggerKeydown = (event) => {
    const trigger = this.#getTrigger(event.target);
    if (trigger && event.key === ' ') {
      event.preventDefault();
      trigger.click();
    }
  };

  #onHeaderClick = async (event) => {
    const trigger = this.#getTrigger(event.target);
    if (!trigger || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    if (this.#open && !this.#closing) {
      this.#close();
      return;
    }

    const drawer = trigger.closest('header-drawer');
    const signal = this.#listeners.signal;
    let returnFocus = trigger;
    if (drawer?.isOpen) {
      returnFocus = drawer.querySelector('summary');
      drawer.close();
      const panel = drawer.querySelector('.menu-drawer');
      if (panel) await onAnimationEnd(panel, undefined, { subtree: false });
    }
    if (signal.aborted || !trigger.isConnected) return;
    if (this.#closing) {
      this.#closing = false;
      this.#updateTriggers();
      this.#opening?.play();
      if (!this.refs.products.hidden) {
        this.#context?.add(() => this.#gsap?.to(this.refs.products, { opacity: 1, duration: this.#duration, overwrite: 'auto' }));
      }
      return;
    }
    if (!this.#open) this.#show(trigger, returnFocus);
  };

  #show(trigger, returnFocus) {
    const { surface, backdrop, categories, original, closeButton } = this.refs;
    const firstCategory = categories.querySelector('[data-pm-category]');
    const openWithProducts = !this.#mobile.matches && firstCategory instanceof HTMLButtonElement;
    this.#open = true;
    this.#trigger = trigger;
    this.#returnFocus = returnFocus;
    const theme = getComputedStyle(this);
    const accent = theme.getPropertyValue('--pm-cta-background').trim();
    const accentText = theme.getPropertyValue('--pm-cta-text').trim();
    if (accent && !accent.includes('var(')) trigger.style.setProperty('--pm-trigger-active', accent);
    if (accentText && !accentText.includes('var(')) trigger.style.setProperty('--pm-trigger-text', accentText);
    this.#updateTriggers();

    if (typeof surface.showPopover === 'function') surface.showPopover();
    else surface.dataset.open = '';
    lockScroll(surface);
    this.#place();
    this.#placementObserver = new ResizeObserver(this.#place);
    this.#placementObserver.observe(this.#header);
    window.addEventListener('resize', this.#place, { signal: this.#listeners.signal });

    const details = this.#header.querySelector('.menu-drawer-container');
    if (details) {
      this.#drawerObserver = new MutationObserver(() => {
        if (details.open) this.#closeForDrawer();
      });
      this.#drawerObserver.observe(details, { attributes: true, attributeFilter: ['open'] });
    }

    const fallback = this.#header.querySelector('.menu-list [data-product-mega-trigger]') ?? trigger;
    const replaced = fallback.closest('li')?.querySelector('[data-pm-original-links]');
    original.href = fallback.href;
    original.textContent = fallback.textContent.trim();
    const destinations = new Set(
      [...categories.querySelectorAll('a[href], [data-pm-url]')].map((item) => {
        if (item instanceof HTMLAnchorElement) return item.href;
        return new URL(item.dataset.pmUrl, document.baseURI).href;
      })
    );
    original.hidden = !fallback.hasAttribute('data-pm-original') || destinations.has(fallback.href);

    // Keep the previous Shop destinations available when the desktop entry is upgraded.
    if (replaced instanceof HTMLTemplateElement) {
      const fragment = replaced.content.cloneNode(true);
      for (const link of fragment.querySelectorAll('a')) {
        if (destinations.has(link.href)) link.remove();
        else {
          link.classList.add('product-mega__category');
          destinations.add(link.href);
        }
      }
      categories.querySelector('.product-mega__links').append(fragment);
      for (const link of categories.querySelectorAll('.product-mega__links > a')) link.dataset.pmLegacy = '';
    }

    if (openWithProducts) {
      this.#select(firstCategory, false);
      if (!this.refs.products.hidden) this.dataset.pmAttached = '';
    }

    const layout = surface.querySelector('.product-mega__layout');
    const gsap = this.#gsap;
    if (gsap && layout) {
      this.#context = gsap.context(() => {
        this.#opening = gsap.timeline({ onReverseComplete: () => this.#finishClose() })
          .from(backdrop, { opacity: 0, duration: this.#duration }, 0)
          .from(layout, { opacity: 0, y: -8, duration: this.#duration, ease: 'power2.out' }, 0);
      }, this);
    }
    (openWithProducts ? firstCategory : closeButton).focus({ preventScroll: true });
  }

  #place = () => {
    if (!this.#open || !this.#header) return;
    const { left, right, top, bottom } = this.#header.getBoundingClientRect();
    const { style } = this.refs.surface;
    style.setProperty('--pm-left', `${Math.max(8, left)}px`);
    style.setProperty('--pm-right', `${Math.min(window.innerWidth - 8, right)}px`);
    style.setProperty('--pm-top', `${Math.max(0, bottom)}px`);
    style.setProperty('--pm-header-cutout', `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${left}px ${top}px, ${left}px ${bottom}px, ${right}px ${bottom}px, ${right}px ${top}px, ${left}px ${top}px, 0 0)`);
  };

  get #gsap() {
    return this.dataset.motion === 'true' && !this.#motion.matches ? window.gsap : undefined;
  }

  get #duration() {
    return Number(this.dataset.speed) / 1000;
  }

  #onMenuClick = (event) => {
    if (!this.#open || !(event.target instanceof Element)) return;
    if (event.target === this.refs.backdrop || event.target.closest('[data-pm-close]')) {
      this.#close();
      return;
    }
    if (event.target.closest('[data-pm-back]')) {
      this.#resetCategory(true);
      return;
    }
    const category = event.target.closest('[data-pm-category]');
    if (category instanceof HTMLButtonElement) this.#select(category, true);
    else if (event.target.closest('a[href]')) this.#finishClose(true);
  };

  #select(category, focus) {
    if (!this.#open || this.#closing) return;
    const { products, mount, scroll, surface } = this.refs;
    if (category !== this.#active) {
      const id = category.dataset.pmCategory;
      let collection = this.#collections.get(id);
      if (!collection) {
        const template = this.refs.templates?.find((item) => item.dataset.category === id);
        if (!template) return;
        const fragment = template.content.cloneNode(true);
        collection = { heading: fragment.firstElementChild, grid: fragment.lastElementChild };
        this.#collections.set(id, collection);
      }
      const expand = products.hidden;
      this.#active?.setAttribute('aria-expanded', 'false');
      this.#active = category;
      category.setAttribute('aria-expanded', 'true');
      mount.replaceChildren(collection.heading);
      for (const card of scroll.querySelectorAll('.product-mega__card')) this.#cards.get(card)?.pause(0);
      scroll.replaceChildren(collection.grid);
      scroll.scrollTop = 0;
      products.hidden = false;
      const { collectionCta } = this.refs;
      if (collectionCta && category.dataset.pmUrl) {
        collectionCta.href = category.dataset.pmUrl;
        collectionCta.hidden = false;
      }
      surface.dataset.expanded = '';
      if (!this.#mobile.matches) this.dataset.pmAttached = '';

      if (expand && this.#gsap && this.#context) {
        const clipPath = getComputedStyle(this).direction === 'rtl' ? 'inset(0 0 0 100%)' : 'inset(0 100% 0 0)';
        this.#context.add(() => this.#gsap.fromTo(products, { clipPath, opacity: 0.85 }, {
          clipPath: 'inset(0 0 0 0)', opacity: 1, duration: this.#duration, ease: 'power2.out', overwrite: true,
          clearProps: 'clipPath,opacity',
        }));
      }
    }
    if (focus) mount.firstElementChild?.focus({ preventScroll: true });
  }

  #resetCategory(focus = false) {
    const active = this.#active;
    active?.setAttribute('aria-expanded', 'false');
    this.#active = undefined;
    this.refs.products.hidden = true;
    if (this.refs.collectionCta) this.refs.collectionCta.hidden = true;
    delete this.refs.surface.dataset.expanded;
    delete this.dataset.pmAttached;
    if (focus) active?.focus({ preventScroll: true });
  }

  #onPointerOver = (event) => {
    if (!this.#open || this.#closing || event.pointerType !== 'mouse' || !(event.target instanceof Element)) return;
    const category = event.target.closest('[data-pm-category]');
    if (category instanceof HTMLButtonElement && !this.#mobile.matches && !category.contains(event.relatedTarget)) {
      if (this.refs.products.contains(document.activeElement)) this.refs.closeButton.focus({ preventScroll: true });
      this.#select(category, false);
    }
    const card = event.target.closest('.product-mega__card');
    if (card && !card.contains(event.relatedTarget)) this.#animateCard(card);
  };

  #onPointerOut = (event) => {
    if (!(event.target instanceof Element)) return;
    const card = event.target.closest('.product-mega__card');
    if (card && !card.contains(event.relatedTarget)) this.#cards.get(card)?.reverse();
  };

  #animateCard(card) {
    const gsap = this.#gsap;
    if (!gsap || !this.#context) return;
    let timeline = this.#cards.get(card);
    if (!timeline) {
      this.#context.add(() => {
        timeline = gsap.timeline({ paused: true, defaults: { duration: this.#duration, ease: 'power2.out' } });
        timeline.to(card, { y: -Number(this.dataset.lift), '--pm-shadow-opacity': 0.2 }, 0);
        const image = card.querySelector('img');
        if (image) timeline.to(image, {
          y: -Number(this.dataset.imageLift),
          rotation: Number(this.dataset.rotation),
          scale: Number(this.dataset.scale),
        }, 0);
        this.#cards.set(card, timeline);
      });
    }
    timeline?.play();
  }

  #onKeydown = (event) => {
    if (this.#open && event.key === 'Escape') {
      event.preventDefault();
      this.#close();
    }
  };

  #onFocus = (event) => {
    if (this.#open && !this.contains(event.target) && !this.#getTrigger(event.target)) this.#finishClose(false);
  };

  #onBreakpoint = () => {
    if (this.#open) this.#finishClose(true);
  };

  #onMotionChange = () => {
    if (this.#open) this.#finishClose(true);
  };

  #onSectionUnload = (event) => {
    if (event.target instanceof Element && event.target.contains(this)) this.#finishClose(false);
  };

  #onAccountOpen = (event) => {
    if (event.target instanceof Element && event.target.matches('shopify-account')) this.#closeForDrawer();
  };

  #closeForDrawer = () => {
    if (this.#open) this.#finishClose(false);
  };

  #close() {
    if (!this.#open || this.#closing) return;
    this.#closing = true;
    this.#updateTriggers();
    if (!this.#opening?.progress()) {
      this.#finishClose();
      return;
    }
    if (!this.refs.products.hidden && this.#context && this.#gsap) {
      this.#context.add(() => this.#gsap.to(this.refs.products, { opacity: 0, duration: this.#duration * this.#opening.progress(), overwrite: 'auto' }));
    }
    this.#opening.reverse();
  }

  #finishClose(restore = true) {
    if (!this.#open) return;
    this.#open = false;
    this.#closing = false;
    this.#placementObserver?.disconnect();
    this.#drawerObserver?.disconnect();
    window.removeEventListener('resize', this.#place);
    this.#context?.revert();
    this.#context = this.#opening = undefined;
    this.#cards = new WeakMap();
    this.#resetCategory();
    this.refs.mount.replaceChildren();
    this.refs.scroll.replaceChildren();
    this.#collections.clear();
    this.refs.categories.querySelectorAll('[data-pm-legacy]').forEach((link) => link.remove());
    const { surface } = this.refs;
    if (typeof surface.hidePopover === 'function') surface.hidePopover();
    delete surface.dataset.open;
    unlockScroll(surface);
    this.#trigger?.style.removeProperty('--pm-trigger-active');
    this.#trigger?.style.removeProperty('--pm-trigger-text');
    this.#trigger = undefined;
    this.#updateTriggers();
    if (restore && this.#returnFocus?.getClientRects().length) this.#returnFocus.focus({ preventScroll: true });
    this.#returnFocus = undefined;
  }
}

if (!customElements.get('product-mega-menu')) customElements.define('product-mega-menu', ProductMegaMenu);
