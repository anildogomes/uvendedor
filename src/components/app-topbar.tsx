import { useState } from "react";
import { Link, useRouterState, useParams } from "@tanstack/react-router";
import { Bell, Menu, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export function AppTopbar({ slug }: { slug: string }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [showMenu, setShowMenu] = useState(false);

  const isDashboard = pathname.startsWith(`/app/${slug}/dashboard`);

  return (
    <header className="sticky top-0 z-20 flex h-14 items-center justify-center border-b border-border bg-background/95 px-3 backdrop-blur md:h-16 md:px-5">
      <div className="flex items-center gap-3">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button asChild variant="ghost" size="icon" className="rounded-full" aria-label="Buscar">
              <Link to="/app/$slug/dashboard" params={{ slug }} className="flex flex-col items-center justify-center gap-0.5">
                <span className="relative flex items-center justify-center">
                  <Search className="h-5 w-5" />
                  <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-primary" aria-hidden />
                </span>
                <span className="text-[9px] font-medium leading-none">Buscar</span>
              </Link>
            </Button>
          </TooltipTrigger>
          <TooltipContent>Buscar</TooltipContent>
        </Tooltip>
      </div>

      <div className="flex items-center gap-1.5">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button asChild variant="ghost" size="icon" className="rounded-full" aria-label="Criar">
              <Link to="/app/$slug/orders/new" params={{ slug }} className="flex flex-col items-center justify-center gap-0.5">
                <span className="relative flex items-center justify-center">
                  <Plus className="h-5 w-5" />
                  <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-primary" aria-hidden />
                </span>
                <span className="text-[9px] font-medium leading-none">Criar</span>
              </Link>
            </Button>
          </TooltipTrigger>
          <TooltipContent>Criar</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" className="rounded-full" aria-label="Notificações">
              <Bell className="h-5 w-5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Notificações</TooltipContent>
        </Tooltip>
      </div>
    </header>
  );
}
