import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

// Evita aviso de SSR ao usar useLayoutEffect
const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

interface PortalSlotProps {
  /** id do elemento alvo no layout (desktop) */
  desktopId: string;
  /** id do elemento alvo dentro da própria pagina (tablet/mobile) */
  mobileId: string;
  children: ReactNode;
}

/**
 * Renderiza os filhos em um alvo externo: no cabecalho em telas de PC
 * (>= 1280px) e no proprio corpo da pagina em tablet/mobile.
 */
export function PortalSlot({ desktopId, mobileId, children }: PortalSlotProps) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const [isDesktop, setIsDesktop] = useState(false);

  useIsomorphicLayoutEffect(() => {
    const mq = window.matchMedia("(min-width: 1280px)");
    const update = () => {
      const desktop = mq.matches;
      setIsDesktop(desktop);
      setTarget(document.getElementById(desktop ? desktopId : mobileId));
    };
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, [desktopId, mobileId]);

  if (!target) return null;

  return createPortal(
    <div className={isDesktop ? "w-full max-w-xl" : "w-full"}>{children}</div>,
    target,
  );
}
