import { Link } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export interface CrmNavRowProps {
  icon: LucideIcon;
  label: string;
  active?: boolean;
  expanded: boolean;
  href: string;
  params?: Record<string, string>;
  onNavigate: () => void;
}

export function CrmNavRow({ icon: Icon, label, active, expanded, href, params, onNavigate }: CrmNavRowProps) {
  const link = (
    <Link
      to={href as never}
      params={params as never}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      onClick={onNavigate}
      className={cn(
        "flex h-11 items-center gap-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sidebar-ring motion-reduce:transition-none",
        expanded ? "rounded-l-full pl-5 pr-4" : "justify-center rounded-lg",
        active
          ? "bg-sidebar-primary text-sidebar-primary-foreground"
          : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
      )}
    >
      <Icon className="size-5 shrink-0" strokeWidth={1.8} />
      {expanded && <span className="truncate">{label}</span>}
    </Link>
  );

  if (expanded) return link;
  return (
    <Tooltip delayDuration={150}>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}