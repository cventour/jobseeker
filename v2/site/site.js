(() => {
  const root = document.documentElement;
  root.classList.add("js");

  const menuBtn = document.querySelector(".menu-btn");
  const nav = document.querySelector("#site-nav");
  if (menuBtn && nav) {
    menuBtn.addEventListener("click", () => {
      const open = menuBtn.getAttribute("aria-expanded") === "true";
      menuBtn.setAttribute("aria-expanded", String(!open));
      nav.classList.toggle("open", !open);
    });
  }

  const phone = window.matchMedia("(max-width: 720px)");
  const sendBtn = document.querySelector("[data-send-computer]");
  const sendStatus = document.querySelector("[data-send-status]");
  if (sendBtn) {
    sendBtn.addEventListener("click", async (event) => {
      if (!phone.matches) return;
      event.preventDefault();
      const url = location.origin + location.pathname;
      try {
        if (navigator.share) {
          await navigator.share({ title: "JobSeeker", text: "Open JobSeeker on your computer", url });
          return;
        }
        await navigator.clipboard.writeText(url);
        if (sendStatus) sendStatus.textContent = "Link copied. Open it on your computer.";
      } catch (err) {
        if (err && err.name === "AbortError") return;
        if (sendStatus) sendStatus.textContent = "Copy this page address and open it on your computer.";
      }
    });
  }

  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  const supportsScroll = CSS.supports("animation-timeline: view()");
  const narrow = window.matchMedia("(max-width: 860px)");
  const layers = document.querySelector(".layers");
  const panels = [...document.querySelectorAll(".layers .panel")];
  const targets = [...document.querySelectorAll("[data-scrub]")];

  const clamp01 = (n) => Math.min(1, Math.max(0, n));

  const sectionProgress = (el) => {
    const target = el.classList.contains("layers") ? el.querySelector(".scene") || el : el;
    const rect = target.getBoundingClientRect();
    const vh = window.innerHeight || 1;
    // Keep the desktop stack tilting while the panels are on screen, then settle.
    const start = vh * 0.98;
    const end = vh * 0.22;
    return clamp01((start - rect.top) / (start - end));
  };

  const layoutCenter = (el) => {
    let top = 0;
    let node = el;
    while (node) {
      top += node.offsetTop;
      node = node.offsetParent;
    }
    return top - window.scrollY + el.offsetHeight / 2;
  };

  const panelProgress = (el) => {
    const vh = window.innerHeight || 1;
    // Use the untransformed layout box so the tilt cannot stall just short of flat.
    const center = layoutCenter(el);
    const start = vh * 1.02;
    const end = vh * 0.55;
    return clamp01((start - center) / (start - end));
  };

  const clearPanelMotion = (panel) => {
    panel.style.removeProperty("--pp");
    panel.style.removeProperty("transform");
    panel.style.removeProperty("opacity");
    panel.classList.remove("is-settled");
  };

  const paintPanel = (panel, p) => {
    const settled = p >= 1;
    panel.style.setProperty("--pp", settled ? "1" : p.toFixed(3));
    panel.classList.toggle("is-settled", settled);
    if (settled) {
      panel.style.transform = "none";
      panel.style.opacity = "1";
      return;
    }
    const tilt = 1 - p;
    panel.style.transform =
      "rotateX(" + (tilt * 30).toFixed(2) + "deg) rotateY(" + (tilt * -15).toFixed(2) +
      "deg) translateY(" + (tilt * 60).toFixed(2) + "px) scale(" + (0.9 + p * 0.1).toFixed(3) + ")";
    panel.style.opacity = (0.4 + p * 0.6).toFixed(3);
  };

  const flattenPanels = () => {
    for (const panel of panels) {
      panel.style.setProperty("--pp", "1");
      panel.classList.add("is-settled");
      panel.style.transform = "none";
      panel.style.opacity = "1";
    }
  };

  if (reduce.matches) {
    if (layers) layers.style.setProperty("--p", "1");
    flattenPanels();
    return;
  }

  root.classList.add("scrub");
  let ticking = false;

  const update = () => {
    ticking = false;
    for (const el of targets) {
      const p = sectionProgress(el);
      el.style.setProperty("--p", p.toFixed(3));
      el.classList.toggle("is-settled", p >= 1);
    }
    if (narrow.matches) {
      for (const panel of panels) paintPanel(panel, panelProgress(panel));
    } else {
      for (const panel of panels) clearPanelMotion(panel);
    }
  };

  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(update);
  };

  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll);
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", onScroll);
    window.visualViewport.addEventListener("scroll", onScroll, { passive: true });
  }
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver(onScroll, { root: null, threshold: [0, 0.2, 0.4, 0.6, 0.8, 1] });
    if (layers) io.observe(layers);
    for (const panel of panels) io.observe(panel);
  }
  update();

  if (supportsScroll) root.classList.remove("scrub");
})();
