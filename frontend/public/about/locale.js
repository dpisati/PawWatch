const lang =
  new URLSearchParams(location.search).get("lang") || navigator.language;
if (lang.startsWith("pt")) document.documentElement.lang = "pt-BR";

if (document.documentElement.lang === "pt-BR") {
  document.querySelectorAll('a[href$="/pawwatch/install"]').forEach((a) => {
    const link = new URL(a.href);
    link.searchParams.set("lang", "pt");
    a.href = link.href;
  });
}
