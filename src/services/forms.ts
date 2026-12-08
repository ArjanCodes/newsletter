import type { Db } from "mongodb";
import type { Form, FormDefinition } from "../domain/form.ts";
import { Refusal } from "../domain/refusal.ts";
import { collections } from "../repo/db.ts";
import { refuseUnknownCategories } from "./categories.ts";

export async function listForms(db: Db): Promise<Form[]> {
  const docs = await collections(db).forms.find().sort({ _id: 1 }).toArray();
  return docs.map(({ _id, ...definition }) => ({ slug: _id, ...definition }));
}

export async function getForm(db: Db, slug: string): Promise<Form> {
  const doc = await collections(db).forms.findOne({ _id: slug });
  if (!doc) throw new Refusal("not_found", "There is no such form");
  const { _id, ...definition } = doc;
  return { slug, ...definition };
}

/**
 * Adds a form, or changes one. A change applies to the signups that come
 * after it: one waiting for its confirmation keeps what it was given.
 */
export async function defineForm(
  db: Db,
  slug: string,
  { categories, tags, ...rest }: FormDefinition,
): Promise<Form> {
  await refuseUnknownCategories(db, categories);
  const definition = {
    ...rest,
    categories: [...new Set(categories)].sort(),
    tags: [...new Set(tags)].sort(),
  };
  await collections(db).forms.replaceOne({ _id: slug }, definition, {
    upsert: true,
  });
  return { slug, ...definition };
}
