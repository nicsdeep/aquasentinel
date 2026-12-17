import type { Metadata } from "next";
import { moduleBySlug } from "./modules";

/** A module page's title, from the one sidebar registry. */
export function moduleMetadata(slug: string): Metadata {
  return { title: moduleBySlug(slug)?.label };
}
