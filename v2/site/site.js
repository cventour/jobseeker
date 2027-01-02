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
  if (reduce.matches || supportsScroll) return;

  root.classList.add("scrub");
  const targets = [...document.querySelectorAll("[data-scrub]")];
  let ticking = false;

  const progressFor = (el) => {
    const rect = el.getBoundingClientRect();
    const vh = window.innerHeight || 1;
    const start = vh * 0.92;
    const end = vh * 0.28;
    const raw = (start - rect.top) / (start - end);
    return Math.min(1, Math.max(0, raw));
  };

  const update = () => {
    ticking = false;
    for (const el of targets) {
      el.style.setProperty("--p", progressFor(el).toFixed(3));
    }
  };

  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(update);
  };

  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll);
  update();
})();
