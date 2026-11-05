import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { environmentManager, focusManager, QueryClient, QueryObserver } from "@tanstack/react-query";
import { imageUploadersQueryOptions } from "../image-uploaders-query";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));

describe("image uploader refresh", () => {
  const clients: QueryClient[] = [];
  const subscriptions: (() => void)[] = [];
  beforeEach(() => {
    vi.useFakeTimers();
    environmentManager.setIsServer(() => false);
    focusManager.setFocused(true);
    rpc.mockReset();
    rpc.mockImplementation(() => ({ range: async () => ({ data: [], error: null }) }));
  });
  afterEach(() => {
    subscriptions.splice(0).forEach((unsubscribe) => unsubscribe());
    clients.splice(0).forEach((client) => client.clear());
    focusManager.setFocused(undefined);
    environmentManager.setIsServer(() => true);
    vi.useRealTimers();
  });

  it("refreshes independent company members after another user adds an image", async () => {
    let rows = [{ user_id: "uploader", user_name: "Ana", created_at: new Date().toISOString() }];
    rpc.mockImplementation(() => ({ range: async () => ({ data: [...rows], error: null }) }));
    const observers = ["owner", "seller"].map(() => {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      clients.push(client);
      const observer = new QueryObserver(client, imageUploadersQueryOptions("company-a", "today"));
      subscriptions.push(observer.subscribe(() => {}));
      return observer;
    });
    await vi.advanceTimersByTimeAsync(1);
    expect(observers.map((observer) => observer.getCurrentResult().data?.length)).toEqual([1, 1]);
    rows = [...rows, { user_id: "uploader", user_name: "Ana", created_at: new Date().toISOString() }];
    await vi.advanceTimersByTimeAsync(10_000);
    expect(observers.map((observer) => observer.getCurrentResult().data?.length)).toEqual([2, 2]);
    expect(rpc.mock.calls.every(([, args]) => args._company === "company-a")).toBe(true);
  });

  it("does not request statistics without an active company", async () => {
    const client = new QueryClient();
    clients.push(client);
    const observer = new QueryObserver(client, imageUploadersQueryOptions(null, "today"));
    subscriptions.push(observer.subscribe(() => {}));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("includes uploads beyond the first 1000 rows returned by the API", async () => {
    const rows = Array.from({ length: 1001 }, (_, index) => ({
      user_id: index === 1000 ? "second-user" : "first-user",
      user_name: index === 1000 ? "Bia" : "Ana",
      created_at: new Date().toISOString(),
    }));
    rpc.mockImplementation(() => ({
      range: async (from: number, to: number) => ({ data: rows.slice(from, to + 1), error: null }),
    }));
    const options = imageUploadersQueryOptions("company-a", "today");
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    clients.push(client);
    const result = await client.fetchQuery(options);
    expect(result).toHaveLength(1001);
    expect(result[1000].user_id).toBe("second-user");
  });
});