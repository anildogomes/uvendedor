/**
 * Ponte entre o cabeçalho do CRM (e qualquer outra tela) e a página de
 * Agendamentos, onde vivem os formulários "Novo Atendimento" (gaveta lateral)
 * e "Nova Prospecção" (cadastro rápido).
 *
 * O mesmo desenho da ponte de clientes (`src/lib/customer-form-bridge.ts`):
 * evento em memória + flag de sessão, para que a abertura funcione tanto
 * chegando de outra página quanto já com a página aberta.
 *
 * A ETAPA 5 (gestão de prospecções) registra o próprio formulário aqui:
 * enquanto ele não existir, a ponte apenas mantém a estrutura pronta.
 */

export type CrmFormKind = "atendimento" | "prospeccao";

const PENDING_KEYS: Record<CrmFormKind, string> = {
  atendimento: "uvendedor.novoAtendimento",
  prospeccao: "uvendedor.novaProspeccao",
};

type Listener = () => void;

const requestListeners = new Set<Listener>();
const stateListeners = new Set<Listener>();
const openState: Record<CrmFormKind, boolean> = { atendimento: false, prospeccao: false };

function notify(listeners: Set<Listener>) {
  listeners.forEach((listener) => listener());
}

/** Solicita a abertura de um formulário do CRM (chegando de outra tela). */
export function requestOpenCrmForm(kind: CrmFormKind) {
  try {
    window.sessionStorage.setItem(PENDING_KEYS[kind], "1");
  } catch {
    // sessionStorage indisponível: o evento em memória ainda funciona.
  }
  notify(requestListeners);
}

/** Consome a solicitação pendente (usada quando a página de Agendamentos monta). */
export function consumeOpenCrmFormRequest(kind: CrmFormKind): boolean {
  try {
    const value = window.sessionStorage.getItem(PENDING_KEYS[kind]);
    window.sessionStorage.removeItem(PENDING_KEYS[kind]);
    return value === "1";
  } catch {
    return false;
  }
}

/** Assina os pedidos de abertura dos formulários do CRM. */
export function subscribeOpenCrmForm(listener: Listener) {
  requestListeners.add(listener);
  return () => {
    requestListeners.delete(listener);
  };
}

/** Informa se o formulário indicado está aberto. */
export function isCrmFormOpen(kind: CrmFormKind) {
  return openState[kind];
}

/** Notifica a abertura/fechamento do formulário. */
export function setCrmFormOpen(kind: CrmFormKind, open: boolean) {
  if (openState[kind] === open) return;
  openState[kind] = open;
  notify(stateListeners);
}

/** Assina as mudanças de estado dos formulários do CRM. */
export function subscribeCrmFormState(listener: Listener) {
  stateListeners.add(listener);
  return () => {
    stateListeners.delete(listener);
  };
}
