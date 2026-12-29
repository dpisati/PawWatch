(() => {
  const root = document.documentElement;
  const key = "pawwatch.language";
  function language() {
    const code = new URLSearchParams(location.search).get("lang");
    if (code === "pt" || code === "pt-BR") return "pt-BR";
    if (code === "en") return "en";
    try {
      if (localStorage.getItem(key) === "pt-BR") return "pt-BR";
    } catch {}
    return "en";
  }

  // Resolve before the body is parsed, even when the browser prefers Portuguese.
  root.lang = language();
  document.addEventListener("DOMContentLoaded", () => {
    const links = document.querySelectorAll(".language a");
    function update() {
      document.querySelectorAll('a[href*="/pawwatch/install"]').forEach((a) => {
        const url = new URL(a.href);
        url.searchParams.set("lang", root.lang.slice(0, 2));
        a.href = url.href;
      });
      links.forEach((link) => {
        if (link.hreflang === root.lang) link.setAttribute("aria-current", "true");
        else link.removeAttribute("aria-current");
      });
    }
    update();
    links.forEach((link) => link.addEventListener("click", (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      const url = new URL(location.href);
      if (root.lang !== link.hreflang) {
        history.replaceState({ language: root.lang }, "", url);
        url.searchParams.set("lang", link.hreflang.slice(0, 2));
        history.pushState(null, "", url);
      }
      root.lang = link.hreflang;
      try { localStorage.setItem(key, root.lang); } catch {}
      update();
    }));
    window.addEventListener("popstate", (event) => {
      root.lang = event.state?.language || language();
      update();
    });
  });
})();
