"use client";

import type { IdeaItem } from "@/lib/youth";
import { SheetBack, SheetBody } from "@/components/youth/Chrome";
import { useYouth } from "@/components/youth/YouthContext";

/* Idea detail sheet. Not built yet (phase 2, step 2): only the back button and the title. */
export function IdeaDetailSheet({ idea }: { idea: IdeaItem }) {
  const { closeSheet } = useYouth();
  return (
    <>
      <SheetBack onClose={closeSheet} />
      <SheetBody>
        <h2 className="text-detail-title">{idea.title}</h2>
      </SheetBody>
    </>
  );
}
