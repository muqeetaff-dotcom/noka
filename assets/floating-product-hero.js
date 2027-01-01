import { Component } from '@theme/component';

/**
 * @typedef {object} Refs
 * @property {HTMLElement[]} [floating] - Independently animated image wrappers.
 * @property {HTMLElement[]} [spinning] - Images that rotate continuously.
 * @property {HTMLElement[]} [wordOptions] - Hidden sizing copies of the configured words.
 * @property {HTMLElement} [word] - Visible typewriter text.
 * @property {HTMLElement} [underline] - Underline animated with the typewriter.
 * @property {HTMLElement} [cursor] - Optional typewriter cursor.
 * @property {HTMLButtonElement} [pause] - Motion control.
 * @extends {Component<Refs>}
 */
class FloatingProductHero extends Component {
  #listeners;
  #context;
  #observer;
  #animations = [];
  #visible = false;
  #userPaused = false;
  #wordElement;
  #firstWord = '';
  #reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  #mobile = window.matchMedia('(max-width: 749px)');

  connectedCallback() {
    super.connectedCallback();
    this.#connect();
  }

  updatedCallback() {
    super.updatedCallback();
    if (this.isConnected) this.#connect();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.#listeners?.abort();
    this.#disposeMotion();
  }

  #connect() {
    this.#listeners?.abort();
    this.#listeners = new AbortController();
    const { signal } = this.#listeners;
    this.#reducedMotion.addEventListener('change', this.#setupMotion, { signal });
    this.#mobile.addEventListener('change', this.#setupMotion, { signal });
    document.addEventListener('visibilitychange', this.#syncPlayback, { signal });

    // The global layout loads GSAP. Wait for deferred scripts if the section upgrades early.
    if (!window.gsap && document.readyState !== 'complete') {
      window.addEventListener('load', this.#setupMotion, { once: true, signal });
    }
    this.#setupMotion();
  }

  #setupMotion = () => {
    this.#disposeMotion();
    const gsap = window.gsap;
    if (this.dataset.animate !== 'true' || this.#reducedMotion.matches || !gsap?.context) return;

    this.#context = gsap.context(() => {
      for (const layer of this.refs.floating ?? []) {
        if (!layer.getClientRects().length) continue;
        const { x, y, rotation, duration, phase, direction } = layer.dataset;
        const distance = this.#mobile.matches ? 0.55 : 1;
        const seconds = Number(duration);
        if (!seconds) continue;

        const float = gsap.to(layer, {
          x: Number(x) * distance,
          y: Number(y) * distance * (direction === 'down' ? 1 : -1),
          rotation: Number(rotation) * distance,
          duration: seconds,
          repeat: -1,
          yoyo: true,
          ease: 'sine.inOut',
          paused: true,
        });
        float.totalTime(Number(phase) % (seconds * 2));
        this.#animations.push(float);
      }
      for (const picture of this.refs.spinning ?? []) {
        if (!picture.getClientRects().length) continue;
        const duration = Number(picture.dataset.duration);
        if (!duration) continue;

        const spin = gsap.to(picture, {
          rotation: '+=360',
          duration,
          repeat: -1,
          ease: 'none',
          paused: true,
        });
        spin.totalTime(Number(picture.dataset.phase) % duration);
        this.#animations.push(spin);
      }
      this.#buildTypewriter(gsap);
    }, this);

    if (!this.#animations.length) return;
    this.dataset.motionReady = '';
    if (this.refs.pause) this.refs.pause.hidden = false;

    if ('IntersectionObserver' in window) {
      this.#observer = new IntersectionObserver(([entry]) => {
        if (!entry) return;
        this.#visible = entry.isIntersecting;
        this.#syncPlayback();
      });
      this.#observer.observe(this);
    } else {
      this.#visible = true;
    }
    this.#syncPlayback();
  };

  #buildTypewriter(gsap) {
    const { word, wordOptions, underline, cursor } = this.refs;
    if (!word) return;

    const words = [...new Set(wordOptions?.map((item) => item.textContent.trim()).filter(Boolean))];
    if (!words.length) return;
    const typing = Number(this.dataset.typing) / 1000;
    const deleting = Number(this.dataset.deleting) / 1000;
    const hold = Number(this.dataset.hold) / 1000;
    if (typing <= 0 || deleting <= 0 || hold <= 0) return;

    this.#wordElement = word;
    this.#firstWord = words[0];
    const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
    const timeline = gsap.timeline({ paused: true, repeat: -1 });

    for (const text of [...words.slice(1), words[0]]) {
      const letters = segmenter ? Array.from(segmenter.segment(text), (part) => part.segment) : Array.from(text);
      const state = { count: 0 };
      timeline.to(state, { count: 1, duration: hold, ease: 'none' });
      // Read the preceding complete word from data instead of the animated DOM.
      const previousText = text === words[0] ? words.at(-1) : words[words.indexOf(text) - 1];
      const previous = segmenter ? Array.from(segmenter.segment(previousText), (part) => part.segment) : Array.from(previousText);
      this.#addWordTween(timeline, word, previous, deleting, true);
      if (underline) timeline.set(underline, { scaleX: 0.3 });
      const start = timeline.duration();
      this.#addWordTween(timeline, word, letters, typing, false);
      if (underline) timeline.to(underline, { scaleX: 1, duration: letters.length * typing, ease: 'sine.out' }, start);
    }

    this.#animations.push(timeline);
    if (cursor) {
      this.#animations.push(gsap.to(cursor, { opacity: 0, duration: 0.5, ease: 'steps(1)', repeat: -1, yoyo: true, paused: true }));
    }
  }

  #addWordTween(timeline, element, letters, interval, erase) {
    const count = { value: erase ? letters.length : 0 };
    timeline.to(count, {
      value: erase ? 0 : letters.length,
      duration: interval * letters.length,
      ease: 'none',
      snap: { value: 1 },
      onUpdate: () => {
        const text = letters.slice(0, count.value).join('');
        if (element.textContent !== text) element.textContent = text;
      },
    });
  }

  toggleMotion() {
    this.#userPaused = !this.#userPaused;
    this.#syncPlayback();
  }

  #syncPlayback = () => {
    const play = this.#visible && !document.hidden && !this.#userPaused;
    for (const animation of this.#animations) animation.paused(!play);
    this.toggleAttribute('data-motion-paused', this.#userPaused);
    const button = this.refs.pause;
    if (!button) return;
    const label = this.#userPaused ? button.dataset.playLabel : button.dataset.pauseLabel;
    if (label) button.setAttribute('aria-label', label);
  };

  #disposeMotion() {
    this.#observer?.disconnect();
    this.#observer = undefined;
    this.#context?.revert();
    this.#context = undefined;
    this.#animations = [];
    this.#visible = false;
    if (this.#wordElement) this.#wordElement.textContent = this.#firstWord;
    this.#wordElement = undefined;
    delete this.dataset.motionReady;
    const button = this.refs.pause;
    if (button) button.hidden = true;
  }
}

if (!customElements.get('floating-product-hero')) customElements.define('floating-product-hero', FloatingProductHero);
