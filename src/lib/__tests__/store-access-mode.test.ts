import { describe, expect, it, vi } from "vitest";
import {
  canManageStoreAccess,
  isRestrictedStore,
  normalizeStoreAccessMode,
  readStoreAccessMode,
  setStoreAccessMode,
  STORE_ACCESS_MODE_DESCRIPTION,
  STORE_ACCESS_MODE_LABEL,
  STORE_ACCESS_MODES,
  STORE_ACCESS_MODE_APPROVAL,
  STORE_ACCESS_MODE_PUBLIC,
  storeAccessModeDescription,
  storeAccessModeLabel,
} from "../store-access-mode";

describe("modo de acesso da loja virtual", () => {
  it("normaliza apenas os dois modos válidos do banco", () => {
    expect(normalizeStoreAccessMode("public")).toBe(STORE_ACCESS_MODE_PUBLIC);
    expect(normalizeStoreAccessMode("approval")).toBe(STORE_ACCESS_MODE_APPROVAL);
    expect(normalizeStoreAccessMode("  APPROVAL  ")).toBe(STORE_ACCESS_MODE_APPROVAL);
  });

  it("cai para acesso livre quando o valor é desconhecido ou nulo", () => {
    expect(normalizeStoreAccessMode(null)).toBe(STORE_ACCESS_MODE_PUBLIC);
    expect(normalizeStoreAccessMode(undefined)).toBe(STORE_ACCESS_MODE_PUBLIC);
    expect(normalizeStoreAccessMode("qualquer-coisa")).toBe(STORE_ACCESS_MODE_PUBLIC);
  });

  it("considera restrita apenas a loja com acesso apenas com autorização", () => {
    expect(isRestrictedStore("approval")).toBe(true);
    expect(isRestrictedStore("public")).toBe(false);
    expect(isRestrictedStore(null)).toBe(false);
  });

  it("expõe rótulos e descrições dos dois modos", () => {
    expect(STORE_ACCESS_MODES).toEqual(["public", "approval"]);
    expect(storeAccessModeLabel("approval")).toBe(STORE_ACCESS_MODE_LABEL.approval);
    expect(storeAccessModeLabel("public")).toBe("Acesso livre");
    expect(storeAccessModeDescription("approval")).toBe(STORE_ACCESS_MODE_DESCRIPTION.approval);
    expect(storeAccessModeDescription("public")).toBe(STORE_ACCESS_MODE_DESCRIPTION.public);
  });

  it("libera a decisão para o dono da distribuidora", () => {
    expect(
      canManageStoreAccess({
        isOwner: true,
        canCustomizeStorefront: false,
        canManageAccessRequests: false,
      }),
    ).toBe(true);
  });

  it("libera a decisão para usuário com permissão explícita", () => {
    expect(
      canManageStoreAccess({
        isOwner: false,
        canCustomizeStorefront: true,
        canManageAccessRequests: false,
      }),
    ).toBe(true);
    expect(
      canManageStoreAccess({
        isOwner: false,
        canCustomizeStorefront: false,
        canManageAccessRequests: true,
      }),
    ).toBe(true);
  });

  it("não concede a decisão automaticamente a quem não tem permissão", () => {
    expect(
      canManageStoreAccess({
        isOwner: false,
        canCustomizeStorefront: false,
        canManageAccessRequests: false,
      }),
    ).toBe(false);
  });

  it("libera a decisão para o administrador da plataforma", () => {
    expect(
      canManageStoreAccess({
        isOwner: false,
        canCustomizeStorefront: false,
        canManageAccessRequests: false,
        isPlatformAdmin: true,
      }),
    ).toBe(true);
  });

  it("grava o modo pelo backend (RPC) e devolve o modo salvo", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: "approval", error: null });
    const client = { rpc } as any;

    const saved = await setStoreAccessMode(client, "empresa-1", STORE_ACCESS_MODE_APPROVAL);

    expect(rpc).toHaveBeenCalledWith("b2b_set_store_access_mode", {
      p_company_id: "empresa-1",
      p_mode: "approval",
    });
    expect(saved).toBe("approval");
  });

  it("lê o modo pela RPC quando a migration já está aplicada", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: "approval", error: null });
    const client = { rpc } as any;

    const result = await readStoreAccessMode(client, "empresa-1");

    expect(rpc).toHaveBeenCalledWith("b2b_store_access_mode", { p_company_id: "empresa-1" });
    expect(result).toEqual({ mode: "approval", available: true, source: "rpc" });
  });

  it("não quebra quando a coluna ainda não existe no banco", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "function public.b2b_store_access_mode(uuid) does not exist" },
    });
    const maybeSingle = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "column companies.store_access_mode does not exist" },
    });
    const eq = vi.fn().mockReturnValue({ maybeSingle });
    const from = vi.fn().mockReturnValue({ select: vi.fn().mockReturnValue({ eq }) });
    const client = { rpc, from } as any;

    const result = await readStoreAccessMode(client, "empresa-1");

    expect(result.mode).toBe("public");
    expect(result.available).toBe(false);
    expect(result.source).toBe("fallback");
    expect(result.detail).toContain("store_access_mode");
  });

  it("usa a coluna quando a RPC ainda não existe no banco", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "function does not exist" },
    });
    const maybeSingle = vi.fn().mockResolvedValue({
      data: { store_access_mode: "approval" },
      error: null,
    });
    const eq = vi.fn().mockReturnValue({ maybeSingle });
    const from = vi.fn().mockReturnValue({ select: vi.fn().mockReturnValue({ eq }) });
    const client = { rpc, from } as any;

    const result = await readStoreAccessMode(client, "empresa-1");

    expect(result).toEqual({ mode: "approval", available: true, source: "column" });
  });

  it("informa a origem da leitura quando a coluna ainda não existe", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "function public.b2b_store_access_mode(uuid) does not exist" },
    });
    const maybeSingle = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "column companies.store_access_mode does not exist" },
    });
    const eq = vi.fn().mockReturnValue({ maybeSingle });
    const from = vi.fn().mockReturnValue({ select: vi.fn().mockReturnValue({ eq }) });
    const client = { rpc, from } as any;

    const result = await readStoreAccessMode(client, "empresa-1");

    expect(result.source).toBe("fallback");
    expect(result.detail).toMatch(/b2b_store_access_mode/);
    expect(result.detail).toMatch(/store_access_mode/);
  });

  it("propaga o erro do backend quando a gravação é recusada", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: null,
      error: new Error("Apenas o dono da distribuidora ou um usuario autorizado pode alterar o acesso da loja virtual."),
    });
    const client = { rpc } as any;

    await expect(setStoreAccessMode(client, "empresa-1", STORE_ACCESS_MODE_PUBLIC)).rejects.toThrow(
      /usuario autorizado/,
    );
  });
});
