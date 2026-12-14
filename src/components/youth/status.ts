import type { Status } from "@/config/app";
import type { TagTone } from "@/components/ui/Tag";

/* Tag colour per status, used on the idea hero, the Topplista and Mina idéer. */
export const statusTone: Record<Status, TagTone> = {
  new: "default",
  under_review: "amber",
  sent_to_council: "indigo",
  accepted: "default",
  planned: "default",
  done: "default",
  not_now: "neutral",
};
