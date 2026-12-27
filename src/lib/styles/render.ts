import type { StyleDefinition } from "./schema";

function stack(font: string, generic: string): string {
  return `"${font}", "DejaVu Sans", ${generic}`;
}

/** Add an alpha byte to #RRGGBB colors; rgba() values are returned unchanged. */
function alpha(color: string, value: number): string {
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) return color;
  const byte = Math.round(Math.max(0, Math.min(1, value)) * 255)
    .toString(16)
    .padStart(2, "0");
  return `${color}${byte}`;
}

function backgroundRule(style: StyleDefinition): string {
  const { bg, bgAlt, accent, text } = style.colors;
  const { kind, size, opacity, color, glow } = style.background;
  const patternColor = color ?? accent;
  const lineColor = color ?? text;
  const z = size;
  const hideGlow = glow ? "" : "\n#design .glow { display: none !important; }";
  let layer = "";
  let base = `background-color: ${bg};`;
  switch (kind) {
    case "gradient":
      layer =
        `background-image: radial-gradient(circle at 85% 12%, ${alpha(accent, 0.3)} 0%, transparent 42%), ` +
        `radial-gradient(circle at 8% 88%, ${alpha(accent, 0.18)} 0%, transparent 38%), ` +
        `linear-gradient(160deg, ${bg} 0%, ${bgAlt} 100%);`;
      break;
    case "grid":
      layer =
        `background-color: ${bg}; background-image: ` +
        `linear-gradient(${alpha(lineColor, opacity)} 1px, transparent 1px), ` +
        `linear-gradient(90deg, ${alpha(lineColor, opacity)} 1px, transparent 1px), ` +
        `linear-gradient(160deg, ${bg}, ${bgAlt}); ` +
        `background-size: ${z}px ${z}px, ${z}px ${z}px, 100% 100%;`;
      break;
    case "lines":
      layer =
        `background-color: ${bg}; background-image: ` +
        `repeating-linear-gradient(180deg, transparent 0, transparent ${z - 1}px, ${alpha(lineColor, opacity)} ${z - 1}px, ${alpha(lineColor, opacity)} ${z}px), ` +
        `linear-gradient(180deg, ${bgAlt}, ${bg});`;
      break;
    case "dots":
      layer =
        `background-color: ${bg}; background-image: ` +
        `radial-gradient(${alpha(patternColor, opacity)} 2px, transparent 2.2px), ` +
        `linear-gradient(160deg, ${bgAlt}, ${bg}); ` +
        `background-size: ${z}px ${z}px, 100% 100%;`;
      break;
    case "scanlines":
      layer =
        `background-color: ${bg}; background-image: ` +
        `repeating-linear-gradient(0deg, transparent 0, transparent ${z - 1}px, ${alpha(patternColor, opacity)} ${z - 1}px, ${alpha(patternColor, opacity)} ${z}px), ` +
        `linear-gradient(180deg, ${bgAlt}, ${bg});`;
      break;
    case "rays":
      layer =
        `background-color: ${bg}; background-image: ` +
        `conic-gradient(from 210deg at 50% 10%, transparent 0deg, ${alpha(patternColor, opacity)} 36deg, transparent 72deg, ${alpha(patternColor, opacity)} 120deg, transparent 170deg, ${alpha(patternColor, opacity)} 230deg, transparent 290deg, ${alpha(patternColor, opacity)} 330deg, transparent 360deg);`;
      break;
    case "solid":
    default:
      base = `background-color: ${bg}; background-image: linear-gradient(160deg, ${bg}, ${bgAlt});`;
      break;
  }
  return `
  #stage { background: ${bg}; }
  #stage::before {
    content: "";
    position: absolute;
    inset: 0;
    z-index: 0;
    pointer-events: none;
    ${base}
    ${layer}
  }
  #design { z-index: 1; }${hideGlow}
  #gk-transition {
    position: absolute;
    inset: 0;
    z-index: 5;
    pointer-events: none;
    background: ${style.colors.transition};
    opacity: 0;
  }
  .item, .column, .step, .cta, .badge, .eyebrow {
    border-radius: ${style.radius}px !important;
  }
  .bullet, .step-num {
    border-radius: ${Math.max(0, Math.round(style.radius * 0.55))}px !important;
  }
`;
}

/** Generated CSS variables and style-specific background rules for templates. */
export function buildStyleCss(style: StyleDefinition): string {
  const { colors, fonts } = style;
  return `
      :root {
        --bg: ${colors.bg};
        --bg-alt: ${colors.bgAlt};
        --accent: ${colors.accent};
        --accent-text: ${colors.accentText};
        --text: ${colors.text};
        --muted: ${colors.muted};
        --surface: ${colors.surface};
        --border: ${colors.border};
        --transition-color: ${colors.transition};
        --font-heading: ${stack(fonts.heading, "sans-serif")};
        --font-body: ${stack(fonts.body, "sans-serif")};
        --font-mono: ${stack(fonts.mono, "monospace")};
        --radius: ${style.radius}px;
      }
      html, body { font-family: var(--font-body); }
      h1, .number, .quote-text, .quote-mark, .column-label, .cta, .badge { font-family: var(--font-heading); }
      .subheadline, .item, .point, .step, .caption { font-family: var(--font-body); }
      .kicker, .eyebrow, .footer-mark, .author { font-family: var(--font-body); }
      ${backgroundRule(style)}`;
}

/** JSON injected into every composition so the GSAP wrapper applies style motion. */
export function buildStyleRuntimeConfig(style: StyleDefinition): string {
  return JSON.stringify({
    id: style.id,
    motion: style.motion,
    transition: style.transition,
  }).replace(/</g, "\\u003c");
}

/**
 * Shared runtime inserted into template HTML before the timeline script.
 * Wraps GSAP timeline.fromTo so a style's motion preset changes tempo, easing,
 * entrance transform, and stagger without per-style template branches.
 */
export function buildStyleRuntimeScript(style: StyleDefinition): string {
  return `<script>
(function () {
  var style = ${buildStyleRuntimeConfig(style)};
  window.__GERAKKATA_STYLE__ = style;
  function createBaseTimeline() {
    var tl = gsap.timeline({ paused: true });
    var rawFromTo = tl.fromTo.bind(tl);
    var m = style.motion;
    function entranceVars(from) {
      var next = Object.assign({}, from);
      if (m.entrance === "fade") {
        delete next.x; delete next.y; delete next.scale; delete next.rotation;
      } else if (m.entrance === "zoom") {
        delete next.x; delete next.y;
        if (next.scale === undefined) next.scale = 0.86;
      } else if (m.entrance === "slide") {
        delete next.y;
        if (next.x === undefined) next.x = -52;
      } else if (m.entrance === "blur") {
        delete next.x; delete next.y; next.filter = "blur(14px)";
      } else if (m.entrance === "snap") {
        if (typeof next.y === "number") next.y = next.y * 0.45;
        if (typeof next.scale === "number") next.scale = 1;
      }
      return next;
    }
    function toVars(to) {
      var next = Object.assign({}, to);
      if (typeof next.duration === "number") next.duration = next.duration / m.tempo;
      if (typeof next.stagger === "number") next.stagger = next.stagger * m.stagger;
      if (m.entrance === "slide" && next.x === undefined) next.x = 0;
      if (m.entrance === "zoom" && next.scale === undefined) next.scale = 1;
      if (m.entrance === "blur") next.filter = "blur(0px)";
      if (m.ease) next.ease = m.ease;
      return next;
    }
    tl.fromTo = function (target, fromVars, varTo, position) {
      rawFromTo(target, entranceVars(fromVars), toVars(varTo), position);
      return tl;
    };
    return { tl: tl, rawFromTo: rawFromTo };
  }
  window.createStyledTimeline = function () {
    var built = createBaseTimeline();
    var tl = built.tl;
    var t = style.transition;
    var dur = Math.max(0.05, t.durationMs / 1000);
    if (t.type === "wipe") {
      built.rawFromTo("#gk-transition", { opacity: 1, scaleX: 1, transformOrigin: "left center" }, { opacity: 0, scaleX: 0, duration: dur, ease: "power2.inOut" }, 0);
    } else if (t.type === "slide") {
      built.rawFromTo("#gk-transition", { opacity: 1, xPercent: 0 }, { opacity: 0, xPercent: -105, duration: dur, ease: "power3.inOut" }, 0);
    } else if (t.type === "zoom") {
      built.rawFromTo("#gk-transition", { opacity: 1, scale: 1 }, { opacity: 0, scale: 1.5, duration: dur, ease: "power2.out" }, 0);
    } else if (t.type === "glitch") {
      built.rawFromTo("#gk-transition", { opacity: 1, x: 0 }, { opacity: 0, x: 24, duration: dur, ease: "steps(8)" }, 0);
    } else if (t.type === "fade") {
      built.rawFromTo("#gk-transition", { opacity: 1 }, { opacity: 0, duration: dur, ease: "power1.out" }, 0);
    }
    return tl;
  };
})();
</script>`;
}
