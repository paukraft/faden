const STORAGE_KEY = "theme"

/** Inlined in <head> so a stored dark theme is applied before first paint. */
export const themeInitScript = `try{if(localStorage.getItem("${STORAGE_KEY}")==="dark")document.documentElement.classList.add("dark")}catch(e){}`

export function toggleTheme() {
  const root = document.documentElement

  // Transitions off for the flip, so every surface lands on the new theme in
  // the same frame — see `.theme-swap` in globals.css for why.
  root.classList.add("theme-swap")
  const isDark = root.classList.toggle("dark")
  // Reading layout repaints the new colours while transitions are still off;
  // lifting the block afterwards has nothing left to animate.
  void root.offsetHeight
  root.classList.remove("theme-swap")

  localStorage.setItem(STORAGE_KEY, isDark ? "dark" : "light")
}
