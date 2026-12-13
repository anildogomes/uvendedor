import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { environmentManager, focusManager, QueryClient, QueryObserver } from "@tanstack/react-query";
import { imageUploadersQueryOptions } from "../image-uploaders-query";

const { fetchImageUploadEvents } = vi.hoisted(() => ({ fetchImageUploadEvents: vi.fn() }));
vi.mock("../image-uploaders.functions", () => ({ fetchImageUploadEvents }));

describe("image uploader refresh", () => {
  const clients: QueryClient[] = [];
  const subscriptions: (() => void)[] = [];
  beforeEach(() => {
    vi.useFakeTimers();
    environmentManager.setIsServer(() => false);
    focusManager.setFocused(true);
    fetchImageUploadEvents.mockReset();
    fetchImageUploadEvents.mockResolvedValue([]);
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
    fetchImageUploadEvents.mockImplementation(async () => [...rows]);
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
    expect(fetchImageUploadEvents.mock.calls.every(([, args]) => args.data.companyId === "company-a")).toBe(true);
  });

  it("does not request statistics without an active company", async () => {
    const client = new QueryClient();
    clients.push(client);
    const observer = new QueryObserver(client, imageUploadersQueryOptions(null, "today"));
    subscriptions.push(observer.subscribe(() => {}));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(fetchImageUploadEvents).not.toHaveBeenCalled();
  });

  it("asks the server for the selected period", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    clients.push(client);
    await client.fetchQuery(imageUploadersQueryOptions("company-a", "today"));
    const [, args] = fetchImageUploadEvents.mock.calls[0];
    const from = new Date(args.data.from);
    const to = new Date(args.data.to);
    expect(from.getHours()).toBe(0);
    expect(to.getTime() - from.getTime()).toBe(24 * 60 * 60 * 1000);
  });
});
