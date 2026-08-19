/* ============================================================
   MOTION — capa de animación con GSAP + ScrollTrigger
   ------------------------------------------------------------
   Filosofía: el HTML declara la INTENCIÓN con atributos
   (`data-animate="fade-up"`), no con clases de animación. Este
   archivo es el único que sabe de GSAP.

   El sistema tiene tres capas, y están pensadas para sumarse sin
   pisarse:

     1. ENTRADA (una vez)     `data-animate`, `data-reveal-lines`
        El contenido aparece cuando entra en pantalla. Se dispara
        una sola vez: repetirlo al subir se siente barato.

     2. CONTINUA (scrub)      `data-parallax`, `data-drift`,
                              `data-spin`, `data-clip`, `data-depth`
        Atada al scroll, no a un reloj. Es la que hace que la
        página se sienta viva MIENTRAS te desplazas, en vez de
        quedarse quieta entre sección y sección.

     3. REACTIVA              `data-magnetic`, `data-skew`
        Responde al cursor o a la velocidad del scroll.

   REGLA AL AÑADIR ATRIBUTOS: no pongas dos animaciones de
   TRANSFORM continuas en el MISMO nodo que ya tiene un `:hover`
   con transform en CSS. GSAP escribe un transform inline y gana
   siempre a la hoja de estilos. Por eso el parallax vive en los
   contenedores (`.scale__stage`, `.paths__figure`) y nunca en las
   capas que giran al pasar el ratón (`.card__shape`,
   `.paths__photo`, `.scale__layer--s3`).
   ============================================================ */

import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

/** Curva y tiempos por defecto — espejo de los tokens CSS. */
const EASE = 'expo.out';
const DURATION = 1.1;

type Recipe = {
  from: gsap.TweenVars;
  to: gsap.TweenVars;
};

/** Recetas disponibles vía data-animate="…" */
const recipes: Record<string, Recipe> = {
  'fade': {
    from: { opacity: 0 },
    to: { opacity: 1 },
  },
  'fade-up': {
    from: { opacity: 0, y: 40 },
    to: { opacity: 1, y: 0 },
  },
  'fade-down': {
    from: { opacity: 0, y: -40 },
    to: { opacity: 1, y: 0 },
  },
  'fade-in-left': {
    from: { opacity: 0, x: -48 },
    to: { opacity: 1, x: 0 },
  },
  'fade-in-right': {
    from: { opacity: 0, x: 48 },
    to: { opacity: 1, x: 0 },
  },
  /** Revelado con un punto de fuga sutil — bueno para imágenes */
  'reveal': {
    from: { opacity: 0, y: 64, scale: 0.98 },
    to: { opacity: 1, y: 0, scale: 1 },
  },
  /** Máscara vertical: el contenido "sube" desde detrás de un borde */
  'mask-up': {
    from: { opacity: 0, yPercent: 110 },
    to: { opacity: 1, yPercent: 0 },
  },
};

/**
 * Anima un elemento cuando entra al viewport.
 * `once: true` — no se repite al hacer scroll hacia arriba;
 * repetirlo se siente barato en una landing.
 */
function animateElement(el: HTMLElement) {
  const name = el.dataset.animate || 'fade-up';
  const delay = Number.parseFloat(el.dataset.delay ?? '0') || 0;

  // Contenedor stagger: anima a los hijos directos en cascada
  if (name === 'stagger') {
    const children = Array.from(el.children) as HTMLElement[];
    gsap.set(el, { opacity: 1 });
    gsap.fromTo(
      children,
      { opacity: 0, y: 32 },
      {
        opacity: 1,
        y: 0,
        duration: DURATION,
        ease: EASE,
        delay,
        stagger: Number.parseFloat(el.dataset.stagger ?? '0.08') || 0.08,
        scrollTrigger: { trigger: el, start: 'top 85%', once: true },
      },
    );
    return;
  }

  const recipe = recipes[name] ?? recipes['fade-up']!;

  gsap.fromTo(el, recipe.from, {
    ...recipe.to,
    duration: DURATION,
    ease: EASE,
    delay,
    scrollTrigger: { trigger: el, start: 'top 88%', once: true },
    // Limpia will-change al terminar: mantenerlo activo consume GPU
    onComplete: () => gsap.set(el, { clearProps: 'willChange' }),
  });
}

/* ============================================================
   REVELADO TIPOGRÁFICO POR LÍNEAS
   ============================================================ */

/**
 * Parte el texto de un elemento en líneas REALES —las que dibuja
 * el navegador, no las que uno cree que hay— y envuelve cada una
 * en un `<span>` con `overflow:hidden` para poder revelarla desde
 * detrás de su propio borde.
 *
 * Estrategia: se envuelve cada palabra, se lee su `offsetTop` para
 * saber qué palabras cayeron en la misma línea, y se reconstruye
 * el contenido agrupado. Hay que medir DESPUÉS de insertar, porque
 * dónde rompe cada línea depende del ancho real y de la fuente ya
 * cargada.
 *
 * Devuelve los elementos interiores (los que se mueven) o `null`
 * si el elemento no es apto.
 *
 * LIMITACIÓN DELIBERADA: solo actúa sobre elementos de texto plano.
 * Si el titular lleva markup dentro (`<strong>`, `<em>`, un enlace)
 * se devuelve `null` y quien llama recurre a un fade normal —
 * reconstruir el árbol preservando ese markup es frágil y no vale
 * lo que cuesta para tres titulares.
 */
function splitIntoLines(el: HTMLElement): HTMLElement[] | null {
  if (el.children.length > 0 && !el.dataset.splitDone) return null;

  // El texto original se guarda la primera vez: los re-splits por
  // cambio de ancho tienen que partir SIEMPRE del original, no del
  // resultado de la pasada anterior.
  if (!el.dataset.originalText) {
    const text = el.textContent ?? '';
    if (!text.trim()) return null;
    el.dataset.originalText = text;
  }

  const words = el.dataset.originalText.split(/\s+/).filter(Boolean);
  if (!words.length) return null;

  // ---- Pasada 1: una palabra por span, para poder medirlas ----
  el.textContent = '';
  const probes: HTMLElement[] = [];

  words.forEach((word, i) => {
    const span = document.createElement('span');
    span.textContent = word;
    el.appendChild(span);
    probes.push(span);
    if (i < words.length - 1) el.appendChild(document.createTextNode(' '));
  });

  // ---- Agrupar por posición vertical ----
  const lines: string[][] = [];
  let lastTop: number | null = null;

  probes.forEach((probe, i) => {
    const top = probe.offsetTop;
    // 2px de tolerancia: subíndices y glifos altos desplazan el
    // offsetTop un pelo dentro de la MISMA línea.
    if (lastTop === null || Math.abs(top - lastTop) > 2) {
      lastTop = top;
      lines.push([]);
    }
    lines[lines.length - 1]!.push(words[i]!);
  });

  // ---- Pasada 2: reconstruir agrupado por líneas ----
  el.textContent = '';
  const inners: HTMLElement[] = [];

  lines.forEach((line) => {
    const outer = document.createElement('span');
    outer.className = 'js-line';

    const inner = document.createElement('span');
    inner.className = 'js-line__inner';
    inner.textContent = line.join(' ');

    outer.appendChild(inner);
    el.appendChild(outer);
    inners.push(inner);
  });

  el.dataset.splitDone = 'true';
  return inners;
}

/**
 * Titulares que entran línea a línea, cada una subiendo desde
 * detrás de la anterior. Es el gesto más editorial del sistema y
 * por eso se reserva a los titulares de sección.
 *
 * Se re-parte al cambiar el ancho de ventana (las líneas rompen en
 * otro sitio). Si el revelado ya se había reproducido, las líneas
 * nuevas nacen en su posición final: volver a animarlas por
 * arrastrar la ventana sería un tic, no un efecto.
 */
function initLineReveal() {
  const targets = Array.from(
    document.querySelectorAll<HTMLElement>('[data-reveal-lines]'),
  );
  if (!targets.length) return;

  const played = new WeakSet<HTMLElement>();

  const build = (el: HTMLElement) => {
    const inners = splitIntoLines(el);

    // Titular con markup dentro: fade normal y a otra cosa.
    if (!inners) {
      gsap.set(el, { opacity: 1 });
      animateElement(el);
      return;
    }

    gsap.set(el, { opacity: 1 });

    if (played.has(el)) {
      gsap.set(inners, { yPercent: 0, opacity: 1 });
      return;
    }

    gsap.fromTo(
      inners,
      { yPercent: 108, opacity: 0 },
      {
        yPercent: 0,
        opacity: 1,
        duration: 1.15,
        ease: EASE,
        stagger: 0.085,
        scrollTrigger: { trigger: el, start: 'top 88%', once: true },
        onStart: () => played.add(el),
        onComplete: () => gsap.set(inners, { clearProps: 'willChange' }),
      },
    );
  };

  targets.forEach(build);

  // El re-split solo tiene sentido cuando cambia el ANCHO: en móvil
  // el alto del viewport oscila al aparecer y desaparecer la barra
  // del navegador, y reconstruir el titular en cada uno de esos
  // eventos es trabajo tirado.
  let lastWidth = window.innerWidth;
  let timer: number | undefined;

  window.addEventListener('resize', () => {
    if (window.innerWidth === lastWidth) return;
    lastWidth = window.innerWidth;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      targets.forEach(build);
      ScrollTrigger.refresh();
    }, 180);
  });
}

/* ============================================================
   CAPA CONTINUA — atada al scroll
   ============================================================ */

/** Parallax suave ligado al scroll. Uso: data-parallax="0.15" */
function initParallax() {
  const targets = document.querySelectorAll<HTMLElement>('[data-parallax]');

  targets.forEach((el) => {
    const strength = Number.parseFloat(el.dataset.parallax ?? '0.15') || 0.15;
    gsap.to(el, {
      yPercent: strength * 100,
      ease: 'none',
      scrollTrigger: {
        trigger: el.parentElement ?? el,
        start: 'top bottom',
        end: 'bottom top',
        scrub: true, // ata el progreso al scroll en vez de a un reloj
      },
    });
  });
}

/**
 * Deriva horizontal ligada al scroll. Uso: data-drift="0.04".
 * Da ritmo editorial a las filas (logos de prensa) sin convertirlas
 * en un marquee: el desplazamiento lo manda el usuario, no un
 * temporizador, así que en reposo la fila está quieta.
 */
function initDrift() {
  const targets = document.querySelectorAll<HTMLElement>('[data-drift]');

  targets.forEach((el) => {
    const strength = Number.parseFloat(el.dataset.drift ?? '0.04') || 0.04;
    gsap.fromTo(
      el,
      { xPercent: -strength * 100 },
      {
        xPercent: strength * 100,
        ease: 'none',
        scrollTrigger: {
          trigger: el.parentElement ?? el,
          start: 'top bottom',
          end: 'bottom top',
          scrub: true,
        },
      },
    );
  });
}

/**
 * Giro lento ligado al scroll. Uso: data-spin="10" (grados totales).
 * Pensado para la geometría del hero: el heptágono y sus formas son
 * el motivo del archivo, y hacerlos girar despacio mientras bajas
 * convierte un gráfico estático en algo que respira.
 */
function initSpin() {
  const targets = document.querySelectorAll<HTMLElement>('[data-spin]');

  targets.forEach((el) => {
    const degrees = Number.parseFloat(el.dataset.spin ?? '8') || 8;
    gsap.fromTo(
      el,
      { rotation: -degrees / 2 },
      {
        rotation: degrees / 2,
        ease: 'none',
        transformOrigin: '50% 50%',
        scrollTrigger: {
          trigger: el.parentElement ?? el,
          start: 'top bottom',
          end: 'bottom top',
          scrub: true,
        },
      },
    );
  });
}

/**
 * Revelado por máscara: la imagen se "abre" desde abajo mientras
 * entra, y su contenido va a contra-escala para que el encuadre se
 * asiente en vez de deslizarse. Scrubbed, así que el ritmo lo lleva
 * el usuario con la rueda.
 *
 * Uso: data-clip en el contenedor. La imagen interior se busca sola.
 */
function initClipReveal() {
  const targets = document.querySelectorAll<HTMLElement>('[data-clip]');

  targets.forEach((el) => {
    const media = el.querySelector<HTMLElement>('img, picture') ?? null;

    gsap.fromTo(
      el,
      { clipPath: 'inset(18% 0% 0% 0%)' },
      {
        clipPath: 'inset(0% 0% 0% 0%)',
        ease: 'none',
        scrollTrigger: {
          trigger: el,
          start: 'top 92%',
          end: 'top 45%',
          scrub: true,
        },
      },
    );

    if (!media) return;

    gsap.fromTo(
      media,
      { scale: 1.14 },
      {
        scale: 1,
        ease: 'none',
        scrollTrigger: {
          trigger: el,
          start: 'top 92%',
          end: 'top 40%',
          scrub: true,
        },
      },
    );
  });
}

/**
 * Profundidad entre secciones — la "transición" propiamente dicha.
 *
 * Mientras una sección sale por arriba, su CONTENIDO se aleja: baja
 * de opacidad y encoge un punto. La sección siguiente, que llega con
 * su propio color de fondo a sangre, parece montarse encima. El
 * resultado es una pila con perspectiva en vez de una tira de
 * bloques deslizándose.
 *
 * Va en el contenedor interior y NO en el `<section>`: la banda de
 * color tiene que seguir llegando a los bordes de la pantalla. Si se
 * escalara la sección entera, asomarían franjas del fondo del body
 * por los lados y se leería como un fallo, no como profundidad.
 */
function initDepth() {
  const targets = document.querySelectorAll<HTMLElement>('[data-depth]');

  targets.forEach((el) => {
    const section = el.closest('section') ?? el;

    // ---- ENTRADA: la sección sube a su sitio desde el fondo ----
    // Scrubbed, no una vez: mientras el usuario baja, SIEMPRE hay
    // algo moviéndose en pantalla. Es un gesto de contenedor, muy
    // corto y muy suave; el revelado del contenido de verdad lo
    // hacen los hijos con `data-animate`, a otra escala.
    gsap.fromTo(
      el,
      { y: 56, scale: 0.985 },
      {
        y: 0,
        scale: 1,
        ease: 'none',
        transformOrigin: '50% 100%',
        scrollTrigger: {
          trigger: section,
          start: 'top bottom',
          end: 'top 55%',
          scrub: true,
        },
      },
    );

    // ---- SALIDA: se aleja mientras la siguiente se monta encima ----
    // `immediateRender: false` es obligatorio aquí. Los dos tweens
    // escriben `y` y `scale` sobre el MISMO nodo, y un `gsap.to`
    // congela su valor de partida en el momento en que se crea. Sin
    // esta línea capturaría el y=56 que acaba de dejar el tween de
    // entrada y la salida arrancaría desde ahí, dando un salto. Con
    // ella, lee el valor real cuando el trigger se activa de verdad.
    gsap.to(el, {
      opacity: 0.25,
      scale: 0.94,
      y: -40,
      ease: 'none',
      immediateRender: false,
      transformOrigin: '50% 0%',
      scrollTrigger: {
        trigger: section,
        // Arranca cuando la sección ya lleva medio viewport subiendo,
        // no en cuanto toca el borde: si empieza antes, el contenido
        // se apaga mientras todavía se está leyendo.
        start: 'bottom 75%',
        end: 'bottom top',
        scrub: true,
      },
    });
  });
}

/* ============================================================
   CAPA REACTIVA — cursor y velocidad
   ============================================================ */

/**
 * Cuenta de 0 al valor final cuando el elemento entra en pantalla.
 * Uso: data-count sobre un nodo cuyo texto ya trae la cifra final
 * tal como debe leerse ("$ 3,000,000", "897%"...). Se detecta el
 * primer número, se anima, y se reconstruye el texto con su
 * prefijo/sufijo originales — así nunca hay que duplicar el valor
 * en un atributo aparte, y si JS no llega a correr (o el usuario
 * pide movimiento reducido, que deja esta función sin llamar) el
 * texto server-rendered ya es el correcto.
 */
function initCounters() {
  const targets = document.querySelectorAll<HTMLElement>('[data-count]');

  targets.forEach((el) => {
    const original = el.textContent ?? '';
    const match = original.match(/[\d,.]+/);
    if (!match || match.index === undefined) return;

    const digits = match[0];
    const target = Number.parseFloat(digits.replace(/,/g, ''));
    if (Number.isNaN(target)) return;

    const prefix = original.slice(0, match.index);
    const suffix = original.slice(match.index + digits.length);
    const withCommas = digits.includes(',');
    const proxy = { value: 0 };

    gsap.to(proxy, {
      value: target,
      duration: 1.6,
      ease: 'power2.out',
      scrollTrigger: { trigger: el, start: 'top 85%', once: true },
      onUpdate: () => {
        const rounded = Math.round(proxy.value);
        el.textContent = `${prefix}${withCommas ? rounded.toLocaleString('en-US') : rounded}${suffix}`;
      },
      // Vuelve al texto original exacto al terminar: evita cualquier
      // desajuste de redondeo con el valor tal como está escrito.
      onComplete: () => {
        el.textContent = original;
      },
    });
  });
}

/**
 * Botones que se desplazan levemente hacia el cursor al acercarse.
 * Uso: data-magnetic (opcional: data-magnetic="0.4" para la fuerza).
 * Solo en punteros finos con hover real — en táctil no aporta nada
 * y `mousemove` ni siquiera dispara igual.
 */
function initMagnetic() {
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

  const targets = document.querySelectorAll<HTMLElement>('[data-magnetic]');
  const MAX = 14; // tope en px: el desplazamiento nunca se siente como un salto

  targets.forEach((el) => {
    const strength = Number.parseFloat(el.dataset.magnetic ?? '0.35') || 0.35;
    const moveX = gsap.quickTo(el, 'x', { duration: 0.5, ease: 'power3.out' });
    const moveY = gsap.quickTo(el, 'y', { duration: 0.5, ease: 'power3.out' });

    el.addEventListener('mousemove', (event) => {
      const rect = el.getBoundingClientRect();
      const relX = event.clientX - (rect.left + rect.width / 2);
      const relY = event.clientY - (rect.top + rect.height / 2);
      moveX(gsap.utils.clamp(-MAX, MAX, relX * strength));
      moveY(gsap.utils.clamp(-MAX, MAX, relY * strength));
    });

    el.addEventListener('mouseleave', () => {
      moveX(0);
      moveY(0);
    });
  });
}

/**
 * Inclinación por velocidad de scroll. Cuanto más rápido bajas, más
 * se inclinan las imágenes marcadas; al soltar, vuelven solas.
 *
 * Es el detalle que más "vida" aporta por línea de código, pero se
 * pasa de rosca con nada: el tope son 4 grados y se aplica a las
 * piezas de media, nunca al texto (un párrafo torcido no se lee).
 *
 * Un solo ScrollTrigger global alimenta a todos los objetivos —
 * uno por elemento multiplicaría el trabajo en cada frame sin
 * cambiar el resultado.
 */
function initVelocitySkew() {
  const targets = gsap.utils.toArray<HTMLElement>('[data-skew]');
  if (!targets.length) return;

  const MAX = 4;
  const setters = targets.map((el) =>
    gsap.quickTo(el, 'skewY', { duration: 0.55, ease: 'power3.out' }),
  );

  ScrollTrigger.create({
    onUpdate: (self) => {
      // getVelocity() viene en px/s; /200 lo deja en un rango que se
      // nota sin marear, y el clamp corta los picos de la rueda.
      const skew = gsap.utils.clamp(-MAX, MAX, self.getVelocity() / 200);
      setters.forEach((set) => set(skew));
    },
  });
}

/* ============================================================
   TIPOGRAFÍA ATADA AL SCROLL
   ============================================================ */

/**
 * Parte el texto en caracteres sueltos, conservando los espacios
 * como nodos de texto normales.
 *
 * Los `<span>` se dejan EN LÍNEA a propósito, sin `inline-block`.
 * Dos motivos:
 *   - El corte de línea del navegador sigue las reglas del texto
 *     (UAX #14), y el borde de un elemento en línea no crea una
 *     oportunidad de corte por sí solo. Con los espacios fuera de
 *     los spans, el párrafo sigue rompiendo exactamente por donde
 *     rompía antes.
 *   - `inline-block` habría permitido cortar entre dos letras
 *     cualesquiera, partiendo palabras por la mitad.
 * Por eso este efecto anima SOLO opacidad: cualquier transform
 * necesitaría `inline-block` y se llevaría por delante la
 * maquetación del texto.
 */
function splitIntoChars(el: HTMLElement): HTMLElement[] | null {
  if (el.children.length > 0 && !el.dataset.charsDone) return null;

  if (!el.dataset.originalText) {
    const text = el.textContent ?? '';
    if (!text.trim()) return null;
    el.dataset.originalText = text;
  }

  const source = el.dataset.originalText;
  el.textContent = '';
  const chars: HTMLElement[] = [];

  for (const ch of source) {
    if (ch === ' ' || ch === '\n' || ch === '\t') {
      el.appendChild(document.createTextNode(' '));
      continue;
    }
    const span = document.createElement('span');
    span.className = 'js-char';
    span.textContent = ch;
    el.appendChild(span);
    chars.push(span);
  }

  el.dataset.charsDone = 'true';
  return chars.length ? chars : null;
}

/**
 * Titular que se ENCIENDE letra a letra conforme bajas: cada
 * carácter pasa de apagado a pleno según el scroll avanza por su
 * tramo. No aparece y ya está — el usuario controla el barrido con
 * la rueda, y si sube, se vuelve a apagar.
 *
 * Se reserva a dos titulares, no a todos. El gesto tiene peso y
 * repetirlo siete veces lo convertiría en un tic; los demás siguen
 * con el revelado por líneas, que es más rápido de leer.
 *
 * El suelo de opacidad es 0.3, no menos. El barrido se aprecia
 * igual —de 0.3 a 1 hay un salto claro— pero el titular se sigue
 * LEYENDO en cualquier punto del recorrido. Con 0.15, que es lo
 * primero que probé, alguien que pare el scroll a media pasada se
 * queda mirando un texto casi blanco sobre blanco: eso ya no es un
 * efecto, es un problema de contraste.
 */
function initScrubChars() {
  const targets = Array.from(
    document.querySelectorAll<HTMLElement>('[data-scrub-chars]'),
  );
  if (!targets.length) return;

  const build = (el: HTMLElement) => {
    const chars = splitIntoChars(el);
    if (!chars) return;

    gsap.set(el, { opacity: 1 });
    gsap.fromTo(
      chars,
      { opacity: 0.3 },
      {
        opacity: 1,
        ease: 'none',
        stagger: { each: 0.5, from: 'start' },
        scrollTrigger: {
          trigger: el,
          start: 'top 85%',
          end: 'top 35%',
          scrub: true,
        },
      },
    );
  };

  targets.forEach(build);
}

/**
 * Realza palabras concretas dentro de un párrafo.
 * Uso: data-keywords="Impact,Freedom,Profit"
 *
 * No es subrayar por subrayar: "Impact", "Freedom" y "Profit"
 * aparecen tanto en el copy del hero como en el de Scale Method, y
 * los siete valores del heptágono son de la misma familia. Marcarlos
 * hace visible un hilo que el texto ya tenía.
 *
 * Cada palabra se tiñe del púrpura de marca y se subraya con un
 * trazo que se dibuja al cruzar la pantalla. Como el subrayado es un
 * `::after` escalado en X, no ocupa sitio ni mueve el texto.
 */
function initKeywords() {
  const targets = document.querySelectorAll<HTMLElement>('[data-keywords]');

  targets.forEach((el) => {
    const words = (el.dataset.keywords ?? '')
      .split(',')
      .map((w) => w.trim())
      .filter(Boolean);
    if (!words.length) return;

    // Se recorren los nodos de TEXTO, no el innerHTML. Reescribir
    // innerHTML con un replace destruiría cualquier markup que el
    // párrafo ya tuviera y volvería a procesar lo ya envuelto.
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const textNodes: Text[] = [];
    let node: Node | null;
    while ((node = walker.nextNode())) textNodes.push(node as Text);

    // Se escapa cada palabra por si algún día lleva un carácter con
    // significado en una expresión regular.
    const pattern = new RegExp(
      `(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`,
      'g',
    );

    const marks: HTMLElement[] = [];

    textNodes.forEach((textNode) => {
      const text = textNode.nodeValue ?? '';
      if (!pattern.test(text)) return;
      pattern.lastIndex = 0;

      const frag = document.createDocumentFragment();
      let last = 0;
      let match: RegExpExecArray | null;

      while ((match = pattern.exec(text))) {
        if (match.index > last) {
          frag.appendChild(document.createTextNode(text.slice(last, match.index)));
        }
        const mark = document.createElement('span');
        mark.className = 'js-kw';
        mark.textContent = match[0];
        frag.appendChild(mark);
        marks.push(mark);
        last = match.index + match[0].length;
      }

      if (last < text.length) {
        frag.appendChild(document.createTextNode(text.slice(last)));
      }
      textNode.parentNode?.replaceChild(frag, textNode);
    });

    if (!marks.length) return;

    gsap.fromTo(
      marks,
      { '--kw': 0 },
      {
        '--kw': 1,
        ease: 'none',
        stagger: 0.12,
        scrollTrigger: {
          trigger: el,
          start: 'top 82%',
          end: 'top 45%',
          scrub: true,
        },
      },
    );
  });
}

/* ============================================================
   EFECTOS DE FIRMA POR SECCIÓN
   Cada uno existe porque encaja con lo que ESA sección cuenta,
   no porque tocara ponerle algo.
   ============================================================ */

/**
 * Dispersión radial: los hijos se abren hacia fuera desde el centro
 * de su contenedor mientras la sección se va, y vuelven al entrar.
 *
 * Se usa en los siete vértices del heptágono del hero y en los seis
 * pilares de Scale Method. En ambos casos el contenido YA es un
 * conjunto de etiquetas alrededor de un centro, así que abrirlas
 * hacia fuera es leer en voz alta lo que la composición dice: son
 * radios de una misma rueda.
 *
 * Cada hijo se mide una vez y guarda su propio vector respecto al
 * centro; no es un `scale` del contenedor, que movería también la
 * tipografía.
 */
function initRadiate() {
  const groups = document.querySelectorAll<HTMLElement>('[data-radiate]');

  groups.forEach((group) => {
    const amount = Number.parseFloat(group.dataset.radiate ?? '0.22') || 0.22;
    const children = Array.from(group.children) as HTMLElement[];
    if (!children.length) return;

    const section = group.closest('section') ?? group;
    const box = group.getBoundingClientRect();
    const cx = box.width / 2;
    const cy = box.height / 2;

    children.forEach((child) => {
      const r = child.getBoundingClientRect();
      // Vector desde el centro del grupo al centro del hijo.
      const dx = r.left - box.left + r.width / 2 - cx;
      const dy = r.top - box.top + r.height / 2 - cy;

      gsap.fromTo(
        child,
        { x: -dx * amount * 0.55, y: -dy * amount * 0.55, opacity: 0 },
        {
          x: 0,
          y: 0,
          opacity: 1,
          ease: 'none',
          scrollTrigger: {
            trigger: section,
            start: 'top 82%',
            end: 'top 40%',
            scrub: true,
          },
        },
      );

      gsap.to(child, {
        x: dx * amount,
        y: dy * amount,
        opacity: 0,
        ease: 'none',
        immediateRender: false,
        scrollTrigger: {
          trigger: section,
          start: 'bottom 70%',
          end: 'bottom top',
          scrub: true,
        },
      });
    });
  });
}

/**
 * Ensamblaje desde el centro: las capas se montan una tras otra
 * creciendo desde su punto medio.
 *
 * Es para el diagrama hexagonal de Scale Method, que en el archivo
 * son cuatro hexágonos concéntricos. Verlos aparecer de dentro hacia
 * fuera cuenta exactamente lo que la sección promete —un método que
 * se construye por capas— en vez de que el dibujo entero aparezca ya
 * hecho.
 */
function initAssemble() {
  const groups = document.querySelectorAll<HTMLElement>('[data-assemble]');

  groups.forEach((group) => {
    const children = Array.from(
      group.querySelectorAll<HTMLElement>('[data-assemble-item]'),
    );
    if (!children.length) return;

    gsap.fromTo(
      children,
      { scale: 0.35, opacity: 0, rotate: -12 },
      {
        scale: 1,
        opacity: 1,
        rotate: 0,
        duration: 1.2,
        ease: EASE,
        stagger: 0.13,
        transformOrigin: '50% 50%',
        scrollTrigger: { trigger: group, start: 'top 80%', once: true },
      },
    );
  });
}

/**
 * Convergencia lateral: el elemento entra desde su lado y se asienta.
 * Uso: data-converge="left" | "right".
 *
 * Las dos program cards son una pareja —"5 a 6 figuras" y "6 a 7"—,
 * así que entran desde bordes opuestos y se encuentran en el centro.
 * Es scrubbed, no una vez: el encuentro lo controla el usuario.
 */
function initConverge() {
  const targets = document.querySelectorAll<HTMLElement>('[data-converge]');

  targets.forEach((el) => {
    const dir = el.dataset.converge === 'right' ? 1 : -1;
    gsap.fromTo(
      el,
      { xPercent: 14 * dir, opacity: 0.15 },
      {
        xPercent: 0,
        opacity: 1,
        ease: 'none',
        scrollTrigger: {
          trigger: el,
          start: 'top 92%',
          end: 'top 52%',
          scrub: true,
        },
      },
    );
  });
}

/**
 * Entrada en escalera con giro: cada hijo llega con una inclinación
 * distinta que se resuelve al asentarse. Uso: data-stairs="6".
 *
 * En las cuatro tarjetas de Resources evita el efecto "cuatro cajas
 * idénticas apareciendo a la vez": llegan como una baraja que se
 * ordena.
 */
function initStairs() {
  const groups = document.querySelectorAll<HTMLElement>('[data-stairs]');

  groups.forEach((group) => {
    const tilt = Number.parseFloat(group.dataset.stairs ?? '5') || 5;
    const children = Array.from(group.children) as HTMLElement[];

    children.forEach((child, i) => {
      gsap.fromTo(
        child,
        {
          y: 90 + i * 22,
          rotate: i % 2 === 0 ? -tilt : tilt,
          opacity: 0,
        },
        {
          y: 0,
          rotate: 0,
          opacity: 1,
          duration: 1.2,
          ease: EASE,
          delay: i * 0.09,
          transformOrigin: '50% 100%',
          scrollTrigger: { trigger: group, start: 'top 85%', once: true },
        },
      );
    });
  });
}

/**
 * Foco por cercanía al centro: el elemento recupera su color cuando
 * pasa por el medio de la pantalla y vuelve a apagarse al alejarse.
 *
 * Los logos de prensa nacen en escala de grises al 72% —así está en
 * el diseño— y esto los enciende de uno en uno según cruzan el
 * centro. Es literalmente algo que aparece y desaparece mientras
 * bajas, y usa el estado que el archivo ya definía para el hover.
 */
function initSpotlight() {
  const targets = document.querySelectorAll<HTMLElement>('[data-spotlight]');

  targets.forEach((el) => {
    const media = el.querySelector<HTMLElement>('img') ?? el;

    gsap.fromTo(
      media,
      { filter: 'grayscale(1)', opacity: 0.72 },
      {
        filter: 'grayscale(0)',
        opacity: 1,
        ease: 'none',
        // `yoyo` sobre el propio recorrido: se enciende al subir hacia
        // el centro y se apaga al pasarlo, sin escribir dos tweens.
        scrollTrigger: {
          trigger: el,
          start: 'top 72%',
          end: 'top 38%',
          scrub: true,
        },
      },
    );

    gsap.to(media, {
      filter: 'grayscale(1)',
      opacity: 0.72,
      ease: 'none',
      immediateRender: false,
      scrollTrigger: {
        trigger: el,
        start: 'top 34%',
        end: 'top 2%',
        scrub: true,
      },
    });
  });
}

/**
 * Realce secuencial: cada hijo se enciende al cruzar su umbral y se
 * atenúa cuando le toca al siguiente.
 *
 * Las cuatro cifras de la banda de datos se leen así de una en una,
 * que es como se cuentan en voz alta. Sin esto, las cuatro compiten
 * por la misma mirada.
 */
function initRelay() {
  const groups = document.querySelectorAll<HTMLElement>('[data-relay]');

  groups.forEach((group) => {
    const children = Array.from(group.children) as HTMLElement[];

    children.forEach((child) => {
      gsap.fromTo(
        child,
        { opacity: 0.32, x: -18 },
        {
          opacity: 1,
          x: 0,
          ease: 'none',
          scrollTrigger: {
            trigger: child,
            start: 'top 88%',
            end: 'top 62%',
            scrub: true,
          },
        },
      );
    });
  });
}

/**
 * Aparición con rebote. Uso: data-pop.
 * Reservado a las piezas circulares —insignias y discos— porque un
 * rebote sobre una forma redonda se lee como peso, y sobre un
 * rectángulo como un error de sincronía.
 */
function initPop() {
  const targets = document.querySelectorAll<HTMLElement>('[data-pop]');

  targets.forEach((el) => {
    gsap.fromTo(
      el,
      { scale: 0, opacity: 0 },
      {
        scale: 1,
        opacity: 1,
        duration: 0.9,
        ease: 'back.out(1.7)',
        transformOrigin: '50% 50%',
        scrollTrigger: { trigger: el, start: 'top 92%', once: true },
      },
    );
  });
}

/**
 * Las formas flotantes de fondo: cada una entra y sale en su propio
 * tramo del documento, así que nunca coinciden todas en pantalla.
 *
 * El giro y el parallax los llevan `initSpin` e `initParallax` por
 * los atributos que ya trae el componente; esto solo se ocupa del
 * aparecer y desaparecer, que es lo que las hace sentirse vivas en
 * vez de pegadas al fondo.
 */
function initFloaters() {
  const targets = document.querySelectorAll<HTMLElement>('[data-floater]');

  targets.forEach((el) => {
    // Cada pieza declara su techo de opacidad: las de contorno
    // necesitan bastante más que las rellenas para verse, porque
    // solo pintan un trazo de un píxel.
    const max = Number.parseFloat(el.dataset.floaterMax ?? '0.1') || 0.1;

    gsap.fromTo(
      el,
      { opacity: 0 },
      {
        opacity: max,
        ease: 'none',
        scrollTrigger: {
          trigger: el,
          start: 'top bottom',
          end: 'top 55%',
          scrub: true,
        },
      },
    );

    gsap.to(el, {
      opacity: 0,
      ease: 'none',
      immediateRender: false,
      scrollTrigger: {
        trigger: el,
        start: 'bottom 45%',
        end: 'bottom top',
        scrub: true,
      },
    });
  });
}

/** Hilo de progreso del scroll. `scaleX` para no provocar reflow. */
function initProgress() {
  const bar = document.querySelector<HTMLElement>('[data-progress]');
  if (!bar) return;

  // `start: 0` + `end: 'max'` en vez de un elemento como trigger.
  // Con `document.documentElement` de trigger el rango sale mal
  // medido —su caja ya es el documento entero— y la barra se queda
  // clavada en el 100% desde el primer frame.
  gsap.to(bar, {
    scaleX: 1,
    ease: 'none',
    scrollTrigger: {
      start: 0,
      end: 'max',
      scrub: 0.3,
    },
  });
}

/** Marca la barra de navegación una vez que salimos del hero. */
function initNavState() {
  const nav = document.querySelector<HTMLElement>('[data-nav]');
  if (!nav) return;

  ScrollTrigger.create({
    start: 'top -80',
    end: 99999,
    onToggle: (self) => nav.classList.toggle('is-scrolled', self.isActive),
  });
}

export function initMotion() {
  document.documentElement.classList.remove('no-js');

  // gsap.matchMedia respeta prefers-reduced-motion y hace el revert
  // automático: si el usuario cambia la preferencia, todo se limpia.
  const mm = gsap.matchMedia();

  mm.add(
    {
      motionOk: '(prefers-reduced-motion: no-preference)',
      motionReduced: '(prefers-reduced-motion: reduce)',
    },
    (context) => {
      const { motionOk } = context.conditions as { motionOk: boolean };

      const animated = document.querySelectorAll<HTMLElement>('[data-animate]');
      const lines = document.querySelectorAll<HTMLElement>(
        '[data-reveal-lines], [data-scrub-chars]',
      );

      if (!motionOk) {
        // Sin movimiento: el contenido simplemente aparece. Los
        // titulares no se parten —ni por líneas ni por letras—, así
        // que el texto se queda tal cual llegó del servidor y no hay
        // nada que restaurar.
        gsap.set(animated, { opacity: 1, clearProps: 'transform,willChange' });
        gsap.set(lines, { opacity: 1 });
        return;
      }

      animated.forEach(animateElement);

      initLineReveal();
      initScrubChars();
      initKeywords();
      initParallax();
      initDrift();
      initSpin();
      initClipReveal();
      initDepth();

      // Firma de cada sección
      initRadiate();
      initAssemble();
      initConverge();
      initStairs();
      initSpotlight();
      initRelay();
      initPop();
      initFloaters();

      initCounters();
      initMagnetic();
      initVelocitySkew();
      initProgress();

      // Todo lo de arriba mide posiciones al crearse. Las fuentes web
      // llegan después del primer pintado y cambian el alto de cada
      // bloque, así que sin este refresco los triggers se quedan
      // apuntando a coordenadas viejas y los efectos disparan donde
      // no toca.
      document.fonts?.ready.then(() => ScrollTrigger.refresh());
    },
  );

  // Fuera del matchMedia: el estado de la nav no es decorativo,
  // debe funcionar aunque el usuario pida movimiento reducido.
  initNavState();
}
