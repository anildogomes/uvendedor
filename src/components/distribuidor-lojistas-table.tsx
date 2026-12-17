import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Ban,
  CheckCircle2,
  Loader2,
  MessageCircle,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Search,
  Store,
  Trash2,
  UserRound,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  listarDistribuidorLojistas,
  listarDistribuidorLojistasDireto,
  type DistribuidorLojistaRow,
  type LojistaVinculoStatus,
} from "@/lib/distribuidor-lojistas";
import {
  listarPedidosAcessoServer,
  decidirPedidoAcessoServer,
  excluirPedidoAcessoServer,
} from "@/lib/lojistas-queue.functions";
import {
  listarRedefinicoesSenhaServer,
  gerarLinkNovaSenhaServer,
  type RedefinicaoSenhaRow,
} from "@/lib/store-password-reset.functions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  decidirSolicitacao,
  listarSolicitacoesUnificadas,
  SOLICITACAO_STATUS_LABEL,
  type SolicitacaoOrigem,
  type SolicitacaoStatus,
  type SolicitacaoUnificadaRow,
} from "@/lib/store-access-unified";
import { DistribuidorLojistaEditarDialog } from "@/components/distribuidor-lojista-editar-dialog";
import { atualizarPedidoLojistaServer } from "@/lib/lojistas-clientes.functions";
import { cn } from "@/lib/utils";

const STATUS_CLASS: Record<SolicitacaoStatus, string> = {
  pendente: "bg-amber-500/10 text-amber-700",
  aprovado: "bg-emerald-700/10 text-emerald-700",
  bloqueado: "bg-muted text-muted-foreground",
};

/** Rótulo curto da situação, no vocabulário da tela de gestão. */
const STATUS_LABEL: Record<SolicitacaoStatus, string> = {
  pendente: "Pendente",
  aprovado: "Ativo",
  bloqueado: "Sem acesso",
};

type FiltroStatus = "all" | SolicitacaoStatus;

const FILTROS: { value: FiltroStatus; label: string }[] = [
  { value: "pendente", label: "Pendentes" },
  { value: "aprovado", label: "Ativos" },
  { value: "bloqueado", label: "Sem acesso" },
  { value: "all", label: "Todos" },
];

function fmtDateTime(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Link de WhatsApp para o lojista, com o número que ele informou no
 * pedido de acesso. A distribuidora usa para confirmar com a empresa se
 * a solicitação de acesso partiu mesmo dela, sem precisar sair do CRM.
 */
function whatsappLink(
  telefone: string | null,
  loja: string,
  solicitante?: string | null,
  empresa?: string | null,
): string | null {
  const digitos = String(telefone ?? "").replace(/\D/g, "");
  if (!digitos) return null;
  const numero = digitos.length <= 11 ? `55${digitos}` : digitos;
  const nomeLoja = loja.trim() || "nossa loja virtual";
  // Nome de quem fez o pedido (responsável informado no cadastro) vai na
  // saudação. Quando não houver, cai no nome da loja/empresa para a mensagem
  // nunca sair sem identificar o solicitante.
  const nomeSolicitante =
    String(solicitante ?? "").trim() || String(empresa ?? "").trim() || "sua empresa";
  const mensagem = encodeURIComponent(
    `Olá, ${nomeSolicitante}!\n\nRecebemos uma solicitação de acesso à loja virtual da "${nomeLoja}" em nome da sua empresa.\n\nGostaríamos de confirmar se essa solicitação foi realizada por vocês.\n\nCaso tenha sido, ficaremos felizes em dar continuidade ao processo de acesso. Se tiver alguma dúvida, estamos à disposição!`,
  );
  return `https://wa.me/${numero}?text=${mensagem}`;
}

/**
 * Aviso de ACESSO LIBERADO enviado ao WhatsApp do lojista no momento em que
 * a distribuidora clica em "Autorizar". A mensagem termina com o link da
 * loja virtual para o lojista já entrar e ver os preços.
 */
function whatsappLinkLiberado(
  telefone: string | null,
  loja: string,
  solicitante?: string | null,
  empresa?: string | null,
  linkLoja?: string | null,
): string | null {
  const digitos = String(telefone ?? "").replace(/\D/g, "");
  if (!digitos) return null;
  const numero = digitos.length <= 11 ? `55${digitos}` : digitos;
  const nomeLoja = loja.trim() || "nossa loja virtual";
  const nomeSolicitante =
    String(solicitante ?? "").trim() || String(empresa ?? "").trim() || "lojista";
  const link = String(linkLoja ?? "").trim();
  const mensagem = encodeURIComponent(
    `Olá, ${nomeSolicitante}!\n\nBoas notícias: o seu acesso à loja virtual da "${nomeLoja}" foi liberado!\n\nVocê já pode acessar a loja, ver os preços e fazer seus pedidos pelo link abaixo:\n${link}`,
  );
  return `https://wa.me/${numero}?text=${mensagem}`;
}

/**
 * WhatsApp de confirmação do pedido de NOVA SENHA: pergunta ao lojista se
 * ele realmente pediu a redefinição antes de a distribuidora enviar o link.
 */
function whatsappLinkConfirmarSenha(
  telefone: string | null,
  loja: string,
  nome?: string | null,
): string | null {
  const digitos = String(telefone ?? "").replace(/\D/g, "");
  if (!digitos) return null;
  const numero = digitos.length <= 11 ? `55${digitos}` : digitos;
  const nomeLoja = loja.trim() || "nossa loja virtual";
  const nomeLojista = String(nome ?? "").trim() || "lojista";
  const mensagem = encodeURIComponent(
    `Olá, ${nomeLojista}!\n\nRecebemos um pedido de redefinição de senha de acesso à loja virtual da "${nomeLoja}".\n\nVocê solicitou essa redefinição de senha? Responda esta mensagem para confirmarmos e enviarmos o link de nova senha.`,
  );
  return `https://wa.me/${numero}?text=${mensagem}`;
}

/**
 * WhatsApp com o LINK DE NOVA SENHA gerado pela distribuidora no botão
 * "Nova senha" do card de pedido de redefinição.
 */
function whatsappLinkNovaSenha(
  telefone: string | null,
  loja: string,
  nome: string | null | undefined,
  link: string,
): string | null {
  const digitos = String(telefone ?? "").replace(/\D/g, "");
  if (!digitos) return null;
  const numero = digitos.length <= 11 ? `55${digitos}` : digitos;
  const nomeLoja = loja.trim() || "nossa loja virtual";
  const nomeLojista = String(nome ?? "").trim() || "lojista";
  const mensagem = encodeURIComponent(
    `Olá, ${nomeLojista}!\n\nAqui está o link para você criar uma nova senha de acesso à loja virtual da "${nomeLoja}":\n${link}\n\nO link é pessoal e tem validade limitada. Se não foi você quem pediu, avise a distribuidora.`,
  );
  return `https://wa.me/${numero}?text=${mensagem}`;
}

function matches(row: SolicitacaoUnificadaRow, busca: string): boolean {
  if (!busca) return true;
  const alvo = busca.toLowerCase();
  return [row.nome_loja, row.razao_social, row.nome_fantasia, row.usuario_nome, row.usuario_email, row.cnpj, row.telefone]
    .filter(Boolean)
    .some((value) => String(value).toLowerCase().includes(alvo));
}

/**
 * Fila ÚNICA de lojistas da aba "Lojistas" do CRM (Personalizar loja).
 *
 * A fila unificada (`loja_listar_solicitacoes_unificadas`) já reúne os
 * pedidos por usuário (`distribuidor_lojistas`) e por CNPJ (`acessos_loja`)
 * em uma lista só, sem repetir o mesmo pedido. Por isso esta tela mostra
 * UM card por lojista, com toda a informação útil em um único bloco:
 * nome da loja, responsável, contato, CNPJ, data do pedido e a decisão.
 *
 * As ações são apenas de gestão de acesso: Autorizar / Recusar (pedido
 * pendente), Pausar acesso (lojista ativo) e Reativar acesso (lojista sem
 * acesso). Não há segunda lista de histórico: ela repetia as mesmas
 * pessoas da fila atual.
 */
export function DistribuidorLojistasTable({
  companyId,
  lojaNome = "",
  lojaSlug = "",
}: {
  companyId: string;
  /** Nome da loja virtual escolhida pela distribuidora, usado na mensagem. */
  lojaNome?: string;
  /** Slug da loja virtual (endereço /store/<slug>), usado no link enviado. */
  lojaSlug?: string;
}) {
  const [rows, setRows] = useState<SolicitacaoUnificadaRow[]>([]);
  const [statusFilter, setStatusFilter] = useState<FiltroStatus>("pendente");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [actingId, setActingId] = useState<string | null>(null);
  /** Pedidos de NOVA SENHA vindos de "Esqueceu sua senha?" na loja virtual. */
  const [redefinicoes, setRedefinicoes] = useState<RedefinicaoSenhaRow[]>([]);
  const [resetBusyId, setResetBusyId] = useState<string | null>(null);

  const loadRedefinicoes = useCallback(async () => {
    if (!companyId) return;
    try {
      const resposta = await listarRedefinicoesSenhaServer({ data: { companyId } });
      setRedefinicoes(resposta?.rows ?? []);
    } catch (e) {
      console.error("[crm] pedidos de nova senha:", e);
    }
  }, [companyId]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    // Carrega a fila inteira (sem filtro de situação) para que os contadores
    // das abas e a busca sejam consistentes sem refazer a consulta.
    const result = await listarSolicitacoesUnificadas(supabase, {
      distribuidorId: companyId,
      status: null,
      busca: null,
    });

    // Leitura DIRETA da tabela `distribuidor_lojistas` (a mesma onde o
    // servidor grava o pedido). Garante que o pedido recém-enviado apareça
    // na fila mesmo quando a RPC da fila unificada ainda não existe no
    // banco ou devolve uma lista desatualizada.
    // Leitura pelo SERVIDOR (service role): é a mesma tabela onde o pedido
    // do lojista é gravado, lida sem RLS — o pedido sempre aparece.
    let direto = { rows: [] as DistribuidorLojistaRow[], disponivel: false };
    try {
      const filaServidor = await listarPedidosAcessoServer({
        data: { companyId },
      });
      direto = {
        rows: (filaServidor.rows ?? []) as unknown as DistribuidorLojistaRow[],
        disponivel: filaServidor.disponivel,
      };
    } catch (e) {
      console.error("[crm] fila de pedidos (servidor):", e);
    }
    if (!direto.disponivel) {
      // Sem servidor: tenta a leitura direta no navegador.
      direto = await listarDistribuidorLojistasDireto(supabase, {
        distribuidorId: companyId,
      });
    }
    const diretos: SolicitacaoUnificadaRow[] = (direto.rows as any[]).map(
      (row: any) => ({
        id: row.id,
        origem: (row.origem ?? "vinculo") as SolicitacaoOrigem,
        usuario_id: row.usuario_id ?? "",
        nome_loja: row.nome_loja,
        razao_social: row.razao_social ?? null,
        nome_fantasia: row.nome_fantasia ?? null,
        cnpj: row.cnpj,
        telefone: row.telefone,
        status: row.status,
        status_bruto: row.status ?? row.status_bruto,
        criado_em: row.criado_em ?? row.created_at,
        usuario_nome: row.usuario_nome,
        usuario_email: row.usuario_email,
        total_count: 0,
      }),
    );

    // Mescla: a fila unificada tem prioridade, a leitura direta completa
    // o que faltar (ex.: o pedido gravado há segundos).
    const porId = new Map<string, SolicitacaoUnificadaRow>();
    for (const row of result.rows) porId.set(row.id, row);
    for (const row of diretos) if (!porId.has(row.id)) porId.set(row.id, row);
    const merged = Array.from(porId.values()).sort((a, b) =>
      String(b.criado_em ?? "").localeCompare(String(a.criado_em ?? "")),
    );

    if (result.indisponivel) {
      // Migration da fila unificada ainda não aplicada: usa a listagem
      // antiga (somente vínculos por usuário) para não deixar a aba vazia.
      const fallback = await listarDistribuidorLojistas(supabase, {
        distribuidorId: companyId,
        status: null,
        busca: null,
      });
      const fallbackRows: SolicitacaoUnificadaRow[] = fallback.rows.map(
        (row: DistribuidorLojistaRow) => ({
          id: row.id,
          origem: "vinculo" as SolicitacaoOrigem,
          usuario_id: row.usuario_id,
          nome_loja: row.nome_loja,
          razao_social: row.razao_social ?? null,
          nome_fantasia: row.nome_fantasia ?? null,
          cnpj: row.cnpj,
          telefone: row.telefone,
          status: row.status,
          status_bruto: row.status,
          criado_em: row.created_at,
          usuario_nome: row.usuario_nome,
          usuario_email: row.usuario_email,
          total_count: row.total_count,
        }),
      );
      const porIdFallback = new Map<string, SolicitacaoUnificadaRow>();
      for (const row of fallbackRows) porIdFallback.set(row.id, row);
      for (const row of diretos) if (!porIdFallback.has(row.id)) porIdFallback.set(row.id, row);
      setRows(Array.from(porIdFallback.values()));
      setUnavailable(fallback.indisponivel && !direto.disponivel);
      setLoading(false);
      return;
    }
    setRows(merged);
    setUnavailable(result.indisponivel && !direto.disponivel);
    setLoading(false);
  }, [companyId]);

  // Atualização periódica da fila: o lojista pode enviar o pedido de acesso
  // pelo portal enquanto o gestor está com a aba aberta — sem isto, o pedido
  // só apareceria após recarregar a página.
  useEffect(() => {
    if (!companyId) return;
    const intervalo = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 30000);
    return () => clearInterval(intervalo);
  }, [companyId]);

  useEffect(() => {
    void load();
    void loadRedefinicoes();
  }, [load, loadRedefinicoes]);

  // Atualização automática: um pedido novo (loja virtual privada) precisa
  // aparecer na lista sem que o gestor precise recarregar a página.
  // Realtime (postgres_changes) traz o evento na hora; o polling de 20 s é
  // a rede de segurança quando o realtime não está disponível.
  useEffect(() => {
    if (!companyId) return;
    const channel = supabase
      .channel(`distribuidor-lojistas-${companyId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "distribuidor_lojistas",
          filter: `distribuidor_id=eq.${companyId}`,
        },
        () => {
          void load();
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [companyId, load]);

  useEffect(() => {
    if (!companyId) return;
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void load();
      void loadRedefinicoes();
    }, 20000);
    return () => clearInterval(timer);
  }, [companyId, load, loadRedefinicoes]);

  const storeLink = (() => {
    const slug = String(lojaSlug ?? "").trim();
    if (!slug) return null;
    const origem = typeof window !== "undefined" ? window.location.origin : "https://uvendedor.com";
    return `${origem}/store/${slug}`;
  })();

  const abrirWhatsapp = (url: string | null, janela?: Window | null) => {
    if (!url) {
      if (janela && !janela.closed) janela.close();
      return;
    }
    if (janela && !janela.closed) {
      janela.location.href = url;
      return;
    }
    const aberta =
      typeof window !== "undefined" ? window.open(url, "_blank", "noopener,noreferrer") : null;
    if (!aberta) {
      toast.success("Acesso liberado! Envie o aviso pelo WhatsApp.", {
        description: "O navegador bloqueou a abertura automática do WhatsApp.",
        action: { label: "Abrir WhatsApp", onClick: () => window.open(url, "_blank") },
      });
    }
  };

  const decide = async (
    row: SolicitacaoUnificadaRow,
    status: SolicitacaoStatus,
    opcoes?: { whatsapp?: string | null; janela?: Window | null },
  ) => {
    setActingId(row.id);
    // 1) Decisão pelo SERVIDOR (grava direto na tabela): é o caminho que
    //    funciona mesmo sem a RPC `loja_decidir_solicitacao` — antes o
    //    clique em "Autorizar" não registrava nada e o pedido continuava
    //    na fila.
    let registrado = false;
    try {
      const resultado = await decidirPedidoAcessoServer({
        data: {
          companyId,
          id: row.id,
          origem: row.origem,
          status,
        },
      });
      registrado = Boolean(resultado?.ok);
    } catch (e) {
      console.error("[crm] decisão do pedido (servidor):", e);
    }
    // 2) Reserva: a RPC (quando existe) propaga a decisão para as duas
    //    tabelas.
    if (!registrado) {
      const result = await decidirSolicitacao(supabase, {
        id: row.id,
        origem: row.origem,
        status,
      });
      setActingId(null);
      if (!result.ok) {
        if (opcoes?.janela && !opcoes.janela.closed) opcoes.janela.close();
        toast.error(result.mensagem ?? "Não foi possível registrar a decisão.");
        return;
      }
    } else {
      setActingId(null);
    }
    // Aprovado = o lojista passa a existir como CLIENTE da distribuidora
    // (mesma base de CRM → Navegar → Vendas → Clientes).
    if (status === "aprovado") {
      try {
        const r = await atualizarPedidoLojistaServer({
          data: {
            companyId,
            id: row.id,
            origem: row.origem,
            status: "aprovado",
            dados: {
              nome: row.nome_loja ?? undefined,
              razaoSocial: row.razao_social ?? undefined,
              nomeFantasia: row.nome_fantasia ?? undefined,
              documento: row.cnpj ?? undefined,
              telefone: row.telefone ?? undefined,
              email: row.usuario_email ?? undefined,
              responsavel: row.usuario_nome ?? undefined,
            },
          },
        });
        if (!r?.ok) {
          toast.error(r?.mensagem ?? "Não foi possível cadastrar o cliente aprovado.");
        }
      } catch (e) {
        console.error("[crm] cadastro do cliente aprovado:", e);
      }
    }

    const nome = row.nome_loja || row.usuario_nome || "o lojista";
    // Ao autorizar um pedido pendente, o aviso de acesso liberado vai para o
    // WhatsApp do lojista solicitante (com o link da loja virtual no final).
    if (status === "aprovado" && row.status === "pendente") {
      abrirWhatsapp(opcoes?.whatsapp ?? null, opcoes?.janela ?? null);
    } else if (opcoes?.janela && !opcoes.janela.closed) {
      opcoes.janela.close();
    }
    toast.success(
      status === "aprovado"
        ? `Acesso autorizado para ${nome}.`
        : row.status === "aprovado"
          ? `Acesso pausado para ${nome}.`
          : `Pedido recusado para ${nome}.`,
    );
    await load();
  };

  /**
   * Botão "Autorizar": libera o acesso na hora e abre o WhatsApp do lojista
   * com o aviso de acesso liberado + link da loja. A janela é aberta ainda no
   * clique (antes da chamada ao servidor) para não ser barrada pelo navegador.
   */
  const authorize = (row: SolicitacaoUnificadaRow) => {
    const link = whatsappLinkLiberado(
      row.telefone,
      lojaNome,
      row.usuario_nome || row.nome_loja || row.nome_fantasia,
      row.razao_social || row.nome_fantasia || row.nome_loja,
      storeLink,
    );
    const janela = link && typeof window !== "undefined" ? window.open("", "_blank") : null;
    void decide(row, "aprovado", { whatsapp: link, janela });
  };

  /**
   * Exclui o lojista de vez: apaga o vínculo com a distribuidora e o
   * espelho do CNPJ. Ele volta a ser um visitante sem acesso e precisará
   * refazer o cadastramento (e a aprovação) para ver os preços de novo.
   */
  const exclude = async (row: SolicitacaoUnificadaRow) => {
    setActingId(row.id);
    try {
      const resultado = await excluirPedidoAcessoServer({
        data: {
          companyId,
          id: row.id,
          origem: row.origem,
          cnpj: row.cnpj ?? null,
        },
      });
      if (!resultado?.ok) {
        toast.error(resultado?.mensagem ?? "Não foi possível excluir o lojista agora.");
        setActingId(null);
        return;
      }
      const nome = row.nome_loja || row.usuario_nome || "o lojista";
      toast.success(
        `${nome} foi excluído. Para voltar a ter acesso, precisará fazer o cadastro novamente.`,
      );
      await load();
    } catch (e) {
      console.error("[crm] exclusão do lojista:", e);
      toast.error("Não foi possível excluir o lojista agora.");
    } finally {
      setActingId(null);
    }
  };

  /**
   * Botão "Nova senha" do card de pedido de redefinição: gera o link de
   * redefinição (Supabase Auth recovery) e abre o WhatsApp do lojista com o
   * link para criar a nova senha.
   */
  const gerarNovaSenha = async (row: RedefinicaoSenhaRow) => {
    setResetBusyId(row.id);
    const janela =
      typeof window !== "undefined" && row.telefone ? window.open("", "_blank") : null;
    try {
      const origem =
        typeof window !== "undefined" ? window.location.origin : "https://uvendedor.com";
      const resposta = await gerarLinkNovaSenhaServer({
        data: {
          companyId,
          id: row.id,
          origin: origem,
          slugFallback: lojaSlug || row.slug || null,
        },
      });
      if (!resposta?.ok || !resposta.link) {
        if (janela && !janela.closed) janela.close();
        toast.error(resposta?.mensagem ?? "Não foi possível gerar o link de nova senha agora.");
        return;
      }
      const link = whatsappLinkNovaSenha(
        row.telefone,
        lojaNome,
        row.nome || row.identificador,
        resposta.link,
      );
      const nome = row.nome || row.identificador;
      if (!link) {
        if (janela && !janela.closed) janela.close();
        try {
          await navigator.clipboard?.writeText(resposta.link);
        } catch {
          /* sem permissão de área de transferência */
        }
        toast.success(`Link de nova senha gerado para ${nome}.`, {
          description:
            "Este lojista não tem telefone cadastrado: o link foi copiado, cole no WhatsApp e envie.",
        });
      } else {
        abrirWhatsapp(link, janela);
        toast.success(`Link de nova senha enviado para ${nome} pelo WhatsApp.`);
      }
      await loadRedefinicoes();
      await load();
    } catch (e) {
      console.error("[crm] link de nova senha:", e);
      if (janela && !janela.closed) janela.close();
      toast.error("Não foi possível gerar o link de nova senha agora.");
    } finally {
      setResetBusyId(null);
    }
  };

  /**
   * Liga cada pedido de nova senha ao card do lojista correspondente na fila
   * (mesmo CNPJ, e-mail ou usuário). Assim o pedido de redefinição aparece
   * dentro do card do lojista, com o botão "Confirmar pedido" junto das ações
   * de acesso (ao lado de "Autorizar"), em vez de um card solto.
   */
  const redefinicoesPorRowId = useMemo(() => {
    const mapa = new Map<string, RedefinicaoSenhaRow>();
    const vinculadas = new Set<string>();
    const digitos = (v: unknown) => String(v ?? "").replace(/\D/g, "");
    for (const row of rows) {
      const cnpjRow = digitos(row.cnpj);
      const emailRow = String(row.usuario_email ?? "").trim().toLowerCase();
      if (!cnpjRow && !emailRow && !row.usuario_id) continue;
      const achada = redefinicoes.find((red) => {
        if (vinculadas.has(red.id)) return false;
        const cnpjRed = digitos(red.cnpj);
        const emailRed = String(red.email ?? "").trim().toLowerCase();
        const identRed = String(red.identificador ?? "").trim().toLowerCase();
        if (cnpjRow && cnpjRed && cnpjRow === cnpjRed) return true;
        if (emailRow && (emailRed === emailRow || identRed === emailRow)) return true;
        if (row.usuario_id && red.usuario_id && row.usuario_id === red.usuario_id) return true;
        return false;
      });
      if (achada) {
        mapa.set(row.id, achada);
        vinculadas.add(achada.id);
      }
    }
    return { mapa, vinculadas };
  }, [rows, redefinicoes]);

  const counts = useMemo(() => {
    const pendentes = new Set<string>();
    let aprovado = 0;
    let bloqueado = 0;
    for (const row of rows) {
      if (row.status === "pendente") pendentes.add(`row-${row.id}`);
      else if (row.status === "aprovado") aprovado += 1;
      else if (row.status === "bloqueado") bloqueado += 1;
      // Pedido de nova senha traz o lojista também para "Pendentes".
      if (row.status !== "pendente" && redefinicoesPorRowId.mapa.has(row.id)) {
        pendentes.add(`row-${row.id}`);
      }
    }
    let soltas = 0;
    for (const red of redefinicoes) {
      if (redefinicoesPorRowId.vinculadas.has(red.id)) continue;
      soltas += 1;
      pendentes.add(`reset-${red.id}`);
    }
    return {
      pendente: pendentes.size,
      aprovado,
      bloqueado,
      all: rows.length + soltas,
    };
  }, [rows, redefinicoes, redefinicoesPorRowId]);

  const visible = useMemo(
    () =>
      rows.filter((row) => {
        const atendeFiltro =
          statusFilter === "all" ||
          row.status === statusFilter ||
          (statusFilter === "pendente" && redefinicoesPorRowId.mapa.has(row.id));
        return atendeFiltro && matches(row, debouncedSearch);
      }),
    [rows, statusFilter, debouncedSearch, redefinicoesPorRowId],
  );

  /** Pedidos de nova senha sem lojista na fila aparecem em "Pendentes" (e "Todos"). */
  const redefinicoesVisiveis = useMemo(
    () =>
      (statusFilter === "pendente" || statusFilter === "all")
        ? redefinicoes
            .filter((row) => !redefinicoesPorRowId.vinculadas.has(row.id))
            .filter((row) => {
              if (!debouncedSearch) return true;
              const alvo = debouncedSearch.toLowerCase();
              return [row.nome, row.email, row.cnpj, row.telefone, row.identificador]
                .filter(Boolean)
                .some((value) => String(value).toLowerCase().includes(alvo));
            })
        : [],
    [redefinicoes, statusFilter, debouncedSearch, redefinicoesPorRowId],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          className="flex flex-wrap gap-1.5"
          role="tablist"
          aria-label="Filtrar lojistas por situação"
        >
          {FILTROS.map((filtro) => {
            const ativo = statusFilter === filtro.value;
            return (
              <button
                key={filtro.value}
                type="button"
                role="tab"
                aria-selected={ativo}
                onClick={() => setStatusFilter(filtro.value)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition",
                  ativo
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-background text-muted-foreground hover:bg-muted/60",
                )}
              >
                {filtro.label}
                <span className={cn("rounded-full px-1.5 text-[11px] tabular-nums", ativo ? "bg-primary/15" : "bg-muted")}>
                  {counts[filtro.value]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-9"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar por loja, responsável, e-mail ou CNPJ"
              aria-label="Buscar lojista"
            />
          </div>
          <Button
            type="button"
            size="icon"
            variant="outline"
            onClick={() => void load()}
            disabled={loading}
            aria-label="Atualizar lista de lojistas"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          </Button>
        </div>
      </div>

      {unavailable && (
        <p className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-800">
          A lista de lojistas ainda não está disponível neste ambiente. A estrutura de dados
          (migration) precisa ser aplicada no banco para a aba funcionar.
        </p>
      )}

      {loading && rows.length === 0 ? (
        <div className="flex items-center gap-2 rounded-xl border bg-card p-6 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Carregando lojistas…
        </div>
      ) : visible.length === 0 && redefinicoesVisiveis.length === 0 ? (
        <div className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground">
          {debouncedSearch
            ? "Nenhum lojista encontrado para esta busca."
            : statusFilter === "pendente"
              ? "Nenhum pedido de acesso aguardando decisão."
              : statusFilter === "aprovado"
                ? "Nenhum lojista com acesso ativo."
                : statusFilter === "bloqueado"
                  ? "Nenhum lojista sem acesso."
                  : "Nenhum lojista cadastrado."}
        </div>
      ) : (
        <>
          {redefinicoesVisiveis.length > 0 && (
            <ul className="grid gap-3">
              {redefinicoesVisiveis.map((row) => {
                const nome = row.nome || row.identificador || "Lojista";
                const confirmarLink = whatsappLinkConfirmarSenha(
                  row.telefone,
                  lojaNome,
                  row.nome || row.identificador,
                );
                const ocupado = resetBusyId === row.id;
                return (
                  <li key={`senha-${row.id}`} className="rounded-xl border bg-card p-4 shadow-sm">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                            <Store className="h-3.5 w-3.5" />
                          </span>
                          <p className="truncate font-medium">Nova senha — {nome}</p>
                          <span className="inline-flex rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-700">
                            Pendente
                          </span>
                        </div>
                        <dl className="flex flex-wrap gap-x-5 gap-y-1 pt-1 text-xs text-muted-foreground">
                          {row.email && <div className="truncate">{row.email}</div>}
                          {row.telefone && <div>{row.telefone}</div>}
                          {row.cnpj && <div>CNPJ {row.cnpj}</div>}
                          <div>Pedido de nova senha em {fmtDateTime(row.criado_em)}</div>
                        </dl>
                      </div>

                      <div className="flex shrink-0 flex-wrap gap-1.5">
                        {confirmarLink ? (
                          <Button asChild size="sm" variant="outline">
                            <a
                              href={confirmarLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={`Confirmar pedido de nova senha de ${nome} pelo WhatsApp`}
                            >
                              <MessageCircle className="h-4 w-4" />
                              Confirmar pedido
                            </a>
                          </Button>
                        ) : null}
                        <Button
                          type="button"
                          size="sm"
                          disabled={ocupado}
                          onClick={() => void gerarNovaSenha(row)}
                          title={
                            confirmarLink
                              ? `Enviar link de nova senha para ${nome} pelo WhatsApp`
                              : `Gerar link de nova senha para ${nome}`
                          }
                        >
                          {ocupado ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-4 w-4" />
                          )}
                          Nova senha
                        </Button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {visible.length > 0 && (
            <ul className="grid gap-3">
          {visible.map((row) => {
            const titulo = row.nome_loja || row.nome_fantasia || row.usuario_nome || "Lojista sem nome";
            const subtitulo = row.razao_social && row.razao_social !== titulo ? row.razao_social : null;
            const contatoNome = row.usuario_nome || titulo;
            const redefinicao = redefinicoesPorRowId.mapa.get(row.id) ?? null;
            const linkConfirmarSenha = redefinicao
              ? whatsappLinkConfirmarSenha(
                  redefinicao.telefone || row.telefone,
                  lojaNome,
                  redefinicao.nome || row.usuario_nome || titulo,
                )
              : null;
            const linkWhatsapp = whatsappLink(
              row.telefone,
              lojaNome,
              row.usuario_nome || row.nome_loja || row.nome_fantasia,
              row.razao_social || row.nome_fantasia || row.nome_loja,
            );
            return (
              <li key={row.id} className="rounded-xl border bg-card p-4 shadow-sm">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                        <Store className="h-3.5 w-3.5" />
                      </span>
                      <p className="truncate font-medium">{titulo}</p>
                      <span
                        className={cn(
                          "inline-flex rounded-full px-2 py-0.5 text-xs font-medium",
                          STATUS_CLASS[row.status] ?? "bg-muted text-muted-foreground",
                        )}
                      >
                        {STATUS_LABEL[row.status] ?? SOLICITACAO_STATUS_LABEL[row.status] ?? row.status}
                      </span>
                      {redefinicao && (
                        <span className="inline-flex rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-700">
                          Nova senha pendente
                        </span>
                      )}
                    </div>
                    {subtitulo && (
                      <p className="truncate text-xs text-muted-foreground">{subtitulo}</p>
                    )}
                    <dl className="flex flex-wrap gap-x-5 gap-y-1 pt-1 text-xs text-muted-foreground">
                      {row.usuario_nome && (
                        <div className="flex items-center gap-1.5">
                          <UserRound className="h-3 w-3" />
                          <dd>{row.usuario_nome}</dd>
                        </div>
                      )}
                      {row.usuario_email && <div className="truncate">{row.usuario_email}</div>}
                      {row.telefone && <div>{row.telefone}</div>}
                      {row.cnpj && <div>CNPJ {row.cnpj}</div>}
                      <div>Solicitado em {fmtDateTime(row.criado_em)}</div>
                    </dl>
                  </div>

                  <div className="flex shrink-0 flex-wrap gap-1.5">
                    <DistribuidorLojistaEditarDialog
                      companyId={companyId}
                      row={row}
                      onSaved={() => void load()}
                    />
                    {/* "Confirmar pedido" e "Autorizar" são ações do pedido
                        ainda pendente. Depois de autorizado (e o lojista já
                        consegue entrar na loja), os botões somem do card. */}
                    {row.status === "pendente" && linkWhatsapp ? (
                      <Button asChild size="sm" variant="outline">
                        <a
                          href={linkWhatsapp}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={`Confirmar pedido de ${contatoNome} pelo WhatsApp`}
                        >
                          <MessageCircle className="h-4 w-4" />
                          Confirmar pedido
                        </a>
                      </Button>
                    ) : null}
                    {/* Pedido de nova senha do lojista: "Confirmar pedido" fica
                        ao lado de "Autorizar" e pergunta ao lojista, pelo
                        WhatsApp, se ele realmente pediu a redefinição; "Nova
                        senha" envia o link para ele criar a nova senha. */}
                    {redefinicao && (
                      <>
                        {linkConfirmarSenha ? (
                          <Button asChild size="sm" variant="outline">
                            <a
                              href={linkConfirmarSenha}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={`Confirmar pedido de nova senha de ${titulo} pelo WhatsApp`}
                            >
                              <MessageCircle className="h-4 w-4" />
                              Confirmar pedido
                            </a>
                          </Button>
                        ) : null}
                        <Button
                          type="button"
                          size="sm"
                          disabled={resetBusyId === redefinicao.id}
                          onClick={() => void gerarNovaSenha(redefinicao)}
                          title={
                            linkConfirmarSenha
                              ? `Enviar link de nova senha para ${titulo} pelo WhatsApp`
                              : `Gerar link de nova senha para ${titulo}`
                          }
                        >
                          {resetBusyId === redefinicao.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-4 w-4" />
                          )}
                          Nova senha
                        </Button>
                      </>
                    )}
                    {row.status === "pendente" ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          disabled={actingId === row.id}
                          onClick={() => authorize(row)}
                        >
                          {actingId === row.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-4 w-4" />
                          )}
                          Autorizar
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={actingId === row.id}
                          onClick={() => void decide(row, "bloqueado")}
                        >
                          <Ban className="h-4 w-4" />
                          Recusar
                        </Button>
                      </>
                    ) : null}
                    {row.status === "aprovado" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={actingId === row.id}
                        onClick={() => void decide(row, "bloqueado")}
                      >
                        <PauseCircle className="h-4 w-4" />
                        Pausar acesso
                      </Button>
                    ) : null}
                    {row.status === "bloqueado" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={actingId === row.id}
                        onClick={() => void decide(row, "aprovado")}
                      >
                        <PlayCircle className="h-4 w-4" />
                        Reativar acesso
                      </Button>
                    ) : null}
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                          disabled={actingId === row.id}
                          title={`Excluir ${titulo}`}
                        >
                          {actingId === row.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Trash2 className="h-4 w-4" />
                          )}
                          Excluir
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Excluir {titulo}?</AlertDialogTitle>
                          <AlertDialogDescription>
                            O vínculo deste lojista com a loja virtual será apagado, junto com o
                            registro de acesso por CNPJ desta distribuidora. A conta de e-mail e o
                            cadastro de cliente continuam existindo, mas para voltar a ver os preços
                            ele precisará fazer o cadastro de acesso novamente e aguardar a sua
                            aprovação. Esta ação não pode ser desfeita.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancelar</AlertDialogCancel>
                          <AlertDialogAction
                            onClick={() => void exclude(row)}
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                          >
                            Excluir lojista
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                </div>
              </li>
            );
          })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
