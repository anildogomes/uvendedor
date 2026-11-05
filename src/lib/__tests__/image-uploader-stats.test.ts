import { describe, expect, it } from "vitest";
import { formatInterval, imageUploaderStats } from "../image-uploader-stats";

const at = (min: number) => new Date(Date.UTC(2026, 10, 5, 12, 0) + min * 60000).toISOString();

describe("imageUploaderStats", () => {
  it("averages gaps between consecutive uploads per user, ignoring pauses over 30 min", () => {
    const [s] = imageUploaderStats([
      { user_id: "a", user_name: "Ana", created_at: at(0) },
      { user_id: "a", user_name: "Ana", created_at: at(2) },
      { user_id: "a", user_name: "Ana", created_at: at(6) },
      { user_id: "a", user_name: "Ana", created_at: at(120) },
    ]);
    expect(s.uploads).toBe(4);
    expect(s.avgIntervalMs).toBe(3 * 60000);
  });
  it("sorts by uploads and formats intervals", () => {
    const r = imageUploaderStats([
      { user_id: "a", user_name: "Ana", created_at: at(0) },
      { user_id: "b", user_name: "Bia", created_at: at(0) },
      { user_id: "b", user_name: "Bia", created_at: at(1) },
    ]);
    expect(r.map((x) => x.name)).toEqual(["Bia", "Ana"]);
    expect(r[1].avgIntervalMs).toBeNull();
    expect(formatInterval(90_000)).toBe("1min 30s");
  });
});
