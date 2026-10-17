import { describe, expect, it } from "vitest";
import { choiceToDb, roleLabel } from "../team-invites";

describe("Papéis preservados nos convites", () => {
  it("mantém gerente com o mesmo papel de acesso do proprietário", () => {
    expect(choiceToDb("MANAGER")).toEqual({ role: "OWNER", is_manager: true });
  });
  it("mantém vendedor sem acesso de proprietário", () => {
    expect(choiceToDb("SELLER")).toEqual({ role: "SELLER", is_manager: false });
  });
  it("distingue proprietário de gerente", () => {
    expect(choiceToDb("OWNER")).toEqual({ role: "OWNER", is_manager: false });
  });
  it("preserva o nome de cargo opcional", () => {
    expect(roleLabel({ role: "SELLER", is_manager: false, job_title: "Estagiária" })).toBe("Estagiária");
  });
});