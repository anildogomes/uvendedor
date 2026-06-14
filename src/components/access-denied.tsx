import { ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";

interface Props {
  title?: string;
  description?: string;
}

export function AccessDenied({
  title = "Acesso negado",
  description = "Você não tem permissão para acessar este recurso. Solicite liberação ao gestor da empresa.",
}: Props) {
  const { currentMembership } = useAuth();
  const company = currentMembership?.company?.name;
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center px-6 text-center">
      <div className="mb-4 grid h-14 w-14 place-items-center rounded-full bg-destructive/10 text-destructive">
        <ShieldAlert className="h-7 w-7" />
      </div>
      <h1 className="text-xl font-semibold">{title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{description}</p>
      {company && (
        <p className="mt-1 text-xs text-muted-foreground">Empresa: {company}</p>
      )}
      <Button
        className="mt-6"
        onClick={() => {
          // Marcador para integração futura (notificar gestor)
          alert("Pedido de permissão enviado ao gestor.");
        }}
      >
        Solicitar permissão ao gestor
      </Button>
    </div>
  );
}
