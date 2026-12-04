// Loads the word list, part thresholds and the recognition model once per page.
import { loadModel, type Model } from "./model.ts";
import type { Thresholds } from "./coach.ts";

export type Index = { words: string[]; categories: string[]; thresholds: Thresholds; refAspect: number };

let index: Promise<Index> | null = null;
let model: Promise<Model> | null = null;

export function getIndex(): Promise<Index> {
  index ??= fetch("/data/index.json").then((r) => {
    if (!r.ok) throw new Error("word list missing");
    return r.json();
  });
  index.catch(() => (index = null));
  return index;
}

export function getModel(): Promise<Model> {
  model ??= loadModel("/model");
  model.catch(() => (model = null));
  return model;
}
