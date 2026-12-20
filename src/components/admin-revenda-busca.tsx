import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Search, Store, Package, FileText, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  buscarRevenda,
  listRevendaEmpresas,
  type RevendaResultado,
} from "@/lib/admin-revenda.functions";

const TODAS = "__todas__";

/**
 * Copia da pagina de busca do CRM das distribuidoras, usada na aba Revenda
 * do gerenciador do SaaS (botao Buscar fixado e indicado no cabecalho).
 */
export default function AdminRevendaBusca() {
  const listFn = useServerFn(listRevendaEmpresas);
  const buscaFn = useServerFn(buscarRevenda);

  const [termo, setTermo] = useState("");
  const [empresaId, setEmpresaId] = useState<string>(TODAS);
  const [empresas, setEmpresas] = useState<{ id: string; name: string }[]>([]);
  const [resultados, setResultados] = useState<RevendaResultado[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let ativo = true;
    const carregar = async () => {
      try {
        const dados = await listFn();
        if (!ativo) return;
        setEmpresas(dados.map((empresa) => ({ id: empresa.id, name: empresa.name })));
      } catch (erroCarregamento) {
        if (!ativo) return;
        setErro(erroCarregamento instanceof Error ? erroCarregamento.message : "Falha ao carregar");
      }
    };
    void carregar();
    return () => {
      ativo = false;
    };
  }, [listFn]);

  const buscar = async () => {
    if (termo.trim().length < 2) return;
    setCarregando(true);
    setErro(null);
    try {
      const dados = await buscaFn({
        data: { termo: termo.trim(), empresaId: empresaId === TODAS ? undefined : empresaId },
      });
      setResultados(dados);
    } catch (erroBusca) {
      setResultados([]);
      setErro(erroBusca instanceof Error ? erroBusca.message : "Falha na busca");
    } finally {
      setCarregando(false);
    }
  };

  const icone = (tipo: RevendaResultado["tipo"]) => {
    if (tipo === "empresa") return <Store className="h-4 w-4" />;
    if (tipo === "produto") return <Package className="h-4 w-4" />;
    return <FileText className="h-4 w-4" />;
  };

  return (
    <div className="space-y-6">
      <Card className="p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={termo}
              onChange={(evento) => setTermo(evento.target.value)}
              onKeyDown={(evento) => {
                if (evento.key === "Enter") void buscar();
              }}
              placeholder="Buscar distribuidoras, produtos e pedidos..."
              className="pl-9"
              aria-label="Buscar no gerenciador"
            />
          </div>
          <Select value={empresaId} onValueChange={setEmpresaId}>
            <SelectTrigger className="w-full md:w-64" aria-label="Distribuidora">
              <SelectValue placeholder="Todas as distribuidoras" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={TODAS}>Todas as distribuidoras</SelectItem>
              {empresas.map((empresa) => (
                <SelectItem key={empresa.id} value={empresa.id}>
                  {empresa.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <button
            type="button"
            onClick={() => void buscar()}
            disabled={carregando || termo.trim().length < 2}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-primary px-6 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 disabled:opacity-60"
          >
            {carregando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            Buscar
          </button>
        </div>
        {erro ? <p className="mt-3 text-sm text-destructive">{erro}</p> : null}
      </Card>

      <div className="space-y-2">
        {resultados.length === 0 && !carregando ? (
          <p className="text-sm text-muted-foreground">
            Digite ao menos 2 caracteres para buscar.
          </p>
        ) : null}
        {resultados.map((resultado) => (
          <Card key={`${resultado.tipo}-${resultado.id}`} className="flex items-center gap-3 p-4">
            <span className="grid h-9 w-9 place-items-center rounded-full bg-primary/10 text-primary">
              {icone(resultado.tipo)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{resultado.titulo}</p>
              <p className="truncate text-xs text-muted-foreground">
                {resultado.descricao} - {resultado.empresa}
              </p>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
