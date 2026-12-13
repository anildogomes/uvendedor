import { describe, expect, it } from "vitest";
import { firstImageUploads, formatInterval, imageUploaderStats } from "../image-uploader-stats";

describe("imageUploaderStats", () => {
  it("counts one upload per product even when the image is replaced", () => {
    const [s] = imageUploaderStats([
      { user_id: "u", user_name: "Ana", created_at: "2024-01-01T10:00:00Z", entity_id: "p1" },
      { user_id: "u", user_name: "Ana", created_at: "2024-01-01T11:00:00Z", entity_id: "p1" },
      { user_id: "u", user_name: "Ana", created_at: "2024-01-01T12:00:00Z", entity_id: "p2" },
    ]);
    expect(s.uploads).toBe(2);
  });
});

describe("firstImageUploads", () => {
  it("keeps only the first insertion of each product", () => {
    const events = [
      { user_id: "u", user_name: "Ana", created_at: "2024-01-01T10:00:00Z", entity_id: "p1" },
      { user_id: "u", user_name: "Ana", created_at: "2024-01-01T11:00:00Z", entity_id: "p1" },
      { user_id: "u", user_name: "Ana", created_at: "2024-01-01T12:00:00Z", entity_id: "p2" },
    ];
    expect(firstImageUploads(events).map((event) => event.entity_id)).toEqual(["p1", "p2"]);
  });

  it("ignores uploads of products that already had an image", () => {
    const events = [
      { user_id: "u", user_name: "Ana", created_at: "2024-01-01T10:00:00Z", entity_id: "p1", had_previous_image: true },
      { user_id: "u", user_name: "Ana", created_at: "2024-01-01T11:00:00Z", entity_id: "p2", had_previous_image: false },
    ];
    expect(firstImageUploads(events).map((event) => event.entity_id)).toEqual(["p2"]);
  });

  it("discards events without a product identifier", () => {
    const events = [{ user_id: "u", user_name: "Ana", created_at: "2024-01-01T10:00:00Z" }];
    expect(firstImageUploads(events)).toEqual([]);
  });
});

describe("formatInterval", () => {
  it("formats minutes and seconds", () => {
    expect(formatInterval(90_000)).toBe("1min 30s");
    expect(formatInterval(120_000)).toBe("2min");
    expect(formatInterval(null)).toBe("—");
  });
});
