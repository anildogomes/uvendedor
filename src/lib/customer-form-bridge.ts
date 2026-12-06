/**
 * Ponte entre o cabeçalho do CRM (menu "Criar" > "Criar cliente") e a página de
 * Clientes, onde vive o formulário "Novo cliente" (um diálogo, não uma rota).
 *
 * Não usamos search param porque a navegação para /app/$slug/customers acontece
 * dentro do layout do CRM e o parâmetro não é repassado de forma confiável ao
 * componente da rota. Aqui usamos um evento em memória + uma flag de sessão para
 * cobrir os dois casos: abrir a partir de outra página e abrir já na página.
 */

const PENDING_KEY = "uvendedor.novoCliente";

type Listener = () => void;

const requestListeners = new Set<Listener>();
const stateListeners = new Set<Listener>();
let formOpen = false;

function notify(listeners: Set<Listener>) {
  listeners.forEach((listener) => listener());
}

/** Solicita a abertura do formulário "Novo cliente". */
export function requestOpenNewCustomer() {
  try {
    window.sessionStorage.setItem(PENDING_KEY, "1");
  } catch {
    // sessionStorage indisponível: o evento em memória ainda funciona.
  }
  notify(requestListeners);
}

/** Consome a solicitação pendente (usada quando a página de Clientes é montada). */
export function consumeOpenNewCustomerRequest(): boolean {
  try {
    const value = window.sessionStorage.getItem(PENDING_KEY);
    window.sessionStorage.removeItem(PENDING_KEY);
    return value === "1";
  } catch {
    return false;
  }
}

/** Assina os pedidos de abertura do formulário. */
export function subscribeOpenNewCustomer(listener: Listener) {
  requestListeners.add(listener);
  return () => {
    requestListeners.delete(listener);
  };
}

/** Informa se o formulário de cliente está aberto (para o indicador do cabeçalho). */
export function isCustomerFormOpen() {
  return formOpen;
}

/** Notifica a abertura/fechamento do formulário. */
export function setCustomerFormOpen(open: boolean) {
  if (formOpen === open) return;
  formOpen = open;
  notify(stateListeners);
}

/** Assina as mudanças de estado do formulário. */
export function subscribeCustomerFormState(listener: Listener) {
  stateListeners.add(listener);
  return () => {
    stateListeners.delete(listener);
  };
}
