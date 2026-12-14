"use client";

import { useEffect } from "react";
import type { IdeaItem } from "@/lib/youth";
import { useYouth } from "./YouthContext";

/* Opens the idea detail when the app was loaded from /i/[shortId]. */
export function OpenIdea({ idea }: { idea: IdeaItem }) {
  const { openDetail } = useYouth();
  useEffect(() => {
    openDetail(idea, { fromUrl: true });
  }, [idea, openDetail]);
  return null;
}
