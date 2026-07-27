const STORAGE_KEY = "theme"

/** Inlined in <head> so a stored dark theme is applied before first paint. */
export const themeInitScript = `try{if(localStorage.getItem("${STORAGE_KEY}")==="dark")document.documentElement.classList.add("dark")}catch(e){}`

export function toggleTheme() {
  const isDark = document.documentElement.classList.toggle("dark")
  localStorage.setItem(STORAGE_KEY, isDark ? "dark" : "light")
}
