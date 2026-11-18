import { Moon, Sun } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";

/** Misma clave que el script inline de index.html (evita el parpadeo al cargar). */
const STORAGE_KEY = "copiloto-theme";

export function ThemeToggle() {
  const [isDark, setIsDark] = useState(() => document.documentElement.classList.contains("dark"));

  const toggle = () => {
    const next = !isDark;
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem(STORAGE_KEY, next ? "dark" : "light");
    } catch {
      // Sin almacenamiento (modo privado): el tema vale solo para esta visita.
    }
    setIsDark(next);
  };

  return (
    <Button
      aria-label={isDark ? "Cambiar a tema claro" : "Cambiar a tema oscuro"}
      onClick={toggle}
      size="icon"
      title={isDark ? "Tema claro" : "Tema oscuro"}
      variant="ghost"
    >
      {isDark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
    </Button>
  );
}
