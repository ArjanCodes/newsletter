import type { ClientSession, Db } from "mongodb";
import type { Category, CategoryDefinition } from "../domain/category.ts";
import { Refusal } from "../domain/refusal.ts";
import { collections } from "../repo/db.ts";

export async function listCategories(db: Db): Promise<Category[]> {
  const docs = await collections(db)
    .categories.find()
    .sort({ _id: 1 })
    .toArray();
  return docs.map(({ _id, ...definition }) => ({ slug: _id, ...definition }));
}

/** Adds a category, or changes the name and description of one. */
export async function defineCategory(
  db: Db,
  slug: string,
  definition: CategoryDefinition,
): Promise<Category> {
  await collections(db).categories.replaceOne({ _id: slug }, definition, {
    upsert: true,
  });
  return { slug, ...definition };
}

export async function refuseUnknownCategories(
  db: Db,
  slugs: string[],
  session?: ClientSession,
): Promise<void> {
  const known = await collections(db).categories.distinct(
    "_id",
    { _id: { $in: slugs } },
    { session },
  );
  const unknown = slugs.filter((slug) => !known.includes(slug));
  if (unknown.length)
    throw new Refusal(
      "unknown_category",
      `There is no category ${unknown.join(", ")}`,
    );
}
