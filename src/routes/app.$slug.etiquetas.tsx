import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, Check, ChevronLeft, Clipboard, History, ImagePlus, Package, Plus, Printer, Save, Search, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label as LabelField } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

export const Route = createFileRoute("/app/$slug/etiquetas")({
  head: () => ({ meta: [
    { title: "Etiquetas — Uvendedor" },
    { name: "description", content: "Gere, personalize e imprima etiquetas para identificação de volumes." },
    { property: "og:title", content: "Etiquetas — Uvendedor" },
    { property: "og:description", content: "Gere, personalize e imprima etiquetas para identificação de volumes." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: LabelsPage,
});

type Customer = Record<string, unknown> & { id: string; name?: string | null };
type LabelFieldKey = "name" | "legal_name" | "address" | "city_state" | "order_reference" | "volume" | "reference_code" | "observations" | "extra_text" | "company_logo";
type LayoutItem = { key: LabelFieldKey; visible: boolean; fontSize: number; bold: boolean; align: "left" | "center" | "right" };
type LabelTemplate = { id: string; name: string; widthMm: number; heightMm: number; items: LayoutItem[] };
type PrintJob = { id: string; customer: Customer; customerLabel: string; totalVolumes: number; orderReference: string; referenceCode: string; observations: string; extraText: string; template: LabelTemplate; snapshot: Record<string, string>; createdAt: string; user: string; status: string };

const STORAGE_KEY = "uv:label-print-jobs";
const TEMPLATE_KEY = "uv:label-templates";
const DEFAULT_FIELDS: LabelFieldKey[] = ["company_logo", "name", "address", "city_state", "volume"];
const FIELD_LABELS: Record<LabelFieldKey, string> = { name: "Nome do cliente", legal_name: "Razão social", address: "Endereço", city_state: "Cidade/UF", order_reference: "Número do pedido", volume: "Número do volume", reference_code: "Código de referência", observations: "Observações", extra_text: "Texto adicional", company_logo: "Logotipo da empresa" };
const STANDARD_SIZES = [{ label: "100 × 150 mm", widthMm: 100, heightMm: 150 }, { label: "100 × 100 mm", widthMm: 100, heightMm: 100 }, { label: "100 × 50 mm", widthMm: 100, heightMm: 50 }, { label: "80 × 50 mm", widthMm: 80, heightMm: 50 }, { label: "70 × 30 mm", widthMm: 70, heightMm: 30 }, { label: "50 × 30 mm", widthMm: 50, heightMm: 30 }];

function value(customer: Customer, keys: string[]) {
  for (const key of keys) {
    const found = customer[key];
    if (found !== null && found !== undefined && String(found).trim()) return String(found);
  }
  return "";
}
function customerName(customer: Customer) { return value(customer, ["name", "legal_name", "razao_social", "company_name"]) || "Cliente sem nome"; }
function customerDocument(customer: Customer) { return value(customer, ["cpf_cnpj", "document", "tax_id"]); }
function customerPhone(customer: Customer) { return value(customer, ["phone", "whatsapp", "contact_phone"]); }
function customerAddress(customer: Customer) { return value(customer, ["address", "street_address", "logradouro"]); }
function customerCity(customer: Customer) { return value(customer, ["city_state", "city_uf", "city", "municipio"]); }
function customerDistrict(customer: Customer) {
  const direct = value(customer, ["district", "neighborhood", "bairro", "address_district", "address_neighborhood", "address_bairro"]);
  if (direct) return direct;
  const address = customer.address;
  if (address && typeof address === "object" && !Array.isArray(address)) {
    const record = address as Record<string, unknown>;
    for (const key of ["district", "neighborhood", "bairro"]) {
      const found = record[key];
      if (found !== null && found !== undefined && String(found).trim()) return String(found).trim();
    }
  }
  return "";
}
function defaultItems(): LayoutItem[] { return DEFAULT_FIELDS.map((key) => ({ key, visible: true, fontSize: 12, bold: key === "name" || key === "volume", align: key === "company_logo" ? "center" : "left" })); }
function readJobs(): PrintJob[] { try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]") as PrintJob[]; } catch { return []; } }

function LabelsPage() {
  const { slug } = useParams({ from: "/app/$slug/etiquetas" });
  const { profile, currentCompanyId } = useAuth();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customerQuery, setCustomerQuery] = useState("");
  const [customerOpen, setCustomerOpen] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [orderReference, setOrderReference] = useState("");
  const [referenceCode, setReferenceCode] = useState("");
  const [observations, setObservations] = useState("");
  const [extraText, setExtraText] = useState("");
  const [logoDataUrl, setLogoDataUrl] = useState("");
  const [logoName, setLogoName] = useState("");
  const [companyLogo, setCompanyLogo] = useState("");
  const [addressLine, setAddressLine] = useState("");
  const [addressNumber, setAddressNumber] = useState("");
  const [addressComplement, setAddressComplement] = useState("");
  const [district, setDistrict] = useState("");
  const [zipCode, setZipCode] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [phone, setPhone] = useState("");
  const [printOrientation, setPrintOrientation] = useState<"portrait" | "landscape">("portrait");
  const [size, setSize] = useState(STANDARD_SIZES[0]);
  const [customWidth, setCustomWidth] = useState("100");
  const [customHeight, setCustomHeight] = useState("150");
  const [customSize, setCustomSize] = useState(false);
  const [templates, setTemplates] = useState<LabelTemplate[]>([]);
  const [templateId, setTemplateId] = useState("custom");
  const [items, setItems] = useState<LayoutItem[]>(defaultItems());
  const [selectedVolumes, setSelectedVolumes] = useState<Set<number>>(new Set());
  const [jobs, setJobs] = useState<PrintJob[]>([]);
  const [printing, setPrinting] = useState(false);
  const [loadingCustomers, setLoadingCustomers] = useState(false);

  // Garante que o campo de logotipo exista na lista de campos exibidos.
  const ensureLogoItem = useCallback((list: LayoutItem[]): LayoutItem[] => {
    if (list.some((item) => item.key === "company_logo")) return list;
    return [{ key: "company_logo", visible: true, fontSize: 12, bold: false, align: "center" }, ...list];
  }, []);

  // Aplica um modelo salvo (tamanho + campos) na tela.
  const applyTemplate = useCallback((template: LabelTemplate) => {
    setTemplateId(template.id); setSize({ label: template.name, widthMm: template.widthMm, heightMm: template.heightMm }); setCustomSize(false); setItems(ensureLogoItem(template.items));
  }, [ensureLogoItem]);

  useEffect(() => {
    setJobs(readJobs());
    try {
      const saved = JSON.parse(localStorage.getItem(TEMPLATE_KEY) || "[]") as LabelTemplate[];
      setTemplates(saved);
      if (saved[0]) applyTemplate(saved[0]);
    } catch { /* ignore invalid local data */ }
  }, [applyTemplate]);

  useEffect(() => {
    if (!currentCompanyId) return;
    setLoadingCustomers(true);
    Promise.resolve(supabase.from("customers").select("*").eq("company_id", currentCompanyId).order("name").limit(1000))
      .then(({ data, error }) => { if (!error) setCustomers((data || []) as Customer[]); else toast.error("Não foi possível carregar os clientes."); })
      .finally(() => setLoadingCustomers(false));
  }, [currentCompanyId]);

  useEffect(() => {
    if (!currentCompanyId) return;
    Promise.resolve(supabase.from("companies").select("logo_url").eq("id", currentCompanyId).maybeSingle())
      .then(({ data }) => {
        const row = (data ?? {}) as Record<string, unknown>;
        const url = row.logo_url ?? row.logo ?? row.brand_logo_url;
        if (url) setCompanyLogo(String(url));
        setItems((current) => ensureLogoItem(current));
      })
      .catch(() => undefined);
  }, [currentCompanyId, ensureLogoItem]);

  const filteredCustomers = useMemo(() => {
    const term = customerQuery.trim().toLocaleLowerCase();
    if (!term) return customers.slice(0, 50);
    return customers.filter((customer) => [customerName(customer), value(customer, ["legal_name", "razao_social"]), customerDocument(customer), customerPhone(customer)].some((item) => item.toLocaleLowerCase().includes(term))).slice(0, 50);
  }, [customerQuery, customers]);

  const volumes = useMemo(() => Array.from({ length: Math.max(1, Math.min(quantity, 200)) }, (_, index) => index + 1), [quantity]);
  useEffect(() => { setSelectedVolumes(new Set(volumes)); }, [volumes]);

  function applyCustomer(customer: Customer) {
    setSelectedCustomer(customer);
    setAddressLine(value(customer, ["address", "street_address", "logradouro"]) || customerAddress(customer));
    setAddressNumber(value(customer, ["address_number", "number", "numero"]));
    setAddressComplement(value(customer, ["address_complement", "complement"]));
    setDistrict(customerDistrict(customer));
    setZipCode(value(customer, ["zip_code", "cep"]));
    setCity(value(customer, ["city", "municipio"]));
    setState(value(customer, ["state", "uf"]));
    setPhone(value(customer, ["phone", "whatsapp", "contact_phone"]) || customerPhone(customer));
  }

  function snapshotFor(customer: Customer) {
    const customerLogo = value(customer, ["logo_url", "logo", "image_url", "avatar_url"]);
    const fullAddress = [addressLine, addressNumber, addressComplement].map((part) => part.trim()).filter(Boolean).join(", ");
    const districtValue = district.trim() || customerDistrict(customer);
    const cityState = [city, state].map((part) => part.trim()).filter(Boolean).join(" - ") || customerCity(customer);
    return { name: customerName(customer), legal_name: value(customer, ["legal_name", "razao_social"]), address: [fullAddress, districtValue].filter(Boolean).join(" - "), district: districtValue, city_state: cityState, order_reference: orderReference, volume: "", reference_code: referenceCode, observations, extra_text: extraText, company_logo: logoDataUrl || companyLogo || customerLogo };
  }

  function handleLogoUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) { toast.error("Selecione um arquivo de imagem."); return; }
    if (file.size > 5 * 1024 * 1024) { toast.error("A logo deve ter no máximo 5 MB."); return; }
    const reader = new FileReader();
    reader.onload = () => { const result = typeof reader.result === "string" ? reader.result : ""; if (!result) return; setLogoDataUrl(result); setLogoName(file.name); setItems((current) => ensureLogoItem(current.filter((item) => item.key !== "company_logo"))); };
    reader.onerror = () => toast.error("Não foi possível ler a logo.");
    reader.readAsDataURL(file);
  }

  function saveTemplate() {
    const name = window.prompt("Nome do modelo de etiqueta");
    if (!name?.trim()) return;
    const template: LabelTemplate = { id: crypto.randomUUID(), name: name.trim(), widthMm: size.widthMm, heightMm: size.heightMm, items };
    const next = [...templates, template];
    setTemplates(next); localStorage.setItem(TEMPLATE_KEY, JSON.stringify(next)); setTemplateId(template.id); toast.success("Modelo salvo.");
  }

  function generateJob() {
    if (!selectedCustomer) { toast.error("Selecione um cliente."); return; }
    if (quantity < 1 || quantity > 200) { toast.error("Informe entre 1 e 200 volumes."); return; }
    const template: LabelTemplate = { id: templateId, name: templateId === "custom" ? "Personalizado" : templates.find((item) => item.id === templateId)?.name || "Personalizado", widthMm: size.widthMm, heightMm: size.heightMm, items };
    const job: PrintJob = { id: crypto.randomUUID(), customer: selectedCustomer, customerLabel: customerName(selectedCustomer), totalVolumes: quantity, orderReference, referenceCode, observations, extraText, template, snapshot: snapshotFor(selectedCustomer), createdAt: new Date().toISOString(), user: profile?.name || "Usuário", status: "Concluída" };
    const next = [job, ...readJobs()]; setJobs(next); localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); setPrinting(true); setSelectedVolumes(new Set(volumes)); toast.success(`${quantity} etiqueta${quantity > 1 ? "s" : ""} gerada${quantity > 1 ? "s" : ""}.`);
  }

  function reprint(job: PrintJob) {
    setSelectedCustomer(job.customer); setAddressLine(job.snapshot.address || ""); setDistrict(job.snapshot.district || customerDistrict(job.customer)); setCity(job.snapshot.city_state || ""); setPhone(job.snapshot.phone || ""); setQuantity(job.totalVolumes); setOrderReference(job.orderReference); setReferenceCode(job.referenceCode); setObservations(job.observations); setExtraText(job.extraText); setSize({ label: job.template.name, widthMm: job.template.widthMm, heightMm: job.template.heightMm }); setItems(job.template.items); setSelectedVolumes(new Set(Array.from({ length: job.totalVolumes }, (_, i) => i + 1))); setPrinting(true);
  }

  function clearPrintHistory() {
    if (!jobs.length) { toast.info("Não há impressões para limpar."); return; }
    if (!window.confirm("Deseja limpar todas as últimas impressões? Esta ação não pode ser desfeita.")) return;
    setJobs([]); localStorage.removeItem(STORAGE_KEY); toast.success("Histórico de impressões limpo.");
  }

  function printLabels() {
    const printRoot = document.getElementById("label-print-root");
    if (!printRoot) { toast.error("Gere e visualize as etiquetas antes de imprimir."); return; }
    const labels = printRoot.querySelectorAll(".label-sheet");
    if (!labels.length) { toast.error("Não há etiquetas selecionadas para imprimir."); return; }
    const printWindow = window.open("", "_blank", "width=1024,height=768");
    if (!printWindow) { toast.error("O navegador bloqueou a janela de impressão. Permita pop-ups e tente novamente."); return; }
    const printWidth = printOrientation === "landscape" ? 297 : size.widthMm;
    const printHeight = printOrientation === "landscape" ? 210 : size.heightMm;
    const content = printRoot.cloneNode(true) as HTMLElement;
    content.removeAttribute("id"); content.querySelectorAll("button").forEach((node) => node.remove()); content.className = "label-grid";
    const printDocument = printWindow.document;
    printDocument.open();
    printDocument.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Etiquetas — Uvendedor</title><style>
      * { box-sizing: border-box; } html, body { margin: 0; padding: 0; background: white; color: #111; font-family: Arial, Helvetica, sans-serif; } .label-grid { display: grid; grid-template-columns: 1fr; justify-items: start; gap: 0; } .label-sheet { display: block; box-sizing: border-box; overflow: hidden; break-inside: avoid; page-break-inside: avoid; border: 0; background: white; } .label-content { width: 100%; height: 100%; } img { max-width: 100%; } @page { size: ${printOrientation === "landscape" ? "A4 landscape" : "A4 portrait"}; margin: 0; } @media print { html, body { width: ${printOrientation === "landscape" ? "297mm" : "210mm"}; height: auto; } .label-sheet { width: ${printWidth}mm !important; height: ${printHeight}mm !important; } }
    </style></head><body>${content.outerHTML}</body></html>`);
    printDocument.close();
    const startPrinting = () => { printWindow.focus(); printWindow.print(); };
    const images = Array.from(printDocument.images);
    if (images.length) Promise.all(images.map((image) => image.complete ? Promise.resolve() : new Promise<void>((resolve) => { image.addEventListener("load", () => resolve(), { once: true }); image.addEventListener("error", () => resolve(), { once: true }); }))).then(() => printWindow.setTimeout(startPrinting, 150));
    else printWindow.setTimeout(startPrinting, 300);
  }

  const renderLabel = (customer: Customer, snapshot: Record<string, string>, index: number, total: number, template: LabelTemplate) => {
    const visibleItems = template.items.filter((item) => item.visible);
    const logoItem = visibleItems.find((item) => item.key === "company_logo");
    const textItems = visibleItems.filter((item) => item.key !== "company_logo");
    const logo = snapshot.company_logo;
    const isLandscape = template.widthMm === 297 && template.heightMm === 210;
    const contentScale = isLandscape ? 2.15 : 1;
    const logoMaxWidth = isLandscape ? "45%" : "70%";
    const logoMaxHeight = isLandscape ? "62mm" : "25mm";
    const contentGap = isLandscape ? "5mm" : "3mm";
    const lineHeight = isLandscape ? 1.35 : 1.25;
    return <article key={`${index}-${template.id}`} className="label-sheet" style={{ width: `${template.widthMm}mm`, height: `${template.heightMm}mm`, padding: isLandscape ? "8mm" : "4mm" }}><div className="label-content" style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", gap: isLandscape ? "4mm" : "0" }}>{logoItem && logo && <div style={{ display: "flex", justifyContent: "center", alignItems: "center", marginBottom: contentGap, overflow: "hidden", flexShrink: 0 }}><img src={logo} alt="Logo da empresa ou cliente" style={{ display: "block", maxWidth: logoMaxWidth, maxHeight: logoMaxHeight, width: "auto", height: "auto", objectFit: "contain" }} /></div>}{textItems.map((item) => { let content = snapshot[item.key] || ""; if (item.key === "volume") content = `${index}/${total}`; if (!content) return null; const fontSize = Math.max(7, Math.min(28, item.fontSize)) * contentScale; return <p key={item.key} style={{ fontSize: `${fontSize}pt`, fontWeight: item.bold ? 700 : 400, textAlign: item.align, margin: 0, lineHeight, overflowWrap: "anywhere", width: "100%" }}>{item.key === "volume" ? `VOLUME: ${content}` : content}</p>; })}</div></article>;
  };

  const activeTemplate: LabelTemplate = { id: templateId, name: templateId === "custom" ? "Personalizado" : templates.find((item) => item.id === templateId)?.name || "Personalizado", widthMm: printOrientation === "landscape" ? 297 : size.widthMm, heightMm: printOrientation === "landscape" ? 210 : size.heightMm, items };

  return <div className="mx-auto w-full max-w-6xl px-4 pb-20 pt-8 sm:px-6">
    <style>{`@media print { @page { size: ${printOrientation === "landscape" ? "A4 landscape" : "A4 portrait"}; margin: 0; } body * { visibility:hidden!important } #label-print-clone, #label-print-clone * { visibility:visible!important } #label-print-clone { position:absolute; inset:0; display:block!important; padding:0!important; margin:0!important } #label-print-clone .label-grid { display:grid!important; grid-template-columns:1fr!important; gap:0!important } #label-print-clone .label-sheet { width:${printOrientation === "landscape" ? "297mm" : `${size.widthMm}mm`}!important; height:${printOrientation === "landscape" ? "210mm" : `${size.heightMm}mm`}!important; break-inside:avoid; page-break-inside:avoid; border:0!important; overflow:hidden!important; justify-self:start!important } #label-print-clone .label-content { width:100%; height:100%; } }`}</style>
    <Link
      to="/app/$slug/produtos"
      params={{ slug }}
      aria-label="Voltar para Produtos"
      className="mb-4 hidden items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground xl:inline-flex"
    >
      <ArrowLeft className="h-4 w-4" /> Produtos
    </Link>
    <header className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-center"><div className="flex items-center gap-3"><Link to="/app/$slug/produtos" params={{ slug }} aria-label="Voltar para Produtos" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#0a84ff] text-white shadow-[0_6px_16px_rgba(10,132,255,0.4)] transition active:scale-95 active:bg-[#0071e3] xl:hidden"><ArrowLeft className="h-6 w-6 stroke-[2.5]" /></Link><div><h1 className="text-2xl font-semibold">Etiquetas</h1><p className="mt-1 text-sm text-muted-foreground">Gere e imprima etiquetas para identificação dos volumes de seus clientes.</p></div></div><Button onClick={() => setPrinting(true)}><Plus className="mr-2 h-4 w-4" />Nova impressão</Button></header>
    <section className="mb-8 rounded-xl border bg-card p-4 shadow-sm"><div className="mb-4 flex items-center justify-between"><div><h2 className="font-semibold">Nova impressão</h2><p className="text-sm text-muted-foreground">Configure o cliente, os volumes e o modelo.</p></div></div>
      <div className="grid gap-4 md:grid-cols-2"><div className="space-y-2"><LabelField>Cliente</LabelField><div className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input value={selectedCustomer ? customerName(selectedCustomer) : customerQuery} onChange={(event) => { setSelectedCustomer(null); setCustomerQuery(event.target.value); setCustomerOpen(true); }} onFocus={() => setCustomerOpen(true)} className="pl-9" placeholder="Nome, documento ou telefone" /></div>{customerOpen && <div className="absolute z-30 mt-1 max-h-64 w-[calc(100%-2rem)] overflow-auto rounded-lg border bg-background p-1 shadow-lg">{loadingCustomers ? <p className="p-3 text-sm text-muted-foreground">Carregando clientes…</p> : filteredCustomers.length ? filteredCustomers.map((customer) => <button key={customer.id} type="button" className="w-full rounded-md px-3 py-2 text-left text-sm hover:bg-muted" onClick={() => { applyCustomer(customer); setCustomerOpen(false); setCustomerQuery(""); }}><span className="block font-medium">{customerName(customer)}</span><span className="text-xs text-muted-foreground">{customerDocument(customer) || customerPhone(customer)}</span></button>) : <p className="p-3 text-sm text-muted-foreground">Nenhum cliente encontrado.</p>}</div>}{selectedCustomer && <div className="rounded-lg border bg-muted/40 p-3 text-sm"><p className="font-medium">{customerName(selectedCustomer)}</p><p className="text-muted-foreground">{value(selectedCustomer, ["legal_name", "razao_social"])}</p><p className="mt-3 text-xs font-medium uppercase text-muted-foreground">Endereço para a etiqueta</p><div className="mt-2 grid gap-2 sm:grid-cols-2"><div><LabelField className="text-xs">CEP</LabelField><Input value={zipCode} onChange={(event) => setZipCode(event.target.value)} placeholder="00000-000" /></div><div><LabelField className="text-xs">Cidade / UF</LabelField><div className="flex gap-2"><Input value={city} onChange={(event) => setCity(event.target.value)} placeholder="Cidade" /><Input value={state} onChange={(event) => setState(event.target.value.toUpperCase())} placeholder="UF" className="w-20" /></div></div><div className="sm:col-span-2"><LabelField className="text-xs">Endereço</LabelField><Input value={addressLine} onChange={(event) => setAddressLine(event.target.value)} placeholder="Rua, avenida…" /></div><div><LabelField className="text-xs">Número</LabelField><Input value={addressNumber} onChange={(event) => setAddressNumber(event.target.value)} /></div><div><LabelField className="text-xs">Complemento</LabelField><Input value={addressComplement} onChange={(event) => setAddressComplement(event.target.value)} /></div><div className="sm:col-span-2"><LabelField className="text-xs">Bairro</LabelField><Input value={district} onChange={(event) => setDistrict(event.target.value)} placeholder="Bairro" /></div><div className="sm:col-span-2"><LabelField className="text-xs">Telefone</LabelField><Input value={phone} onChange={(event) => setPhone(event.target.value)} /></div></div><p className="mt-2 text-xs text-muted-foreground">Confira e ajuste os dados antes de gerar as etiquetas.</p></div>}</div>
      <div className="space-y-4"><div><LabelField>Quantidade de volumes</LabelField><Input type="number" min={1} max={200} value={quantity} onChange={(event) => setQuantity(Number(event.target.value))} /></div><div><LabelField>Número do pedido (opcional)</LabelField><Input value={orderReference} onChange={(event) => setOrderReference(event.target.value)} /></div><div><LabelField>Código de referência (opcional)</LabelField><Input value={referenceCode} onChange={(event) => setReferenceCode(event.target.value)} /></div></div></div>
      <div className="mt-4 grid gap-4 md:grid-cols-2"><div><LabelField>Modelo</LabelField><Select value={templateId} onValueChange={(value) => { if (value === "custom") { setTemplateId(value); setItems(defaultItems()); } else applyTemplate(templates.find((item) => item.id === value)!); }}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="custom">Personalizado</SelectItem>{templates.map((template) => <SelectItem key={template.id} value={template.id}>{template.name}</SelectItem>)}</SelectContent></Select></div><div><LabelField>Tamanho</LabelField><Select value={customSize ? "custom" : `${size.widthMm}x${size.heightMm}`} onValueChange={(value) => { if (value === "custom") setCustomSize(true); else { const found = STANDARD_SIZES.find((item) => `${item.widthMm}x${item.heightMm}` === value); if (found) { setSize(found); setCustomSize(false); } } }} disabled={printOrientation === "landscape"}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{STANDARD_SIZES.map((item) => <SelectItem key={item.label} value={`${item.widthMm}x${item.heightMm}`}>{item.label}</SelectItem>)}<SelectItem value="custom">Personalizado</SelectItem></SelectContent></Select></div></div>
      <div className="mt-4 grid gap-4 md:grid-cols-2"><div><LabelField>Logo da empresa ou cliente</LabelField>{companyLogo && !logoDataUrl && <div className="flex min-h-11 items-center gap-3 rounded-md border bg-background px-3 py-2"><img src={companyLogo} alt="Logo da empresa" className="h-8 w-8 shrink-0 rounded object-contain" /><span className="min-w-0 flex-1 truncate text-sm">Logo da empresa (Configurações)</span><span className="text-xs font-medium text-primary">Padrão</span></div>}<label className="mt-2 flex min-h-11 cursor-pointer items-center gap-2 rounded-md border bg-background px-3 text-sm hover:bg-muted"><ImagePlus className="h-4 w-4 text-muted-foreground" /><span className="min-w-0 flex-1 truncate">{logoName || "Selecionar outra imagem (PNG, JPG ou WEBP)"}</span><span className="font-medium text-primary">Escolher</span><input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handleLogoUpload} /></label>{(logoDataUrl || companyLogo) && <button type="button" className="mt-1 text-xs font-medium text-destructive" onClick={() => { setLogoDataUrl(""); setLogoName(""); }}>Remover logo</button>}</div><div><LabelField>Formato de impressão</LabelField><Select value={printOrientation} onValueChange={(value) => setPrintOrientation(value as "portrait" | "landscape")}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="portrait">Retrato — Respectar tamanho da etiqueta</SelectItem><SelectItem value="landscape">Paisagem — ocupar folha A4</SelectItem></SelectContent></Select></div></div>
      {customSize && <div className="mt-4 grid grid-cols-2 gap-3"><div><LabelField>Largura (mm)</LabelField><Input type="number" min={20} max={300} value={customWidth} onChange={(event) => { setCustomWidth(event.target.value); setSize((current) => ({ ...current, widthMm: Number(event.target.value) || current.widthMm })); }} /></div><div><LabelField>Altura (mm)</LabelField><Input type="number" min={20} max={300} value={customHeight} onChange={(event) => { setCustomHeight(event.target.value); setSize((current) => ({ ...current, heightMm: Number(event.target.value) || current.heightMm })); }} /></div></div>}
      <div className="mt-4 grid gap-3 md:grid-cols-2"><div><LabelField>Observações (opcional)</LabelField><Input value={observations} onChange={(event) => setObservations(event.target.value)} /></div><div><LabelField>Texto adicional (opcional)</LabelField><Input value={extraText} onChange={(event) => setExtraText(event.target.value)} /></div></div>
      <div className="mt-5 rounded-lg border"><div className="flex items-center justify-between border-b p-3"><p className="font-medium">Campos da etiqueta</p><Button variant="outline" size="sm" onClick={saveTemplate}><Save className="mr-2 h-4 w-4" />Salvar modelo</Button></div><div className="divide-y">{items.map((item, index) => <div key={item.key} className="flex flex-wrap items-center gap-2 p-3"><button type="button" onClick={() => setItems((current) => current.map((entry) => entry.key === item.key ? { ...entry, visible: !entry.visible } : entry))} className={cn("grid h-6 w-6 place-items-center rounded border", item.visible && "border-primary bg-primary text-primary-foreground")} aria-label={`Mostrar ${FIELD_LABELS[item.key]}`}>{item.visible && <Check className="h-3.5 w-3.5" />}</button><span className="min-w-32 flex-1 text-sm">{FIELD_LABELS[item.key]}</span><Button type="button" variant="ghost" size="icon" disabled={index === 0} onClick={() => setItems((current) => { const next = [...current]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; return next; })}><ArrowUp className="h-4 w-4" /></Button><Button type="button" variant="ghost" size="icon" disabled={index === items.length - 1} onClick={() => setItems((current) => { const next = [...current]; [next[index + 1], next[index]] = [next[index], next[index + 1]]; return next; })}><ArrowDown className="h-4 w-4" /></Button><select className="h-9 rounded-md border bg-background px-2 text-sm" value={item.align} onChange={(event) => setItems((current) => current.map((entry) => entry.key === item.key ? { ...entry, align: event.target.value as LayoutItem["align"] } : entry))}><option value="left">Esquerda</option><option value="center">Centro</option><option value="right">Direita</option></select><input aria-label="Tamanho da fonte" type="number" min={7} max={28} value={item.fontSize} onChange={(event) => setItems((current) => current.map((entry) => entry.key === item.key ? { ...entry, fontSize: Number(event.target.value) } : entry))} className="h-9 w-16 rounded-md border bg-background px-2 text-sm" /><Button type="button" variant="ghost" size="icon" onClick={() => setItems((current) => current.map((entry) => entry.key === item.key ? { ...entry, bold: !entry.bold } : entry))} className={cn(item.bold && "text-primary")}><span className="font-bold">B</span></Button><Button type="button" variant="ghost" size="icon" onClick={() => setItems((current) => current.filter((entry) => entry.key !== item.key))}><Trash2 className="h-4 w-4 text-destructive" /></Button></div>)}</div><Button type="button" variant="ghost" size="sm" className="m-2" onClick={() => setItems((current) => [...current, { key: "observations", visible: true, fontSize: 10, bold: false, align: "left" }])}><Plus className="mr-2 h-4 w-4" />Adicionar campo</Button></div>
      <div className="mt-5 flex flex-wrap gap-2"><Button onClick={generateJob}><Printer className="mr-2 h-4 w-4" />Gerar e visualizar</Button><Button variant="outline" onClick={printLabels} disabled={!selectedCustomer}><Clipboard className="mr-2 h-4 w-4" />Imprimir</Button></div>
    </section>
    <section><div className="mb-3 flex items-center justify-between gap-3"><div><h2 className="text-lg font-semibold">Últimas impressões</h2><p className="text-sm text-muted-foreground">Consulte e reimprima trabalhos anteriores.</p></div><div className="flex items-center gap-2"><Button type="button" variant="outline" size="sm" onClick={clearPrintHistory} disabled={!jobs.length} className="gap-2 text-destructive hover:text-destructive"><Trash2 className="h-4 w-4" />Limpar histórico</Button><History className="h-5 w-5 text-muted-foreground" /></div></div>{jobs.length === 0 ? <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">Nenhuma impressão realizada.</div> : <div className="overflow-hidden rounded-xl border bg-card"><div className="overflow-x-auto"><table className="min-w-[760px]"><thead><tr><th>Cliente</th><th>Volumes</th><th>Modelo</th><th>Data</th><th>Usuário</th><th>Situação</th><th /></tr></thead><tbody>{jobs.map((job) => <tr key={job.id}><td className="font-medium">{job.customerLabel}</td><td>{job.totalVolumes}</td><td>{job.template.name}</td><td>{new Date(job.createdAt).toLocaleString("pt-BR")}</td><td>{job.user}</td><td><span className="rounded-full bg-primary/10 px-2 py-1 text-xs text-primary">{job.status}</span></td><td><Button variant="outline" size="sm" onClick={() => reprint(job)}><Printer className="mr-2 h-3.5 w-3.5" />Reimprimir</Button></td></tr>)}</tbody></table></div></div>}</section>
    <Dialog open={printing} onOpenChange={setPrinting}><DialogContent className="max-w-5xl"><DialogHeader><DialogTitle>Pré-visualização das etiquetas</DialogTitle><DialogDescription>Selecione os volumes e imprima ou salve como PDF.</DialogDescription></DialogHeader><div className="max-h-[55vh] overflow-auto rounded-lg border bg-muted/30 p-4"><div id="label-print-root" className="label-grid grid grid-cols-1 justify-items-center gap-4 sm:grid-cols-2 lg:grid-cols-3">{selectedCustomer && volumes.filter((volume) => selectedVolumes.has(volume)).map((volume) => renderLabel(selectedCustomer, snapshotFor(selectedCustomer), volume, quantity, activeTemplate))}</div></div><div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-muted-foreground">{selectedVolumes.size} de {volumes.length} volumes selecionados</p><div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => setSelectedVolumes(selectedVolumes.size === volumes.length ? new Set() : new Set(volumes))}>{selectedVolumes.size === volumes.length ? "Desmarcar todos" : "Selecionar todos"}</Button><Button variant="outline" onClick={printLabels}><Printer className="mr-2 h-4 w-4" />Imprimir / PDF</Button></div></div><DialogFooter><Button variant="outline" onClick={() => setPrinting(false)}><ChevronLeft className="mr-2 h-4 w-4" />Voltar</Button></DialogFooter></DialogContent></Dialog>
  </div>;
}
