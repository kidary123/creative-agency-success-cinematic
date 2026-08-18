/* ============================================================
   PRELOADER — cortina de entrada
   ------------------------------------------------------------
   Contador 0→100 sobre --brand-ink, recortado con el mismo corte
   diagonal que ya usa StatsBand (mismo lenguaje visual, no uno
   nuevo). Al llegar a 100 la cortina se desliza hacia arriba y
   descubre el hero justo cuando su cascada de entrada arranca.

   Progresivo a propósito:
     - Si JS no corre, `html.no-js [data-preloader]` se queda en
       `display:none` (regla en Preloader.astro) y el sitio se ve
       normal desde el primer pintado — nunca bloquea el contenido.
     - Con `prefers-reduced-motion: reduce` no hay contador ni
       barrido: la cortina se quita sin más.
   ============================================================ */

import gsap from 'gsap';

const DURATION_COUNT = 1.3;
const DURATION_WIPE = 1.0;
const HOLD = 0.15;

/**
 * @param onReveal Se llama justo cuando arranca el barrido, para
 * que la cascada de entrada del hero (`initMotion`) quede
 * sincronizada con la cortina abriéndose.
 */
export function initPreloader(onReveal?: () => void) {
  document.documentElement.classList.remove('no-js');

  const panel = document.querySelector<HTMLElement>('[data-preloader]');
  const countEl = panel?.querySelector<HTMLElement>('[data-preloader-count]');

  // Sin el nodo (o ya retirado por una navegación previa) no hay
  // nada que animar: se avisa igualmente para no dejar la página
  // esperando por un `initMotion()` que nunca llega.
  if (!panel) {
    onReveal?.();
    return;
  }

  const finish = () => {
    panel.remove();
    document.body.style.removeProperty('overflow');
  };

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (reduced) {
    finish();
    onReveal?.();
    return;
  }

  document.body.style.overflow = 'hidden';

  const proxy = { value: 0 };

  gsap
    .timeline({ onComplete: finish })
    .to(proxy, {
      value: 100,
      duration: DURATION_COUNT,
      ease: 'power2.out',
      onUpdate: () => {
        if (countEl) countEl.textContent = String(Math.round(proxy.value));
      },
    })
    // Pequeño respiro con el contador ya en 100 antes de abrir.
    .to({}, { duration: HOLD })
    .add(() => onReveal?.())
    .to(
      panel,
      {
        yPercent: -101,
        duration: DURATION_WIPE,
        ease: 'power4.inOut', // espejo de --ease-in-out-quart
      },
      '<',
    );
}
