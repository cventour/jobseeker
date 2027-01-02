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
  const tablet = window.matchMedia("(max-width: 860px) and (min-width: 721px)");
  const layers = document.querySelector(".layers");
  const scene = document.querySelector(".layers .scene");
  const panels = [...document.querySelectorAll(".layers .panel")];
  const diagram = document.querySelector(".diagram");

  const clamp01 = (n) => Math.min(1, Math.max(0, n));
  const lerp = (a, b, t) => a + (b - a) * t;

  const bezier = (x1, y1, x2, y2, x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 40; i++) {
      const m = (lo + hi) / 2;
      const xm = 3 * (1 - m) * (1 - m) * m * x1 + 3 * (1 - m) * m * m * x2 + m * m * m;
      if (xm < x) lo = m;
      else hi = m;
    }
    const m = (lo + hi) / 2;
    return 3 * (1 - m) * (1 - m) * m * y1 + 3 * (1 - m) * m * m * y2 + m * m * m;
  };

  const layoutTop = (el) => {
    let top = 0;
    let node = el;
    while (node) {
      top += node.offsetTop;
      node = node.offsetParent;
    }
    return top - window.scrollY;
  };

  const diagramProgress = (el) => {
    const top = layoutTop(el);
    const vh = window.innerHeight || 1;
    return clamp01((vh * 0.94 - top) / (vh * 0.94 - vh * 0.28));
  };

  const sceneProgress = () => {
    const vh = window.innerHeight || 1;
    const sceneTop = layoutTop(scene);
    const sceneHeight = scene.offsetHeight;
    if (narrow.matches && sceneHeight >= vh * 0.5) {
      const start = vh * 0.9;
      const end = vh * 0.92 - sceneHeight;
      return clamp01((start - sceneTop) / (start - end));
    }
    return clamp01((vh * 0.95 - sceneTop) / (vh * 0.95 - vh * 0.2));
  };

  const desktopWindows = [
    [0.16, 1],
    [0.08, 0.92],
    [0, 0.84]
  ];
  const mobileWindows = [
    [0, 0.78],
    [0.06, 0.9],
    [0, 1]
  ];

  const desktopStart = [
    { dx: 404, dy: 184.67, s: 1.6, rx: 58, rz: -4, tz: -120 },
    { dx: 0, dy: 108.78, s: 1.6, rx: 58, rz: 0, tz: -60 },
    { dx: -404, dy: 149.78, s: 1.6, rx: 58, rz: 4, tz: 0 }
  ];
  const mobileStart = [
    { dy: 221.33, s: 1, rx: 55, rz: -3, tz: -100 },
    { dy: -21.61, s: 1, rx: 55, rz: 0, tz: -40 },
    { dy: -243.55, s: 1, rx: 55, rz: 3, tz: 60 }
  ];

  const poseFor = (index, p) => {
    const mobile = narrow.matches;
    const windows = mobile ? mobileWindows : desktopWindows;
    const [a, b] = windows[index];
    const u = clamp01((p - a) / (b - a));
    const e = bezier(0.45, 0, 0.25, 1, u);
    const vw = window.innerWidth || 1;

    if (mobile) {
      const panelW = tablet.matches ? Math.min(560, vw - 40) : vw - 40;
      const scaleY = panelW / 350;
      const h1 = panelW * 408 / 900;
      const h2 = panelW * 617 / 900;
      const endLeft = (vw - panelW) / 2;
      const endTop = index === 0 ? 150 : index === 1 ? 150 + h1 + 18 : 150 + h1 + 18 + h2 + 18;
      const start = mobileStart[index];
      return {
        left: endLeft,
        top: lerp(endTop + start.dy * scaleY, endTop, e),
        width: panelW,
        s: 1,
        rx: lerp(start.rx, 0, e),
        rz: lerp(start.rz, 0, e),
        tz: lerp(start.tz * scaleY, 0, e)
      };
    }

    const contentW = Math.min(1264, vw - 88);
    const panelW = (contentW - 64) / 3;
    const scale = panelW / 400;
    const endLeft = (vw - contentW) / 2 + index * (panelW + 32);
    const endTop = 120;
    const start = desktopStart[index];
    return {
      left: lerp(endLeft + start.dx * scale, endLeft, e),
      top: lerp(endTop + start.dy * scale, endTop, e),
      width: panelW,
      s: lerp(start.s, 1, e),
      rx: lerp(start.rx, 0, e),
      rz: lerp(start.rz, 0, e),
      tz: lerp(start.tz * scale, 0, e)
    };
  };

  const clearPanelInline = (panel) => {
    panel.style.removeProperty("left");
    panel.style.removeProperty("top");
    panel.style.removeProperty("width");
    panel.style.removeProperty("transform");
    panel.style.removeProperty("opacity");
  };

  const paintPanels = (p) => {
    const settled = p >= 1;
    for (let i = 0; i < panels.length; i++) {
      const panel = panels[i];
      const pose = poseFor(i, settled ? 1 : p);
      panel.style.left = pose.left.toFixed(2) + "px";
      panel.style.top = pose.top.toFixed(2) + "px";
      panel.style.width = pose.width.toFixed(2) + "px";
      panel.style.opacity = "1";
      if (settled) {
        panel.style.transform = "none";
      } else {
        panel.style.transform =
          "translateZ(" + pose.tz.toFixed(2) + "px) rotateX(" + pose.rx.toFixed(2) +
          "deg) rotateY(0deg) rotateZ(" + pose.rz.toFixed(2) + "deg) scale(" + pose.s.toFixed(4) + ")";
      }
    }
  };

  if (reduce.matches) {
    if (layers) layers.style.setProperty("--p", "1");
    if (diagram) diagram.style.setProperty("--p", "1");
    for (const panel of panels) clearPanelInline(panel);
    return;
  }

  root.classList.add("scrub");
  let ticking = false;

  const update = () => {
    ticking = false;
    if (diagram) {
      const p = diagramProgress(diagram);
      diagram.style.setProperty("--p", p.toFixed(3));
    }
    if (scene && panels.length) {
      const vw = window.innerWidth || 1;
      scene.style.perspective = narrow.matches ? "1100px" : Math.max(1400, vw * 1.25) + "px";
      const p = sceneProgress();
      if (layers) layers.style.setProperty("--p", p.toFixed(3));
      paintPanels(p);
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
  if ("IntersectionObserver" in window && scene) {
    const io = new IntersectionObserver(onScroll, { root: null, threshold: [0, 0.25, 0.5, 0.75, 1] });
    io.observe(scene);
  }
  update();

  if (supportsScroll) root.classList.remove("scrub");
})();
