(() => {
  const { gsap, ScrollTrigger } = window;
  const tag = 'noka-animations';
  if (!gsap?.registerPlugin || !gsap.context || !ScrollTrigger || customElements.get(tag)) return;

  gsap.registerPlugin(ScrollTrigger);

  // Future Liquid sections can wrap their content in <noka-animations>.
  // Editor replacements connect and disconnect automatically. Horizon morphs update in place.
  import('@theme/component')
    .then(({ Component }) => {
      if (customElements.get(tag)) return;

      class NokaAnimations extends Component {
        #context;

        connectedCallback() {
          super.connectedCallback();
          this.#initialize();
        }

        updatedCallback() {
          super.updatedCallback();
          if (this.isConnected) this.#initialize();
        }

        disconnectedCallback() {
          super.disconnectedCallback();
          this.#context?.revert();
          this.#context = undefined;
        }

        #initialize() {
          this.#context?.revert();
          this.#context = gsap.context(() => {
            // Add section-specific setup here. Return cleanup for non-GSAP resources.
          }, this);
        }
      }

      customElements.define(tag, NokaAnimations);
    })
    .catch((error) => console.warn('Could not initialize NOKA animations', error));
})();
