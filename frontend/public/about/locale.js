const lang =
  new URLSearchParams(location.search).get("lang") || navigator.language;
if (lang.startsWith("pt")) document.documentElement.lang = "pt-BR";
