import { cn } from "@/lib/utils";

/** Opções de ordenação compartilhadas pelas barras laterais de filtro. */
export const SORT_OPTIONS = [
  { value: "sku_asc", label: "Referência A–Z" },
  { value: "sku_desc", label: "Referência Z–A" },
  { value: "name_asc", label: "Descrição A–Z" },
  { value: "name_desc", label: "Descrição Z–A" },
  { value: "brand_asc", label: "Marca A–Z" },
  { value: "brand_desc", label: "Marca Z–A" },
  { value: "price_asc", label: "Menor preço" },
  { value: "price_desc", label: "Maior preço" },
];

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
}

/**
 * Controle segmentado compacto (grade/lista, disponível/todos),
 * alinhado à direita da linha de condição.
 */
export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  ariaLabel,
}: {
  value: T;
  onChange: (value: T) => void;
  options: SegmentedOption<T>[];
  ariaLabel: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="inline-grid grid-flow-col auto-cols-auto gap-0.5 rounded-lg bg-[#F1F5F9] p-px"
    >
      {options.map((option) => {
        const active = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "inline-flex h-7 min-w-0 items-center justify-center gap-1 rounded-md px-1.5 text-[11px] font-semibold outline-none transition focus-visible:ring-2 focus-visible:ring-emerald-600/30",
              active
                ? "bg-emerald-700 text-white shadow-[0_1px_3px_rgba(4,120,87,0.25)]"
                : "text-[#64748B] hover:bg-white/70 hover:text-emerald-700",
            )}
          >
            {option.icon}
            <span className="truncate">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Linha de condição: rótulo à esquerda e alternativas à direita. */
export function ConditionRow({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-8 items-center justify-between gap-2 border-b border-black/[0.06] py-1 last:border-b-0">
      <label htmlFor={id} className="shrink-0 text-[11px] font-medium leading-4 text-[#64748B]">
        {label}
      </label>
      <div className="flex min-w-0 flex-1 items-center justify-end">{children}</div>
    </div>
  );
}

/** Estilo do gatilho de select dentro das linhas de condição. */
export const filterTriggerClass =
  "h-7 w-full justify-end gap-1 rounded-md border-0 bg-transparent px-0 text-[12px] font-medium leading-4 text-emerald-700 shadow-none outline-none transition hover:bg-transparent hover:text-emerald-800 focus:ring-0 [&>span]:truncate [&>span]:text-right [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:shrink-0 [&>svg]:text-[#94A3B8]";

/** Cartão branco padrão das barras laterais de filtro. */
export const filterCardClass =
  "rounded-xl border border-black/[0.06] bg-white p-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)]";
