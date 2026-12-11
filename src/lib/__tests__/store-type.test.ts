import { describe, expect, it, vi } from "vitest";
import {
  isPrivateStore,
  normalizeStoreType,
  readStoreType,
  setStoreType,
  STORE_TYPES,
  STORE_TYPE_DESCRIPTION,
  STORE_TYPE_LABEL,
  STORE_TYPE_PRIVATE,
  STORE_TYPE_PUBLIC,
  storeTypeDescription,
  storeTypeLabel,
} from "../store-type";

describe("tipo da loja virtual (pública x privada)", () => {
  it("normaliza apenas os dois tipos válidos do banco", () => {
    expect(normalizeStoreType("public")).toBe(STORE_TYPE_PUBLIC);
    expect(normalizeStoreType("private")).toBe(STORE_TYPE_PRIVATE);
    expect(normalizeStoreType("  PRIVATE  ")).toBe(STORE_TYPE_PRIVATE);
  });

  it("cai para pública quando o valor é desconhecido ou nulo", () => {
    expect(normalizeStoreType(null)).toBe(STORE_TYPE_PUBLIC);
    expect(normalizeStoreType(undefined)).toBe(STORE_TYPE_PUBLIC);
    expect(normalizeStoreType("qualquer-coisa")).toBe(STORE_TYPE_PUBLIC);
  });

  it("considera privada apenas a loja do tipo 'private'", () => {
    expect(isPrivateStore("private")).toBe(true);
    expect(isPrivateStore("public")).toBe(false);
    expect(isPrivateStore(null)).toBe(false);
  });

  it("expõe rótulos e descrições dos dois tipos", () => {
    expect(STORE_TYPES).toEqual(["public", "private"]);
    expect(storeTypeLabel("private")).toBe(STORE_TYPE_LABEL.private);
    expect(storeTypeLabel("public")).toBe("Pública");
    expect(storeTypeDescription("private")).toBe(STORE_TYPE_DESCRIPTION.private);
    expect(storeTypeDescription("public")).toBe(STORE_TYPE_DESCRIPTION.public);
  });

  it("grava o tipo pelo backend (RPC) e devolve o tipo salvo", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: "private", error: null });
    const client = { rpc } as any;

    const saved = await setStoreType(client, "empresa-1", STORE_TYPE_PRIVATE);

    expect(rpc).toHaveBeenCalledWith("b2b_set_store_type", {
      p_company_id: "empresa-1",
      p_type: "private",
    });
    expect(saved).toBe("private");
  });

  it("lê o tipo pela RPC quando a migration já está aplicada", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: "private", error: null });
    const client = { rpc } as any;

    const result = await readStoreType(client, "empresa-1");

    expect(rpc).toHaveBeenCalledWith("b2b_store_type", { p_company_id: "empresa-1" });
    expect(result).toEqual({ type: "private", available: true, source: "rpc" });
  });

  it("não quebra quando a coluna ainda não existe no banco", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "function public.b2b_store_type(uuid) does not exist" },
    });
    const maybeSingle = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "column companies.store_type does not exist" },
    });
    const eq = vi.fn().mockReturnValue({ maybeSingle });
    const from = vi.fn().mockReturnValue({ select: vi.fn().mockReturnValue({ eq }) });
    const client = { rpc, from } as any;

    const result = await readStoreType(client, "empresa-1");

    expect(result.type).toBe("public");
    expect(result.available).toBe(false);
    expect(result.source).toBe("fallback");
    expect(result.detail).toContain("store_type");
  });

  it("usa a coluna quando a RPC ainda não existe no banco", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "function does not exist" },
    });
    const maybeSingle = vi.fn().mockResolvedValue({
      data: { store_type: "private" },
      error: null,
    });
    const eq = vi.fn().mockReturnValue({ maybeSingle });
    const from = vi.fn().mockReturnValue({ select: vi.fn().mockReturnValue({ eq }) });
    const client = { rpc, from } as any;

    const result = await readStoreType(client, "empresa-1");

    expect(result).toEqual({ type: "private", available: true, source: "column" });
  });

  it("propaga o erro do backend quando a gravação é recusada", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: null,
      error: new Error("Apenas o dono da distribuidora ou um usuario autorizado pode alterar o tipo da loja virtual."),
    });
    const client = { rpc } as any;

    await expect(setStoreType(client, "empresa-1", STORE_TYPE_PRIVATE)).rejects.toThrow(
      /usuario autorizado/,
    );
  });
});
