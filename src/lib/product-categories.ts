import type { Tables } from "@/integrations/supabase/types";

export type ProductCategory = Tables<"product_categories">;
export type CategoryAssignment = Pick<Tables<"product_category_assignments">, "id" | "product_id" | "category_id">;

export function categoryPath(category: ProductCategory, categories: ProductCategory[]): string {
  const names = [category.name];
  const visited = new Set([category.id]);
  let parent = categories.find((c) => c.id === category.parent_id);
  while (parent && !visited.has(parent.id)) {
    names.unshift(parent.name);
    visited.add(parent.id);
    parent = categories.find((c) => c.id === parent?.parent_id);
  }
  return names.join(" / ");
}

export function categoryDescendants(id: string, categories: ProductCategory[]): string[] {
  const ids = new Set([id]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const category of categories) {
      if (category.parent_id && ids.has(category.parent_id) && !ids.has(category.id)) {
        ids.add(category.id);
        changed = true;
      }
    }
  }
  return [...ids];
}

export function assignmentSummary(products: string[], categories: string[], existing: CategoryAssignment[]) {
  const pairs = new Set(existing.map((a) => `${a.product_id}:${a.category_id}`));
  let duplicates = 0;
  const total = new Set(products).size * new Set(categories).size;
  for (const product of new Set(products)) {
    for (const category of new Set(categories)) {
      if (pairs.has(`${product}:${category}`)) duplicates++;
    }
  }
  return { total, duplicates, added: total - duplicates };
}