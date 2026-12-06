import type { LucideIcon } from "lucide-react";
import { ChevronRight } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { cn } from "@/lib/utils";

export type ShortcutItem = {
  label: string;
  icon: LucideIcon;
  /** Cor sólida do bloco do ícone (padrão iOS: fundo chapado + glifo branco). */
  color: string;
  /** Destino interno (renderiza como link) ou ação (renderiza como botão). */
  to?: string;
  onClick?: () => void;
};

/**
 * Lista de acessos no padrão "Ajustes" do iOS, usado pelas páginas de seção
 * (Vendas, Produtos e Financeiro) no celular: cartão branco agrupado, ícones
 * quadrados de cor sólida com glifo branco, rótulo de 17px, fio de 0.5px
 * separando as linhas e chevron no lado direito.
 */
export function ShortcutList({
  items,
  className,
  ariaLabel,
  slug,
}: {
  items: ShortcutItem[];
  className?: string;
  ariaLabel?: string;
  slug?: string;
}) {
  return (
    <div
      className={cn(
        "overflow-hidden rounded-[12px] bg-white shadow-[0_0_0_0.5px_rgba(0,0,0,0.08)]",
        className,
      )}
      role="group"
      aria-label={ariaLabel}
    >
      {items.map(({ label, icon: Icon, color, to, onClick }, index) => {
        const inner = (
          <>
            <span className={cn("grid h-[30px] w-[30px] shrink-0 place-items-center rounded-[7px] text-white", color)}>
              <Icon className="h-[18px] w-[18px]" />
            </span>
            <span
              className={cn(
                "flex min-h-[48px] flex-1 items-center justify-between pr-3 text-[17px]",
                index > 0 && "border-t border-black/[0.08]",
              )}
            >
              {label}
              <ChevronRight className="h-[18px] w-[18px] shrink-0 text-black/25" />
            </span>
          </>
        );
        const cls =
          "flex w-full items-center gap-3 bg-white pl-4 text-left text-black transition active:bg-black/[0.06]";
        if (to) {
          return (
            <Link key={label} to={to} params={slug ? { slug } : undefined} className={cls}>
              {inner}
            </Link>
          );
        }
        return (
          <button key={label} type="button" onClick={onClick} className={cls}>
            {inner}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Cabeçalho das páginas de seção no celular: bloco de ícone quadrado com
 * gradiente + título grande, no mesmo desenho do cabeçalho de Vendas.
 */
export function SectionHeader({
  icon: Icon,
  title,
  from = "from-[#0a84ff]",
  to = "to-[#5e5ce6]",
}: {
  icon: LucideIcon;
  title: string;
  from?: string;
  to?: string;
}) {
  return (
    <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-3">
        <div
          className={cn(
            "grid h-12 w-12 shrink-0 place-items-center rounded-[16px] bg-gradient-to-br text-white shadow-[0_10px_24px_rgba(10,132,255,0.35)] lg:h-14 lg:w-14 lg:rounded-[18px]",
            from,
            to,
          )}
        >
          <Icon className="h-5 w-5 lg:h-6 lg:w-6" />
        </div>
        <div className="min-w-0">
          <h1 className="mt-0.5 text-[1.9rem] font-bold leading-tight tracking-[-0.045em] sm:text-3xl lg:text-[36px]">{title}</h1>
        </div>
      </div>
    </header>
  );
}
