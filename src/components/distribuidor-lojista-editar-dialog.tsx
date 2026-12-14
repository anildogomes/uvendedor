import { useEffect, useState } from "react";
import { Loader2, Pencil, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { atualizarPedidoLojistaServer } from "@/lib/lojistas-clientes.functions";
import type { SolicitacaoUnificadaRow } from "@/lib/store-access-unified";

type Props = {
  companyId: string;
  row: SolicitacaoUnificadaRow;
  onSaved?: () => void;
};

function digitos(v: string | null | undefined): string {
  return (v || "").replace(/\D+/g, "");
}

function mascararDocumento(v: string): string {
  const d = digitos(v);
  if (d.length <= 11) {
    return d
      .replace(/(\d{3})(\d)/, "$1.$2")
      .replace(/(\d{3})(\d)/, "$1.$2")
      .replace(/(\d{3})(\d{1,2})$/, "$1-$2");
  }
  return d
    .replace(/(\d{2})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d)/, "$1/$2")
    .replace(/(\d{4})(\d{1,2})$/, "$1-$2");
}

/**
 * Edição dos dados de um pedido de acesso (aba "Lojistas").
 * Ao salvar com status "aprovado", o lojista passa a constar como cliente
 * cadastrado da distribuidora (CRM → Navegar → Vendas → Clientes).
 */
export function DistribuidorLojistaEditarDialog({ companyId, row, onSaved }: Props) {
  const [open, setOpen] = useState(false);
  const [salvando, setSalvando] = useState(false);

  const [nome, setNome] = useState("");
  const [razaoSocial, setRazaoSocial] = useState("");
  const [nomeFantasia, setNomeFantasia] = useState("");
  const [documento, setDocumento] = useState("");
  const [responsavel, setResponsavel] = useState("");
  const [telefone, setTelefone] = useState("");
  const [email, setEmail] = useState("");

  useEffect(() => {
    if (!open) return;
    setNome(row.nome_loja || "");
    setRazaoSocial(row.razao_social || "");
    setNomeFantasia(row.nome_fantasia || "");
    setDocumento(mascararDocumento(row.cnpj || ""));
    setResponsavel(row.usuario_nome || "");
    setTelefone(row.telefone || "");
    setEmail(row.usuario_email || "");
  }, [open, row]);

  async function salvar() {
    if (!nome.trim() && !razaoSocial.trim() && !nomeFantasia.trim()) {
      toast.error("Informe o nome do cliente.");
      return;
    }
    if (documento && digitos(documento).length !== 11 && digitos(documento).length !== 14) {
      toast.error("Informe um CPF ou CNPJ válido.");
      return;
    }
    setSalvando(true);
    try {
      const resposta = await atualizarPedidoLojistaServer({
        data: {
          companyId,
          id: row.id,
          origem: row.origem,
          status: row.status,
          dados: {
            nome: nome.trim(),
            razaoSocial: razaoSocial.trim(),
            nomeFantasia: nomeFantasia.trim(),
            documento: digitos(documento),
            responsavel: responsavel.trim(),
            telefone: telefone.trim(),
            email: email.trim(),
          },
        },
      });
      if (!resposta?.ok) {
        toast.error(resposta?.mensagem || "Não foi possível salvar os dados.");
        return;
      }
      toast.success(resposta?.mensagem || "Dados atualizados.");
      setOpen(false);
      onSaved?.();
    } catch (erro: any) {
      toast.error(erro?.message || "Não foi possível salvar os dados.");
    } finally {
      setSalvando(false);
    }
  }

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <Pencil className="mr-1.5 h-3.5 w-3.5" />
        Editar
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Editar dados do pedido</DialogTitle>
            <DialogDescription>
              Atualize as informações informadas pelo cliente. Ao aprovar, ele passa a constar como
              cliente cadastrado da distribuidora.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-medium sm:col-span-2">
              Nome / Razão Social
              <Input
                className="mt-1"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                placeholder="Nome do cliente"
              />
            </label>

            <label className="text-sm font-medium">
              Razão Social
              <Input
                className="mt-1"
                value={razaoSocial}
                onChange={(e) => setRazaoSocial(e.target.value)}
                placeholder="Razão social (pessoa jurídica)"
              />
            </label>

            <label className="text-sm font-medium">
              Nome Fantasia
              <Input
                className="mt-1"
                value={nomeFantasia}
                onChange={(e) => setNomeFantasia(e.target.value)}
                placeholder="Nome fantasia"
              />
            </label>

            <label className="text-sm font-medium">
              CPF / CNPJ
              <Input
                className="mt-1"
                value={documento}
                onChange={(e) => setDocumento(mascararDocumento(e.target.value))}
                placeholder="000.000.000-00"
                inputMode="numeric"
              />
            </label>

            <label className="text-sm font-medium">
              Responsável
              <Input
                className="mt-1"
                value={responsavel}
                onChange={(e) => setResponsavel(e.target.value)}
                placeholder="Nome do responsável"
              />
            </label>

            <label className="text-sm font-medium">
              Telefone / WhatsApp
              <Input
                className="mt-1"
                value={telefone}
                onChange={(e) => setTelefone(e.target.value)}
                placeholder="(00) 00000-0000"
              />
            </label>

            <label className="text-sm font-medium">
              E-mail
              <Input
                className="mt-1"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="cliente@email.com"
              />
            </label>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={salvando}>
              <X className="mr-1.5 h-4 w-4" />
              Cancelar
            </Button>
            <Button onClick={() => void salvar()} disabled={salvando}>
              {salvando ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
